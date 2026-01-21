/**
 * 冲突检测与解决
 */

import { runCommand, getGitPath } from '../utils/shell.js';
import { abortMerge as gitAbortMerge } from '../utils/git.js';
import { logger } from '../utils/logger.js';

// 缓存 git 路径
let cachedGitPath: string | null = null;

async function getGitCmd(): Promise<string> {
  if (cachedGitPath === null) {
    cachedGitPath = await getGitPath();
  }
  return cachedGitPath;
}

export interface ConflictInfo {
  file: string;
  conflictMarkers: number;
  oursLines: number;
  theirsLines: number;
}

export interface ConflictResolution {
  file: string;
  resolved: boolean;
  strategy: 'ours' | 'theirs' | 'manual';
}

/**
 * 检测当前是否有合并冲突
 */
export async function hasConflicts(cwd: string): Promise<boolean> {
  const gitCmd = await getGitCmd();
  const result = await runCommand(
    `"${gitCmd}" diff --name-only --diff-filter=U`,
    { cwd, silent: true }
  );
  return result.stdout.trim().length > 0;
}

/**
 * 获取冲突文件列表
 */
export async function getConflictFiles(cwd: string): Promise<string[]> {
  const gitCmd = await getGitCmd();
  const result = await runCommand(
    `"${gitCmd}" diff --name-only --diff-filter=U`,
    { cwd, silent: true }
  );

  if (!result.stdout.trim()) {
    return [];
  }

  return result.stdout.trim().split('\n').filter(Boolean);
}

/**
 * 分析冲突文件详情
 */
export async function analyzeConflict(
  file: string,
  cwd: string
): Promise<ConflictInfo> {
  const gitCmd = await getGitCmd();
  const result = await runCommand(`"${gitCmd}" show :1:"${file}"`, {
    cwd,
    silent: true,
  });

  // 计算冲突标记数量
  const content = result.stdout;
  const conflictMarkers = (content.match(/^<<<<<<</gm) || []).length;
  const oursLines = (content.match(/^<<<<<<< HEAD[\s\S]*?=======/gm) || [])
    .reduce((acc, match) => acc + match.split('\n').length - 2, 0);
  const theirsLines = (content.match(/^=======[\s\S]*?>>>>>>>/gm) || [])
    .reduce((acc, match) => acc + match.split('\n').length - 2, 0);

  return {
    file,
    conflictMarkers,
    oursLines,
    theirsLines,
  };
}

/**
 * 使用特定策略解决冲突
 */
export async function resolveConflict(
  file: string,
  strategy: 'ours' | 'theirs',
  cwd: string
): Promise<ConflictResolution> {
  try {
    const gitCmd = await getGitCmd();
    await runCommand(`"${gitCmd}" checkout --${strategy} "${file}"`, { cwd });
    await runCommand(`"${gitCmd}" add "${file}"`, { cwd });

    logger.debug(`Resolved conflict in ${file} using ${strategy}`);

    return {
      file,
      resolved: true,
      strategy,
    };
  } catch (error) {
    logger.error(`Failed to resolve conflict in ${file}:`, error);

    return {
      file,
      resolved: false,
      strategy,
    };
  }
}

/**
 * 批量解决所有冲突（使用相同策略）
 */
export async function resolveAllConflicts(
  strategy: 'ours' | 'theirs',
  cwd: string
): Promise<ConflictResolution[]> {
  const files = await getConflictFiles(cwd);
  const results: ConflictResolution[] = [];

  for (const file of files) {
    const result = await resolveConflict(file, strategy, cwd);
    results.push(result);
  }

  return results;
}

/**
 * 中止当前合并
 * @deprecated 使用 utils/git.ts 中的 abortMerge
 */
export async function abortMerge(cwd: string): Promise<boolean> {
  try {
    await gitAbortMerge({ cwd });
    logger.info('Merge aborted');
    return true;
  } catch (error) {
    logger.error('Failed to abort merge:', error);
    return false;
  }
}

/**
 * 完成合并（在手动解决冲突后）
 */
export async function completeMerge(
  message: string,
  cwd: string
): Promise<boolean> {
  try {
    // 检查是否还有冲突
    if (await hasConflicts(cwd)) {
      logger.error('Cannot complete merge: unresolved conflicts remain');
      return false;
    }

    const gitCmd = await getGitCmd();
    await runCommand(`"${gitCmd}" commit -m "${message}"`, { cwd });
    logger.success('Merge completed');
    return true;
  } catch (error) {
    logger.error('Failed to complete merge:', error);
    return false;
  }
}

/**
 * 检查两个分支是否会产生冲突（不实际合并）
 */
export async function predictConflicts(
  sourceBranch: string,
  targetBranch: string,
  cwd: string
): Promise<string[]> {
  try {
    const gitCmd = await getGitCmd();
    // 使用 git merge-tree 检查潜在冲突
    const result = await runCommand(
      `"${gitCmd}" merge-tree $("${gitCmd}" merge-base ${sourceBranch} ${targetBranch}) ${sourceBranch} ${targetBranch}`,
      { cwd, silent: true }
    );

    // 解析输出找冲突
    const conflicts: string[] = [];
    const lines = result.stdout.split('\n');

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('both modified')) {
        // 提取文件名
        const match = lines[i].match(/both modified:\s+(.+)/);
        if (match) {
          conflicts.push(match[1]);
        }
      }
    }

    return conflicts;
  } catch {
    // merge-tree 可能失败，返回空数组
    return [];
  }
}

