/**
 * MCP Tool: parallel_done
 * 标记某个任务完成
 */

import { getSession, updateTaskStatus, areAllTasksCompleted } from '../state/session-state.js';
import { stageAll, commit, hasUncommittedChanges, detectCurrentTaskId, cleanupTempFiles } from '../utils/git.js';
import { launchTerminalForTask } from '../terminal/launcher.js';
import { logger } from '../utils/logger.js';
import type {
  ParallelDoneInput,
  ParallelDoneOutput,
  MCPToolDefinition,
} from '../types/mcp.js';

export const parallelDoneToolDefinition: MCPToolDefinition = {
  name: 'parallel_done',
  description: '标记任务完成。如不指定 task_id，自动从当前 worktree 分支检测。',
  inputSchema: {
    type: 'object',
    properties: {
      task_id: {
        type: 'string',
        description: '要标记完成的任务 ID（可选，不指定则自动检测）',
      },
      project_root: {
        type: 'string',
        description: '项目根目录路径',
      },
      session_id: {
        type: 'string',
        description: '会话 ID（可选）',
      },
      error: {
        type: 'string',
        description: '如果任务失败，提供错误信息',
      },
    },
    required: [],
  },
};

export async function parallelDone(input: ParallelDoneInput): Promise<ParallelDoneOutput> {
  const { project_root, session_id, error } = input;
  let { task_id } = input;

  logger.setContext({ component: 'parallel-done' });
  logger.time('parallel-done-total');
  logger.debug('parallelDone called', {
    taskId: task_id,
    projectRoot: project_root,
    sessionId: session_id,
    hasError: !!error,
  });

  // 如果没有指定 task_id，尝试自动检测
  if (!task_id) {
    logger.debug('No task_id provided, attempting auto-detection');
    const detected = await detectCurrentTaskId({ cwd: project_root });
    if (detected) {
      task_id = detected;
      logger.info(`Auto-detected task: ${task_id}`);
    } else {
      logger.error('Could not auto-detect task_id from worktree');
      throw new Error('No task_id provided and could not auto-detect from current worktree. Please specify task_id.');
    }
  }

  // 获取会话
  const session = await getSession(project_root);

  if (!session) {
    throw new Error('No active session found.');
  }

  if (session_id && session.session_id !== session_id) {
    throw new Error(`Session ${session_id} not found.`);
  }

  // 查找任务
  const task = session.tasks.find((t) => t.id === task_id);
  if (!task) {
    throw new Error(`Task ${task_id} not found in session.`);
  }

  if (task.status === 'completed') {
    logger.warn(`Task ${task_id} is already marked as completed.`);
    const allCompleted = await areAllTasksCompleted(session.project_root);
    const currentSession = await getSession(session.project_root);
    return {
      success: true,
      task_id,
      new_status: 'completed',
      project_root: session.project_root,
      all_tasks_completed: allCompleted,
      remaining_tasks: allCompleted ? [] : currentSession?.tasks
        .filter(t => t.status !== 'completed' && t.status !== 'failed')
        .map(t => ({ id: t.id, status: t.status, title: t.title })) || [],
    };
  }

  // 检查是否有错误
  if (error) {
    logger.warn(`Task ${task_id} failed: ${error}`);
    await updateTaskStatus(session.project_root, task_id, 'failed', error);
    const allCompleted = await areAllTasksCompleted(session.project_root);
    const currentSession = await getSession(session.project_root);
    return {
      success: true,
      task_id,
      new_status: 'failed',
      project_root: session.project_root,
      all_tasks_completed: allCompleted,
      remaining_tasks: allCompleted ? [] : currentSession?.tasks
        .filter(t => t.status !== 'completed' && t.status !== 'failed')
        .map(t => ({ id: t.id, status: t.status, title: t.title })) || [],
    };
  }

  // 检查 worktree 中是否有未提交的更改
  try {
    // 先清理临时文件，避免它们被提交
    await cleanupTempFiles(task.worktree_path);

    const hasChanges = await hasUncommittedChanges({ cwd: task.worktree_path });

    if (hasChanges) {
      logger.info(`Committing changes in ${task_id}...`);

      // 自动提交更改
      await stageAll({ cwd: task.worktree_path });
      await commit(`feat(${task_id}): Complete task implementation`, {
        cwd: task.worktree_path,
      });

      logger.success(`Changes committed for ${task_id}`);
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logger.warn(`Could not auto-commit for ${task_id}: ${errorMsg}`);
    // 继续标记完成，即使提交失败
  }

  // 更新任务状态
  await updateTaskStatus(session.project_root, task_id, 'completed');
  logger.success(`Task ${task_id} marked as completed!`);

  // 检查是否有等待此任务的依赖任务，如果有且依赖已满足，则启动它们
  const updatedSession = await getSession(session.project_root);
  if (updatedSession) {
    const completedTaskIds = new Set(
      updatedSession.tasks
        .filter((t) => t.status === 'completed')
        .map((t) => t.id)
    );

    // 找出依赖刚完成任务且现在所有依赖都已满足的 pending 任务
    const readyToLaunch = updatedSession.tasks.filter((t) => {
      if (t.status !== 'pending') return false;
      const deps = t.depends_on || [];
      if (deps.length === 0) return false;
      // 检查是否依赖于刚完成的任务
      if (!deps.includes(task_id)) return false;
      // 检查所有依赖是否都已完成
      return deps.every((dep) => completedTaskIds.has(dep));
    });

    if (readyToLaunch.length > 0) {
      logger.info(`\nLaunching ${readyToLaunch.length} dependent task(s): ${readyToLaunch.map(t => t.id).join(', ')}`);

      for (const pendingTask of readyToLaunch) {
        try {
          // 启动终端窗口
          const result = await launchTerminalForTask(
            {
              id: pendingTask.id,
              worktreePath: pendingTask.worktree_path,
              agent: pendingTask.assigned_agent,
            },
            'auto'
          );

          if (result.success) {
            // 更新状态为 running
            await updateTaskStatus(session.project_root, pendingTask.id, 'running');
            logger.success(`Launched ${pendingTask.id} (${pendingTask.assigned_agent})`);
          } else {
            logger.warn(`Failed to launch ${pendingTask.id}: ${result.error}`);
          }
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : String(err);
          logger.warn(`Error launching ${pendingTask.id}: ${errorMsg}`);
        }
      }
    }
  }

  // 检查是否所有任务都完成了
  const allCompleted = await areAllTasksCompleted(session.project_root);

  if (allCompleted) {
    logger.separator();
    logger.success('All tasks completed!');
    logger.info('You can now merge all changes:');
    logger.info('  ccw-parallel merge');
  } else {
    // 显示剩余任务
    const finalSession = await getSession(session.project_root);
    const remaining = finalSession?.tasks.filter(
      (t) => t.status !== 'completed' && t.status !== 'failed'
    ) || [];
    logger.info(`\n${remaining.length} task(s) still in progress.`);
  }

  logger.timeEnd('parallel-done-total');
  logger.debug('parallelDone completed', { taskId: task_id, status: 'completed' });
  logger.clearContext();

  return {
    success: true,
    task_id,
    new_status: 'completed',
    project_root: session.project_root,
    all_tasks_completed: allCompleted,
    remaining_tasks: allCompleted ? [] : (await getSession(session.project_root))?.tasks
      .filter(t => t.status !== 'completed' && t.status !== 'failed')
      .map(t => ({ id: t.id, status: t.status, title: t.title })) || [],
  };
}

