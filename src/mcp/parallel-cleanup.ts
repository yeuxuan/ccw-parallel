/**
 * MCP Tool: parallel_cleanup
 * 清理所有 worktrees 和临时分支
 */

import {
  getSession,
  deleteSession,
  archiveSession,
} from '../state/session-state.js';
import { removeAllWorktrees, cleanupWorktreesDirectory, removeWorktree } from '../worktree/manager.js';
import { deleteTaskBranches } from '../worktree/merger.js';
import { checkoutBranch, listWorktrees, listBranches, deleteBranch, pruneWorktrees, getDefaultBranch, getCurrentBranch } from '../utils/git.js';
import { isParallelBranch } from '../utils/branch-naming.js';
import { logger } from '../utils/logger.js';
import type {
  ParallelCleanupInput,
  ParallelCleanupOutput,
  MCPToolDefinition,
} from '../types/mcp.js';

export const parallelCleanupToolDefinition: MCPToolDefinition = {
  name: 'parallel_cleanup',
  description: '清理所有 worktrees 和临时分支',
  inputSchema: {
    type: 'object',
    properties: {
      project_root: {
        type: 'string',
        description: '项目根目录路径',
      },
      session_id: {
        type: 'string',
        description: '会话 ID（可选）',
      },
      force: {
        type: 'boolean',
        description: '强制清理（即使有未完成的任务）',
      },
    },
    required: [],
  },
};

export async function parallelCleanup(input: ParallelCleanupInput): Promise<ParallelCleanupOutput> {
  const { project_root, session_id, force = false } = input;

  logger.setContext({ component: 'parallel-cleanup' });
  logger.time('parallel-cleanup-total');
  logger.debug('parallelCleanup called', {
    projectRoot: project_root,
    sessionId: session_id,
    force,
  });

  // 获取会话
  const session = await getSession(project_root);

  if (!session) {
    logger.warn('No active session found. Cleaning up orphaned resources...');
    logger.header('Cleaning Up Orphaned Resources');

    const projectRoot = project_root || process.cwd();

    // 先切换到默认分支，避免删除当前所在的分支失败
    try {
      const defaultBranch = await getDefaultBranch({ cwd: projectRoot });
      await checkoutBranch(defaultBranch, { cwd: projectRoot });
      logger.debug(`Switched to default branch: ${defaultBranch}`);
    } catch (err) {
      logger.warn(`Could not switch to default branch: ${err}`);
    }

    // 即使没有 session，也清理残留的 worktrees 和分支
    const removedWorktrees = await cleanupOrphanedWorktrees(projectRoot);
    const removedBranches = await cleanupOrphanedBranches(projectRoot);

    // 清理 worktrees 目录
    await cleanupWorktreesDirectory(projectRoot, '.parallel/worktrees', true);
    await cleanupWorktreesDirectory(projectRoot, '.worktrees', true);

    logger.separator();
    logger.success('Orphan cleanup completed!');
    logger.info(`Removed ${removedWorktrees.length} orphaned worktree(s)`);
    logger.info(`Removed ${removedBranches.length} orphaned branch(es)`);

    logger.timeEnd('parallel-cleanup-total');
    logger.clearContext();

    return {
      removed_worktrees: removedWorktrees,
      removed_branches: removedBranches,
      session_archived: false,
    };
  }

  if (session_id && session.session_id !== session_id) {
    throw new Error(`Session ${session_id} not found.`);
  }

  logger.header('Cleaning Up Parallel Session');
  logger.info(`Session: ${session.session_id}`);

  // 检查是否有未完成的任务
  const incompleteTasks = session.tasks.filter(
    (t) => t.status === 'running' || t.status === 'pending'
  );

  if (incompleteTasks.length > 0 && !force) {
    throw new Error(
      `Session has ${incompleteTasks.length} incomplete task(s). ` +
        'Use force=true to clean up anyway, or complete/cancel the tasks first.'
    );
  }

  // 切换到主分支
  try {
    await checkoutBranch(session.base_branch, { cwd: session.project_root });
  } catch (err) {
    logger.warn(`Could not checkout ${session.base_branch}: ${err}`);
  }

  // 删除 worktrees（批量处理）
  logger.info('Removing worktrees...');
  const worktreeTasks = session.tasks.map((t) => ({
    id: t.id,
    worktree_path: t.worktree_path,
  }));

  try {
    await removeAllWorktrees(worktreeTasks, session.project_root, true);
  } catch (err) {
    logger.warn(`Failed to remove some worktrees: ${err}`);
  }
  const removedWorktrees = worktreeTasks.map(t => t.worktree_path);

  // 清理所有残留的 parallel worktrees（不在 session 中的）
  logger.info('Cleaning up orphaned worktrees...');
  const orphanedWorktrees = await cleanupOrphanedWorktrees(session.project_root);
  removedWorktrees.push(...orphanedWorktrees);

  // 删除分支
  logger.info('Removing branches...');
  const removedBranches = await deleteTaskBranches(session.tasks, session.project_root, true);

  // 清理所有残留的 parallel 分支
  logger.info('Cleaning up orphaned branches...');
  const orphanedBranches = await cleanupOrphanedBranches(session.project_root);
  removedBranches.push(...orphanedBranches);

  // 清理 worktrees 目录（包括非空目录）
  await cleanupWorktreesDirectory(session.project_root, '.parallel/worktrees', true);
  await cleanupWorktreesDirectory(session.project_root, '.worktrees', true);

  // 归档或删除会话
  let sessionArchived = false;
  try {
    if (session.status === 'completed' || session.merged_tasks.length > 0) {
      // 归档已完成的会话
      await archiveSession(session.project_root);
      sessionArchived = true;
      logger.info('Session archived');
    } else {
      // 删除未完成的会话
      await deleteSession(session.project_root);
      logger.info('Session deleted');
    }
  } catch (err) {
    logger.warn(`Failed to archive/delete session: ${err}`);
  }

  logger.separator();
  logger.success('Cleanup completed!');
  logger.info(`Removed ${removedWorktrees.length} worktree(s)`);
  logger.info(`Removed ${removedBranches.length} branch(es)`);

  logger.timeEnd('parallel-cleanup-total');
  logger.debug('parallelCleanup completed', {
    removedWorktreesCount: removedWorktrees.length,
    removedBranchesCount: removedBranches.length,
    sessionArchived,
  });
  logger.clearContext();

  return {
    removed_worktrees: removedWorktrees,
    removed_branches: removedBranches,
    session_archived: sessionArchived,
  };
}

/**
 * 标准化路径用于比较（统一正斜杠，Windows 上不区分大小写）
 */
function normalizePath(p: string): string {
  const normalized = p.replace(/\\/g, '/');
  // Windows 路径不区分大小写
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * 清理所有残留的 parallel worktrees（不在 session 中的）
 * 通过 git worktree list 获取所有实际存在的 worktrees
 */
async function cleanupOrphanedWorktrees(projectRoot: string): Promise<string[]> {
  const removedWorktrees: string[] = [];

  try {
    const allWorktrees = await listWorktrees({ cwd: projectRoot });
    const normalizedProjectRoot = normalizePath(projectRoot);

    for (const wt of allWorktrees) {
      // 跳过主 worktree（即项目根目录）
      if (normalizePath(wt.path) === normalizedProjectRoot) {
        continue;
      }

      // 检查是否是 parallel 创建的 worktree（通过分支名或路径判断）
      const normalizedPath = normalizePath(wt.path);
      const isParallel = isParallelBranch(wt.branch) ||
        normalizedPath.includes('.worktrees') ||
        normalizedPath.includes('.parallel/worktrees') ||
        normalizedPath.includes('/wt-') ||
        wt.branch.startsWith('WT-');

      if (isParallel) {
        try {
          await removeWorktree(wt.path, projectRoot, true);
          removedWorktrees.push(wt.path);
          logger.debug(`Removed orphaned worktree: ${wt.path}`);
        } catch (err) {
          logger.warn(`Failed to remove orphaned worktree ${wt.path}: ${err}`);
        }
      }
    }

    // 运行 git worktree prune 清理无效引用
    await pruneWorktrees({ cwd: projectRoot });
  } catch (err) {
    logger.warn(`Failed to cleanup orphaned worktrees: ${err}`);
  }

  return removedWorktrees;
}

/**
 * 清理所有残留的 parallel 分支
 * 通过 git branch 获取所有分支，删除以 parallel/ 或 WT- 开头的分支
 */
async function cleanupOrphanedBranches(projectRoot: string): Promise<string[]> {
  const removedBranches: string[] = [];

  try {
    const allBranches = await listBranches({ cwd: projectRoot });
    const currentBranch = await getCurrentBranch({ cwd: projectRoot });

    for (const branch of allBranches) {
      // 跳过当前分支（无法删除当前所在的分支）
      if (branch === currentBranch) {
        logger.debug(`Skipping current branch: ${branch}`);
        continue;
      }

      if (isParallelBranch(branch)) {
        try {
          await deleteBranch(branch, true, { cwd: projectRoot });
          removedBranches.push(branch);
          logger.debug(`Removed orphaned branch: ${branch}`);
        } catch (err) {
          logger.warn(`Failed to remove orphaned branch ${branch}: ${err}`);
        }
      }
    }
  } catch (err) {
    logger.warn(`Failed to cleanup orphaned branches: ${err}`);
  }

  return removedBranches;
}

