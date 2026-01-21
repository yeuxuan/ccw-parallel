/**
 * Git 命令封装
 */

import path from 'path';
import { runCommand, ShellOptions, getGitPath } from './shell.js';
import { logger } from './logger.js';

export interface GitOptions extends ShellOptions {
  cwd?: string;
}

// 缓存 git 路径
let cachedGitPath: string | null = null;

/**
 * 获取 git 完整路径（带缓存）
 */
async function getGitCmd(): Promise<string> {
  if (cachedGitPath === null) {
    cachedGitPath = await getGitPath();
  }
  return cachedGitPath;
}

/**
 * 执行 git 命令
 */
async function git(args: string, options: GitOptions = {}): Promise<string> {
  const gitCmd = await getGitCmd();
  const result = await runCommand(`"${gitCmd}" ${args}`, options);
  if (!result.success) {
    throw new Error(`Git error: ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

/**
 * 获取当前分支名
 */
export async function getCurrentBranch(options: GitOptions = {}): Promise<string> {
  return git('rev-parse --abbrev-ref HEAD', options);
}

/**
 * 获取默认分支名（main 或 master）
 */
export async function getDefaultBranch(options: GitOptions = {}): Promise<string> {
  // 尝试常见的默认分支名
  const candidates = ['main', 'master', 'develop'];

  for (const branch of candidates) {
    try {
      await git(`rev-parse --verify ${branch}`, { ...options, silent: true });
      return branch;
    } catch {
      // 分支不存在，继续尝试下一个
    }
  }

  // 如果都不存在，返回当前分支（除非是 parallel 分支）
  const currentBranch = await getCurrentBranch(options);
  if (!currentBranch.startsWith('parallel/') && !currentBranch.startsWith('WT-')) {
    return currentBranch;
  }

  // 最后尝试获取第一个非 parallel 分支
  const branches = await git('branch --list --format="%(refname:short)"', options);
  const branchList = branches.split('\n').map(b => b.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  const nonParallelBranch = branchList.find(b => !b.startsWith('parallel/') && !b.startsWith('WT-'));

  return nonParallelBranch || 'main';
}

/**
 * 获取仓库根目录
 */
export async function getRepoRoot(options: GitOptions = {}): Promise<string> {
  return git('rev-parse --show-toplevel', options);
}

/**
 * 检查是否是 git 仓库
 */
export async function isGitRepo(cwd?: string): Promise<boolean> {
  try {
    await git('rev-parse --git-dir', { cwd, silent: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * 检查是否有未提交的更改
 */
export async function hasUncommittedChanges(options: GitOptions = {}): Promise<boolean> {
  try {
    const output = await git('status --porcelain', { ...options, silent: true });
    return output.length > 0;
  } catch {
    return false;
  }
}

/**
 * 创建新分支
 */
export async function createBranch(
  branchName: string,
  baseBranch?: string,
  options: GitOptions = {}
): Promise<void> {
  const base = baseBranch || await getCurrentBranch(options);
  await git(`checkout -b ${branchName} ${base}`, options);
  logger.debug(`Created branch: ${branchName} from ${base}`);
}

/**
 * 切换分支
 */
export async function checkoutBranch(
  branchName: string,
  options: GitOptions = {}
): Promise<void> {
  await git(`checkout ${branchName}`, options);
}

/**
 * 删除分支
 */
export async function deleteBranch(
  branchName: string,
  force = false,
  options: GitOptions = {}
): Promise<void> {
  const flag = force ? '-D' : '-d';
  await git(`branch ${flag} ${branchName}`, options);
  logger.debug(`Deleted branch: ${branchName}`);
}

/**
 * 检查分支是否存在
 */
export async function branchExists(
  branchName: string,
  options: GitOptions = {}
): Promise<boolean> {
  try {
    await git(`rev-parse --verify ${branchName}`, { ...options, silent: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * 列出所有本地分支
 */
export async function listBranches(options: GitOptions = {}): Promise<string[]> {
  const output = await git('branch --list --format="%(refname:short)"', options);
  return output
    .split('\n')
    .map(b => b.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

/**
 * 合并分支
 */
export async function mergeBranch(
  branchName: string,
  message?: string,
  options: GitOptions = {}
): Promise<{ success: boolean; conflicts?: string[] }> {
  try {
    const msgFlag = message ? `-m "${message}"` : '';
    await git(`merge ${branchName} ${msgFlag}`, options);
    return { success: true };
  } catch (error) {
    // 检查是否有冲突
    try {
      const output = await git('diff --name-only --diff-filter=U', {
        ...options,
        silent: true,
      });
      if (output) {
        return {
          success: false,
          conflicts: output.split('\n').filter(Boolean),
        };
      }
    } catch {
      // 忽略错误
    }
    throw error;
  }
}

/**
 * 中止合并
 */
export async function abortMerge(options: GitOptions = {}): Promise<void> {
  await git('merge --abort', options);
}

/**
 * 创建提交
 */
export async function commit(
  message: string,
  options: GitOptions = {}
): Promise<string> {
  // 转义消息中的双引号和反斜杠
  const escapedMessage = message.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  await git(`commit -m "${escapedMessage}"`, options);
  return git('rev-parse HEAD', options);
}

/**
 * 暂存所有更改
 */
export async function stageAll(options: GitOptions = {}): Promise<void> {
  await git('add -A', options);
}

// ============ Worktree 相关操作 ============

/**
 * 创建 worktree
 */
export async function createWorktree(
  worktreePath: string,
  branchName: string,
  baseBranch?: string,
  options: GitOptions = {}
): Promise<void> {
  const base = baseBranch || await getCurrentBranch(options);
  const absolutePath = path.resolve(options.cwd || process.cwd(), worktreePath);
  await git(`worktree add -b ${branchName} "${absolutePath}" ${base}`, options);
  logger.debug(`Created worktree: ${absolutePath} on branch ${branchName}`);
}

/**
 * 删除 worktree
 */
export async function removeWorktree(
  worktreePath: string,
  force = false,
  options: GitOptions = {}
): Promise<void> {
  const absolutePath = path.resolve(options.cwd || process.cwd(), worktreePath);
  const flag = force ? '--force' : '';
  await git(`worktree remove ${flag} "${absolutePath}"`, options);
  logger.debug(`Removed worktree: ${absolutePath}`);
}

/**
 * 列出所有 worktrees
 */
export async function listWorktrees(
  options: GitOptions = {}
): Promise<Array<{ path: string; branch: string; head: string }>> {
  const output = await git('worktree list --porcelain', options);
  const worktrees: Array<{ path: string; branch: string; head: string }> = [];

  const entries = output.split('\n\n').filter(Boolean);
  for (const entry of entries) {
    const lines = entry.split('\n');
    const worktree: { path: string; branch: string; head: string } = {
      path: '',
      branch: '',
      head: '',
    };

    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        worktree.path = line.slice(9);
      } else if (line.startsWith('HEAD ')) {
        worktree.head = line.slice(5);
      } else if (line.startsWith('branch ')) {
        worktree.branch = line.slice(7).replace('refs/heads/', '');
      }
    }

    if (worktree.path) {
      worktrees.push(worktree);
    }
  }

  return worktrees;
}

/**
 * 标准化路径用于比较（统一使用正斜杠，支持 Windows）
 */
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase();
}

/**
 * 检查 worktree 是否存在
 */
export async function worktreeExists(
  worktreePath: string,
  options: GitOptions = {}
): Promise<boolean> {
  const absolutePath = path.resolve(options.cwd || process.cwd(), worktreePath);
  const worktrees = await listWorktrees(options);
  // 标准化路径比较，解决 Windows 上正斜杠/反斜杠不一致的问题
  const normalizedTarget = normalizePath(absolutePath);
  return worktrees.some((wt) => normalizePath(wt.path) === normalizedTarget);
}

/**
 * 清理已删除的 worktrees
 */
export async function pruneWorktrees(options: GitOptions = {}): Promise<void> {
  await git('worktree prune', options);
}

/**
 * 获取两个分支之间的差异文件
 */
export async function getDiffFiles(
  branch1: string,
  branch2: string,
  options: GitOptions = {}
): Promise<string[]> {
  const output = await git(`diff --name-only ${branch1}...${branch2}`, options);
  return output.split('\n').filter(Boolean);
}

/**
 * 获取分支的提交历史
 */
export async function getCommitLog(
  branchName: string,
  count = 10,
  options: GitOptions = {}
): Promise<Array<{ hash: string; message: string; author: string; date: string }>> {
  const format = '%H|%s|%an|%aI';
  const output = await git(
    `log ${branchName} -${count} --format="${format}"`,
    options
  );

  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, message, author, date] = line.split('|');
      return { hash, message, author, date };
    });
}

/**
 * 从分支名中提取任务 ID
 * 支持两种格式：
 * - 旧格式：WT-IMPL-1 -> IMPL-1
 * - 新格式：parallel/feature/user-login-IMPL-1 -> IMPL-1
 */
export function extractTaskIdFromBranch(branchName: string): string | null {
  // 先尝试旧格式 WT-IMPL-1
  const oldMatch = branchName.match(/^WT-(.+)$/);
  if (oldMatch) {
    return oldMatch[1];
  }

  // 尝试新格式，从末尾提取任务 ID（格式: IMPL-1, IMPL-2 等）
  const newMatch = branchName.match(/([A-Z]+-\d+)$/);
  return newMatch ? newMatch[1] : null;
}

/**
 * 检测当前是否在 parallel 任务的 worktree 中
 * 如果是，返回任务 ID；否则返回 null
 */
export async function detectCurrentTaskId(options: GitOptions = {}): Promise<string | null> {
  try {
    const currentBranch = await getCurrentBranch(options);
    const taskId = extractTaskIdFromBranch(currentBranch.trim());

    if (taskId) {
      logger.debug(`Detected current task ID: ${taskId} from branch: ${currentBranch}`);
    }

    return taskId;
  } catch (error) {
    logger.debug('Failed to detect current task ID:', error);
    return null;
  }
}

/**
 * 检查当前目录是否在某个 worktree 中
 */
export async function isInWorktree(options: GitOptions = {}): Promise<boolean> {
  try {
    const worktrees = await listWorktrees(options);
    const currentDir = normalizePath(path.resolve(options.cwd || process.cwd()));

    // 检查当前目录是否是某个 worktree 的路径（使用标准化路径比较）
    return worktrees.some(wt => {
      const wtPath = normalizePath(path.resolve(wt.path));
      return currentDir === wtPath || currentDir.startsWith(wtPath + '/');
    });
  } catch {
    return false;
  }
}

/**
 * ccw-parallel 在 worktree 中创建的临时文件列表
 * 这些文件在提交时应该被排除
 * 注意：_run_agent.bat 已废弃，保留用于清理旧版本会话
 */
export const TEMP_FILES = ['TASK_PROMPT.md', '_run_agent.bat'];

/**
 * 清理 worktree 中的临时文件
 * 在提交前调用，避免临时文件被提交
 *
 * @param worktreePath - worktree 路径
 * @returns 删除的文件列表
 */
export async function cleanupTempFiles(worktreePath: string): Promise<string[]> {
  const fs = await import('fs');
  const path = await import('path');
  const deleted: string[] = [];

  for (const file of TEMP_FILES) {
    const filePath = path.join(worktreePath, file);
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        deleted.push(file);
        logger.debug(`Deleted temp file: ${filePath}`);
      }
    } catch (error) {
      logger.warn(`Failed to delete temp file ${filePath}: ${error}`);
    }
  }

  if (deleted.length > 0) {
    logger.info(`Cleaned up ${deleted.length} temp file(s): ${deleted.join(', ')}`);
  }

  return deleted;
}

/**
 * 自动提交 worktree 中未提交的变更
 * 在合并前调用，确保所有变更都已提交
 *
 * @param worktreePath - worktree 路径
 * @param taskId - 任务 ID，用于生成提交消息
 * @returns 是否有变更被提交
 */
export async function autoCommitIfNeeded(
  worktreePath: string,
  taskId: string
): Promise<{ committed: boolean; message?: string; skipped?: boolean }> {
  const fs = await import('fs');

  // 检查路径是否存在
  if (!fs.existsSync(worktreePath)) {
    logger.debug(`Worktree path does not exist, skipping: ${worktreePath}`);
    return { committed: false, skipped: true, message: 'Worktree path does not exist' };
  }

  const options: GitOptions = { cwd: worktreePath, silent: true };

  try {
    // 先清理临时文件，避免它们被提交
    await cleanupTempFiles(worktreePath);

    // 检查是否有未提交的变更
    const hasChanges = await hasUncommittedChanges(options);

    if (!hasChanges) {
      return { committed: false };
    }

    logger.warn(`Worktree ${taskId} has uncommitted changes, auto-committing...`);

    // 暂存所有变更
    await stageAll(options);

    // 提交变更
    const commitMessage = `feat(${taskId}): Auto-commit before merge`;
    await commit(commitMessage, options);

    logger.success(`Auto-committed changes for ${taskId}`);
    return { committed: true, message: commitMessage };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    logger.error(`Failed to auto-commit for ${taskId}: ${errorMsg}`);
    return { committed: false, message: `Error: ${errorMsg}` };
  }
}
