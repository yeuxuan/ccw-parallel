/**
 * Worktree 合并逻辑
 */

import * as git from '../utils/git.js';
import { logger } from '../utils/logger.js';
import type { SessionTask, MergeResult } from '../types/index.js';

export interface MergeOptions {
  projectRoot: string;
  baseBranch?: string;
  autoResolve?: boolean;
  commitMessageTemplate?: string;
}

export interface SingleMergeResult {
  taskId: string;
  branchName: string;
  success: boolean;
  conflicts?: string[];
  commitHash?: string;
  error?: string;
}

/**
 * 合并单个任务分支到目标分支
 */
export async function mergeTaskBranch(
  task: SessionTask,
  options: MergeOptions
): Promise<SingleMergeResult> {
  const { projectRoot, baseBranch = 'main', commitMessageTemplate } = options;
  const branchName = task.branch_name;

  logger.debug(`mergeTaskBranch: ${branchName}`, { taskId: task.id, baseBranch });
  logger.time(`merge-${branchName}`);
  logger.info(`Merging ${branchName} into ${baseBranch}...`);

  try {
    // 确保在主分支
    await git.checkoutBranch(baseBranch, { cwd: projectRoot });

    // 生成合并消息
    const message = commitMessageTemplate
      ? commitMessageTemplate
          .replace('{{task_id}}', task.id)
          .replace('{{branch}}', branchName)
      : `Merge ${branchName}: ${task.id}`;

    // 执行合并
    const result = await git.mergeBranch(branchName, message, { cwd: projectRoot });

    if (!result.success && result.conflicts) {
      logger.warn(`Merge conflicts detected in ${branchName}:`, result.conflicts);
      return {
        taskId: task.id,
        branchName,
        success: false,
        conflicts: result.conflicts,
      };
    }

    // 获取合并后的 commit hash
    const commitLog = await git.getCommitLog('HEAD', 1, { cwd: projectRoot });

    logger.timeEnd(`merge-${branchName}`);
    logger.success(`Successfully merged ${branchName}`);
    logger.debug('Merge successful', { branchName, commitHash: commitLog[0]?.hash });
    return {
      taskId: task.id,
      branchName,
      success: true,
      commitHash: commitLog[0]?.hash,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error(`Failed to merge ${branchName}:`, errorMessage);

    // 尝试中止合并
    try {
      await git.abortMerge({ cwd: projectRoot });
    } catch {
      // 忽略
    }

    logger.timeEnd(`merge-${branchName}`);
    return {
      taskId: task.id,
      branchName,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * 按顺序合并所有已完成的任务分支
 */
export async function mergeAllTasks(
  tasks: SessionTask[],
  options: MergeOptions
): Promise<MergeResult> {
  const { projectRoot, baseBranch = 'main' } = options;

  logger.header('Merging All Tasks');
  logger.time('merge-all-tasks');
  logger.debug('mergeAllTasks called', {
    totalTasks: tasks.length,
    projectRoot,
    baseBranch,
  });

  // 过滤出已完成且未合并的任务
  const completedTasks = tasks.filter((task) => task.status === 'completed');
  logger.debug(`Found ${completedTasks.length} completed tasks to merge`);

  if (completedTasks.length === 0) {
    logger.warn('No completed tasks to merge');
    return {
      success: true,
      merged_branches: [],
      final_branch: baseBranch,
    };
  }

  // 确保从主分支开始
  await git.checkoutBranch(baseBranch, { cwd: projectRoot });

  const mergedBranches: string[] = [];
  const conflicts: MergeResult['conflicts'] = [];

  // 按顺序合并
  for (const task of completedTasks) {
    const result = await mergeTaskBranch(task, options);

    if (result.success) {
      mergedBranches.push(result.branchName);
    } else if (result.conflicts) {
      conflicts.push({
        task_id: task.id,
        files: result.conflicts,
        resolved: false,
      });

      // 如果有冲突，停止后续合并
      logger.error(
        `Stopping merge process due to conflicts in ${task.id}`
      );
      break;
    } else if (result.error) {
      logger.error(`Merge failed for ${task.id}: ${result.error}`);
      break;
    }
  }

  const hasConflicts = conflicts.length > 0;
  const success = !hasConflicts && mergedBranches.length === completedTasks.length;

  logger.timeEnd('merge-all-tasks');
  logger.debug('mergeAllTasks completed', {
    success,
    mergedCount: mergedBranches.length,
    conflictCount: conflicts.length,
  });

  return {
    success,
    merged_branches: mergedBranches,
    conflicts: hasConflicts ? conflicts : undefined,
    final_branch: baseBranch,
  };
}

/**
 * 删除已合并的分支
 */
export async function deleteTaskBranches(
  tasks: SessionTask[],
  projectRoot: string,
  force = false
): Promise<string[]> {
  const deletedBranches: string[] = [];

  for (const task of tasks) {
    const branchName = task.branch_name;

    try {
      // 检查分支是否存在
      if (await git.branchExists(branchName, { cwd: projectRoot })) {
        await git.deleteBranch(branchName, force, { cwd: projectRoot });
        deletedBranches.push(branchName);
        logger.debug(`Deleted branch: ${branchName}`);
      }
    } catch (error) {
      logger.warn(`Failed to delete branch ${branchName}:`, error);
    }
  }

  return deletedBranches;
}

/**
 * 检查分支是否已经合并到目标分支
 */
export async function isBranchMerged(
  branchName: string,
  targetBranch: string,
  projectRoot: string
): Promise<boolean> {
  try {
    const result = await git.getDiffFiles(targetBranch, branchName, {
      cwd: projectRoot,
    });
    return result.length === 0;
  } catch {
    return false;
  }
}

/**
 * 获取两个分支之间的差异文件列表
 */
export async function getBranchDiff(
  sourceBranch: string,
  targetBranch: string,
  projectRoot: string
): Promise<string[]> {
  return git.getDiffFiles(sourceBranch, targetBranch, { cwd: projectRoot });
}

