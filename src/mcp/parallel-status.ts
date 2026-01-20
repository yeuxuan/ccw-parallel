/**
 * MCP Tool: parallel_status
 * 查看所有并行任务的执行状态
 */

import { getSession } from '../state/session-state.js';
import { hasWorktreeChanges } from '../worktree/manager.js';
import { logger } from '../utils/logger.js';
import type {
  ParallelStatusInput,
  ParallelStatusOutput,
  MCPToolDefinition,
} from '../types/mcp.js';

export const parallelStatusToolDefinition: MCPToolDefinition = {
  name: 'parallel_status',
  description: '查看所有并行任务的执行状态',
  inputSchema: {
    type: 'object',
    properties: {
      project_root: {
        type: 'string',
        description: '项目根目录路径',
      },
      session_id: {
        type: 'string',
        description: '会话 ID（可选，默认使用当前会话）',
      },
    },
    required: [],
  },
};

export async function parallelStatus(input: ParallelStatusInput): Promise<ParallelStatusOutput> {
  const { project_root, session_id } = input;

  logger.setContext({ component: 'parallel-status' });
  logger.time('parallel-status-total');
  logger.debug('parallelStatus called', { projectRoot: project_root, sessionId: session_id });

  // 获取会话
  const session = await getSession(project_root);

  if (!session) {
    logger.error('No active session found');
    throw new Error('No active session found. Please run parallel_launch first.');
  }

  // 如果指定了 session_id，检查是否匹配
  if (session_id && session.session_id !== session_id) {
    throw new Error(`Session ${session_id} not found. Current session: ${session.session_id}`);
  }

  logger.header('Parallel Execution Status');
  logger.info(`Session: ${session.session_id}`);
  logger.info(`Base Branch: ${session.base_branch}`);
  logger.info(`Status: ${session.status}`);
  logger.separator();

  // 统计
  const completedCount = session.tasks.filter((t) => t.status === 'completed').length;
  const runningCount = session.tasks.filter((t) => t.status === 'running').length;
  const failedCount = session.tasks.filter((t) => t.status === 'failed').length;

  // 构建任务状态信息
  const taskStatuses = await Promise.all(
    session.tasks.map(async (task) => {
      let progress = '';

      // 检查 worktree 是否有改动
      if (task.status === 'running') {
        try {
          const hasChanges = await hasWorktreeChanges(task.worktree_path);
          progress = hasChanges ? 'has changes' : 'no changes yet';
        } catch {
          progress = 'worktree not accessible';
        }
      } else if (task.status === 'completed') {
        progress = task.completed_at ? `completed at ${task.completed_at}` : 'completed';
      } else if (task.status === 'failed') {
        progress = task.error || 'unknown error';
      }

      // 显示任务状态
      const selfMark = task.is_self ? ' (self)' : '';
      logger.task(task.id, task.status, `${task.assigned_agent}${selfMark} - ${progress}`);

      return {
        id: task.id,
        title: task.title,  // 使用保存的任务标题
        status: task.status,
        agent: task.assigned_agent,
        is_self: task.is_self,
        progress: progress || undefined,
      };
    })
  );

  logger.separator();
  logger.info(`Completed: ${completedCount}/${session.tasks.length}`);
  logger.info(`Running: ${runningCount}`);
  if (failedCount > 0) {
    logger.warn(`Failed: ${failedCount}`);
  }

  const allCompleted = completedCount + failedCount === session.tasks.length;
  const readyToMerge = allCompleted && failedCount === 0;

  if (readyToMerge) {
    logger.success('\nAll tasks completed! Ready to merge.');
    logger.info('Run: ccw-parallel merge');
  } else if (allCompleted) {
    logger.warn('\nSome tasks failed. Please review before merging.');
  }

  logger.timeEnd('parallel-status-total');
  logger.debug('parallelStatus completed', {
    completedCount,
    runningCount,
    failedCount,
    readyToMerge,
  });
  logger.clearContext();

  return {
    session_id: session.session_id,
    status: session.status,
    tasks: taskStatuses,
    completed_count: completedCount,
    total_count: session.tasks.length,
    ready_to_merge: readyToMerge,
  };
}

