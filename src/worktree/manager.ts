/**
 * Git Worktree 管理器
 */

import path from 'path';
import fs from 'fs/promises';
import * as git from '../utils/git.js';
import { TEMP_FILES } from '../utils/git.js';
import { logger } from '../utils/logger.js';
import { generateBranchName, generateWorktreeDirName, isParallelBranch } from '../utils/branch-naming.js';
import type { TaskDefinition, ParallelConfig, TaskType } from '../types/index.js';

export interface WorktreeInfo {
  path: string;
  branch: string;
  head: string;
  taskId?: string;
}

export interface WorktreeCreateOptions {
  projectRoot: string;
  basePath?: string;  // worktrees 存放目录，默认: projectRoot/.parallel/worktrees
  baseBranch?: string;  // 默认: main
}

/**
 * 获取 worktrees 基础目录
 */
export function getWorktreesBasePath(
  projectRoot: string,
  basePath = '.parallel/worktrees'
): string {
  return path.resolve(projectRoot, basePath);
}

export interface WorktreeConfigOptions {
  taskId: string;
  title: string;
  type?: TaskType;
  projectRoot: string;
  basePath?: string;
}

/**
 * 生成任务的 worktree 配置
 */
export function generateWorktreeConfig(options: WorktreeConfigOptions): ParallelConfig {
  const { taskId, title, type = 'feature', projectRoot, basePath } = options;

  // 生成有意义的目录名和分支名
  const worktreeName = generateWorktreeDirName({ taskId, title, type });
  const branchName = generateBranchName({ taskId, title, type });
  const worktreesBase = getWorktreesBasePath(projectRoot, basePath);
  const worktreePath = path.join(worktreesBase, worktreeName);

  return {
    worktree_name: worktreeName,
    worktree_path: worktreePath,
    branch_name: branchName,
    merge_order: 0,  // 稍后由调用者设置
  };
}

/**
 * 为 worktree 添加 git exclude 规则
 * 将临时文件添加到 .git/info/exclude，防止被 git add 添加
 */
async function addGitExcludeRules(worktreePath: string): Promise<void> {
  try {
    // worktree 的 .git 是一个文件，指向主仓库的 .git/worktrees/<name>
    const gitFile = path.join(worktreePath, '.git');
    const gitContent = await fs.readFile(gitFile, 'utf-8');

    // 解析 gitdir 路径
    const match = gitContent.match(/gitdir:\s*(.+)/);
    if (!match) {
      logger.warn(`Could not parse .git file in worktree: ${worktreePath}`);
      return;
    }

    const gitDir = match[1].trim();
    const excludeDir = path.join(gitDir, 'info');
    const excludePath = path.join(excludeDir, 'exclude');

    // 确保 info 目录存在
    await fs.mkdir(excludeDir, { recursive: true });

    // 读取现有的 exclude 内容
    let existingContent = '';
    try {
      existingContent = await fs.readFile(excludePath, 'utf-8');
    } catch {
      // 文件不存在，使用空内容
    }

    // 添加临时文件规则（如果尚未存在）
    const marker = '# ccw-parallel temp files';
    if (!existingContent.includes(marker)) {
      const rules = [
        '',
        marker,
        ...TEMP_FILES,
        '',
      ].join('\n');

      await fs.appendFile(excludePath, rules);
      logger.debug(`Added git exclude rules for temp files in: ${excludePath}`);
    }
  } catch (error) {
    logger.warn(`Failed to add git exclude rules: ${error}`);
    // 不抛出错误，这不是致命问题
  }
}

/**
 * 创建单个 worktree
 */
export async function createWorktree(
  worktreePath: string,
  branchName: string,
  options: WorktreeCreateOptions
): Promise<void> {
  const { projectRoot, baseBranch = 'main' } = options;

  logger.debug(`Creating worktree: ${branchName}`, {
    worktreePath,
    projectRoot,
    baseBranch,
  });
  logger.time(`worktree-create-${branchName}`);

  // 确保基础目录存在
  const baseDir = path.dirname(worktreePath);
  await fs.mkdir(baseDir, { recursive: true });
  logger.trace(`Base directory ensured: ${baseDir}`);

  // 检查 worktree 是否已存在
  if (await git.worktreeExists(worktreePath, { cwd: projectRoot })) {
    logger.warn(`Worktree already exists: ${worktreePath}`);
    logger.timeEnd(`worktree-create-${branchName}`);
    return;
  }

  // 创建 worktree
  await git.createWorktree(worktreePath, branchName, baseBranch, {
    cwd: projectRoot,
  });

  // 添加 git exclude 规则，防止临时文件被提交
  await addGitExcludeRules(worktreePath);

  logger.timeEnd(`worktree-create-${branchName}`);
  logger.success(`Created worktree: ${worktreePath}`);
}

/**
 * 为任务列表批量创建 worktrees
 */
export async function createWorktreesForTasks(
  tasks: TaskDefinition[],
  options: WorktreeCreateOptions
): Promise<Map<string, string>> {
  const worktreePaths = new Map<string, string>();

  logger.header('Creating Worktrees');
  logger.time('worktrees-create-all');
  logger.debug(`Creating ${tasks.length} worktrees`, {
    taskIds: tasks.map(t => t.id),
    projectRoot: options.projectRoot,
  });

  for (const task of tasks) {
    const { worktree_path, branch_name } = task.parallel_config;
    // 兼容旧格式：如果没有 branch_name，使用旧的 WT-{id} 格式
    const actualBranchName = branch_name || `WT-${task.id}`;

    try {
      await createWorktree(worktree_path, actualBranchName, options);
      worktreePaths.set(task.id, worktree_path);
    } catch (error) {
      logger.error(`Failed to create worktree for ${task.id}:`, error);
      throw error;
    }
  }

  logger.timeEnd('worktrees-create-all');
  logger.debug(`Created ${worktreePaths.size} worktrees successfully`);
  return worktreePaths;
}

/**
 * 延迟等待
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 带重试的目录删除（处理 Windows EBUSY 问题）
 * @param dirPath 要删除的目录路径
 * @param maxRetries 最大重试次数
 * @param retryDelay 重试间隔（毫秒）
 */
async function removeDirectoryWithRetry(
  dirPath: string,
  maxRetries = 5,
  retryDelay = 500
): Promise<boolean> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await fs.rm(dirPath, { recursive: true, force: true });
      return true;
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;
      // EBUSY: 资源忙（Windows 文件锁）
      // EPERM: 权限问题（可能也是文件锁导致）
      // ENOTEMPTY: 目录非空（子目录可能被锁）
      if (error.code === 'EBUSY' || error.code === 'EPERM' || error.code === 'ENOTEMPTY') {
        if (attempt < maxRetries) {
          logger.debug(`Directory busy, retry ${attempt}/${maxRetries}: ${dirPath}`);
          await sleep(retryDelay * attempt); // 递增延迟
        } else {
          logger.warn(`Failed to remove directory after ${maxRetries} retries: ${dirPath}`);
          return false;
        }
      } else if (error.code === 'ENOENT') {
        // 目录不存在，视为成功
        return true;
      } else {
        logger.warn(`Unexpected error removing directory: ${error.message}`);
        return false;
      }
    }
  }
  return false;
}

/**
 * 删除单个 worktree
 */
export async function removeWorktree(
  worktreePath: string,
  projectRoot: string,
  force = false
): Promise<void> {
  logger.debug(`Removing worktree: ${worktreePath}`, { force });
  logger.time(`worktree-remove-${path.basename(worktreePath)}`);

  try {
    // 检查 worktree 是否存在
    if (!(await git.worktreeExists(worktreePath, { cwd: projectRoot }))) {
      logger.debug(`Worktree does not exist: ${worktreePath}`);
      // 但目录可能残留，尝试清理
      await removeDirectoryWithRetry(worktreePath);
      logger.timeEnd(`worktree-remove-${path.basename(worktreePath)}`);
      return;
    }

    await git.removeWorktree(worktreePath, force, { cwd: projectRoot });
    logger.timeEnd(`worktree-remove-${path.basename(worktreePath)}`);
    logger.success(`Removed worktree: ${worktreePath}`);
  } catch (error) {
    logger.warn(`Failed to remove worktree ${worktreePath}:`, error);
    if (force) {
      // 强制删除目录（带重试）
      logger.debug('Attempting force delete of worktree directory with retry');
      const removed = await removeDirectoryWithRetry(worktreePath);
      if (removed) {
        logger.debug('Force delete successful');
      } else {
        logger.error('Force delete failed after retries');
      }
      await git.pruneWorktrees({ cwd: projectRoot });
    }
    logger.timeEnd(`worktree-remove-${path.basename(worktreePath)}`);
  }
}

/**
 * 删除所有任务的 worktrees
 */
export async function removeAllWorktrees(
  tasks: Array<{ id: string; worktree_path: string }>,
  projectRoot: string,
  force = false
): Promise<void> {
  logger.header('Removing Worktrees');

  for (const task of tasks) {
    await removeWorktree(task.worktree_path, projectRoot, force);
  }

  // 清理可能残留的 worktree 引用
  await git.pruneWorktrees({ cwd: projectRoot });
}

/**
 * 列出项目中所有的 worktrees
 */
export async function listProjectWorktrees(
  projectRoot: string
): Promise<WorktreeInfo[]> {
  const worktrees = await git.listWorktrees({ cwd: projectRoot });

  return worktrees.map((wt) => ({
    path: wt.path,
    branch: wt.branch,
    head: wt.head,
    // 支持新旧两种分支名格式
    taskId: isParallelBranch(wt.branch)
      ? git.extractTaskIdFromBranch(wt.branch) || undefined
      : undefined,
  }));
}

/**
 * 检查 worktree 是否有未提交的更改
 */
export async function hasWorktreeChanges(worktreePath: string): Promise<boolean> {
  return git.hasUncommittedChanges({ cwd: worktreePath });
}

/**
 * 获取 worktree 中的最新提交
 */
export async function getWorktreeHead(worktreePath: string): Promise<string> {
  const result = await git.getCommitLog('HEAD', 1, { cwd: worktreePath });
  return result[0]?.hash || '';
}

/**
 * 清理 worktrees 目录
 * @param projectRoot 项目根目录
 * @param basePath worktrees 目录相对路径
 * @param force 是否强制删除（包括非空目录）
 */
export async function cleanupWorktreesDirectory(
  projectRoot: string,
  basePath = '.parallel/worktrees',
  force = false
): Promise<void> {
  const worktreesBase = getWorktreesBasePath(projectRoot, basePath);

  try {
    const entries = await fs.readdir(worktreesBase);
    if (entries.length === 0) {
      await fs.rmdir(worktreesBase);
      logger.debug(`Removed empty worktrees directory: ${worktreesBase}`);
    } else if (force) {
      // 先尝试逐个删除子目录（更容易定位问题）
      for (const entry of entries) {
        const entryPath = path.join(worktreesBase, entry);
        const removed = await removeDirectoryWithRetry(entryPath);
        if (removed) {
          logger.debug(`Removed worktree subdirectory: ${entryPath}`);
        }
      }
      // 最后删除父目录
      const removed = await removeDirectoryWithRetry(worktreesBase);
      if (removed) {
        logger.debug(`Removed worktrees directory: ${worktreesBase}`);
      }
    }
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error.code !== 'ENOENT') {
      logger.warn(`Failed to cleanup worktrees directory: ${error.message}`);
    }
    // ENOENT: 目录不存在，忽略
  }
}

