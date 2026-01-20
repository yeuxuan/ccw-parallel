/**
 * MCP Tool: parallel_merge
 * 合并已完成的 worktrees 到主分支
 */

import {
  getSession,
  updateSession,
  markTaskMerged,
} from '../state/session-state.js';
import { mergeAllTasks, deleteTaskBranches } from '../worktree/merger.js';
import { removeAllWorktrees, cleanupWorktreesDirectory } from '../worktree/manager.js';
import { checkoutBranch, detectCurrentTaskId, autoCommitIfNeeded } from '../utils/git.js';
import { calculateSmartMergeOrder, applySmartMergeOrder } from '../worktree/smart-merger.js';
import { logger } from '../utils/logger.js';

import type {
  ParallelMergeInput,
  ParallelMergeOutput,
  MCPToolDefinition,
} from '../types/mcp.js';

export const parallelMergeToolDefinition: MCPToolDefinition = {
  name: 'parallel_merge',
  description: '智能合并已完成的任务到主分支。支持冲突预测和优化合并顺序。可以指定 task_id 合并单个任务，或不指定合并所有已完成的任务。如果不指定 task_id，会自动检测当前 worktree 的任务。',
  inputSchema: {
    type: 'object',
    properties: {
      task_id: {
        type: 'string',
        description: '要合并的任务 ID（可选，不指定则自动检测当前任务或合并所有已完成的任务）',
      },
      project_root: {
        type: 'string',
        description: '项目根目录路径',
      },
      session_id: {
        type: 'string',
        description: '会话 ID（可选）',
      },
      skip_cleanup: {
        type: 'boolean',
        description: '跳过清理已合并任务的 worktree',
      },
    },
    required: [],
  },
};

export async function parallelMerge(input: ParallelMergeInput): Promise<ParallelMergeOutput> {
  let { task_id } = input;
  const { project_root, session_id, skip_cleanup = false } = input;

  logger.setContext({ component: 'parallel-merge' });
  logger.time('parallel-merge-total');
  logger.debug('parallelMerge called', {
    taskId: task_id,
    projectRoot: project_root,
    sessionId: session_id,
    skipCleanup: skip_cleanup,
  });

  // 如果没有指定 task_id，尝试自动检测
  if (!task_id) {
    logger.debug('No task_id provided, attempting auto-detection');
    const detected = await detectCurrentTaskId({ cwd: project_root });
    if (detected) {
      task_id = detected;
      logger.info(`Auto-detected task: ${task_id}`);
    } else {
      logger.debug('Could not auto-detect task_id, will merge all completed tasks');
      // 不抛出错误，因为不指定 task_id 时默认行为是合并所有已完成任务
    }
  }

  // 获取会话
  const session = await getSession(project_root);

  if (!session) {
    logger.error('No active session found');
    throw new Error('No active session found.');
  }

  if (session_id && session.session_id !== session_id) {
    throw new Error(`Session ${session_id} not found.`);
  }

  logger.header('Merging Parallel Tasks');
  logger.info(`Session: ${session.session_id}`);
  logger.info(`Base Branch: ${session.base_branch}`);

  // 确保在主分支
  await checkoutBranch(session.base_branch, { cwd: session.project_root });

  // 获取要合并的任务
  let tasksToMerge = session.tasks
    .filter((t) => t.status === 'completed')
    .filter((t) => !session.merged_tasks.includes(t.id));

  // 如果指定了 task_id，只合并该任务
  if (task_id) {
    const targetTask = tasksToMerge.find((t) => t.id === task_id);
    if (!targetTask) {
      const task = session.tasks.find((t) => t.id === task_id);
      if (!task) {
        throw new Error(`Task ${task_id} not found.`);
      }
      if (task.status !== 'completed') {
        throw new Error(`Task ${task_id} is not completed yet (status: ${task.status}).`);
      }
      if (session.merged_tasks.includes(task_id)) {
        throw new Error(`Task ${task_id} has already been merged.`);
      }
    }
    tasksToMerge = targetTask ? [targetTask] : [];
  }

  if (tasksToMerge.length === 0) {
    logger.warn('No tasks to merge.');
    return {
      success: true,
      merged_branches: [],
      final_branch: session.base_branch,
    };
  }

  logger.info(`Merging ${tasksToMerge.length} task(s): ${tasksToMerge.map(t => t.id).join(', ')}`);

  // 自动提交 worktree 中未提交的变更
  logger.info('\nChecking for uncommitted changes in worktrees...');
  const autoCommitResults: Array<{ taskId: string; committed: boolean; message?: string; skipped?: boolean }> = [];

  for (const task of tasksToMerge) {
    if (task.worktree_path) {
      const result = await autoCommitIfNeeded(task.worktree_path, task.id);
      autoCommitResults.push({ taskId: task.id, ...result });
    }
  }

  const committedCount = autoCommitResults.filter(r => r.committed).length;
  const skippedCount = autoCommitResults.filter(r => r.skipped).length;

  if (committedCount > 0) {
    logger.success(`Auto-committed ${committedCount} worktree(s) with uncommitted changes`);
  }
  if (skippedCount > 0) {
    logger.warn(`Skipped ${skippedCount} worktree(s) (path not found)`);
  }
  if (committedCount === 0 && skippedCount === 0) {
    logger.info('All worktrees have clean working directories');
  }

  // 计算智能合并顺序（仅在合并多个任务时）
  let orderedTasks = tasksToMerge;
  if (tasksToMerge.length > 1) {
    try {
      logger.info('\nCalculating smart merge order...');

      // 从 session 中获取完整的任务定义
      const taskDefinitions = tasksToMerge.map(t => {
        // 创建简化的 TaskDefinition 用于依赖分析
        return {
          id: t.id,
          title: t.title,  // 使用保存的任务标题
          description: '',
          status: t.status,
          meta: {
            type: 'feature' as const,
            assigned_agent: t.assigned_agent,
            is_self: t.is_self,
          },
          context: {
            requirements: [],
            focus_paths: [],
            acceptance: [],
            depends_on: t.depends_on || [], // 从 session 恢复依赖关系
          },
          parallel_config: {
            worktree_name: t.branch_name,
            worktree_path: t.worktree_path,
            branch_name: t.branch_name,
            merge_order: 0,
          },
        };
      });

      const smartOrder = await calculateSmartMergeOrder(
        taskDefinitions,
        tasksToMerge,
        session.base_branch,
        session.project_root
      );

      // 应用智能顺序
      orderedTasks = applySmartMergeOrder(tasksToMerge, smartOrder.order);

      logger.success(`Smart merge order applied (strategy: ${smartOrder.strategy})`);
      logger.info(`Estimated conflicts: ${smartOrder.estimatedConflicts}`);
    } catch (error) {
      logger.warn('Failed to calculate smart merge order, using default order:', error);
      // 继续使用原顺序
    }
  }

  // 执行合并
  const mergeResult = await mergeAllTasks(orderedTasks, {
    projectRoot: session.project_root,
    baseBranch: session.base_branch,
    commitMessageTemplate: 'feat({{task_id}}): Merge parallel task',
  });

  // 更新已合并的任务
  for (const branch of mergeResult.merged_branches) {
    const mergedTaskId = branch.replace('WT-', '');
    await markTaskMerged(session.project_root, mergedTaskId);
  }

  if (mergeResult.success) {
    logger.success(`Successfully merged ${mergeResult.merged_branches.length} branch(es)`);

    // 清理已合并任务的 worktree
    if (!skip_cleanup && mergeResult.merged_branches.length > 0) {
      logger.info('\nCleaning up merged worktrees...');

      const mergedTaskIds = mergeResult.merged_branches.map(b => b.replace('WT-', ''));
      const mergedTasks = session.tasks.filter(t => mergedTaskIds.includes(t.id));

      // 只删除已合并的 worktrees
      const worktreeTasks = mergedTasks.map((t) => ({
        id: t.id,
        worktree_path: t.worktree_path,
      }));
      await removeAllWorktrees(worktreeTasks, session.project_root, true);

      // 只删除已合并的分支
      await deleteTaskBranches(mergedTasks, session.project_root, true);

      logger.success('Cleanup completed');
    }

    // 检查是否所有任务都已合并
    const updatedSession = await getSession(session.project_root);
    const allMerged = updatedSession?.tasks.every(
      t => t.status === 'failed' || updatedSession.merged_tasks.includes(t.id)
    );

    if (allMerged) {
      await updateSession(session.project_root, { status: 'completed' });
      await cleanupWorktreesDirectory(session.project_root);
      logger.separator();
      logger.success('All tasks merged! Session completed.');
    } else {
      // 显示剩余任务状态
      const remaining = updatedSession?.tasks.filter(
        t => t.status !== 'failed' && !updatedSession.merged_tasks.includes(t.id)
      );
      if (remaining && remaining.length > 0) {
        logger.info(`\nRemaining tasks: ${remaining.map(t => `${t.id}(${t.status})`).join(', ')}`);
      }
    }

    logger.info(`Final branch: ${session.base_branch}`);
  } else {
    logger.error('Merge failed with conflicts');

    if (mergeResult.conflicts) {
      for (const conflict of mergeResult.conflicts) {
        logger.error(`  ${conflict.task_id}: ${conflict.files.join(', ')}`);
      }
    }

    logger.info('\nPlease resolve conflicts manually, then retry.');
  }

  logger.timeEnd('parallel-merge-total');
  logger.debug('parallelMerge completed', {
    success: mergeResult.success,
    mergedCount: mergeResult.merged_branches.length,
    hasConflicts: !!mergeResult.conflicts,
  });
  logger.clearContext();

  return mergeResult;
}

