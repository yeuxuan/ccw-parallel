/**
 * MCP Tool: parallel_launch
 * 创建 worktrees 并打开新终端窗口执行任务
 */

import path from 'path';
import { createWorktreesForTasks } from '../worktree/manager.js';
import { launchTerminalsForTasks } from '../terminal/launcher.js';
import { createSession, updateTaskStatus } from '../state/session-state.js';
import { generateAllTaskPrompts } from '../core/task-planner.js';
import { selectSelfTask } from '../core/agent-assigner.js';
import { getRepoRoot, getCurrentBranch, isGitRepo } from '../utils/git.js';
import { logger } from '../utils/logger.js';
import type {
  ParallelLaunchInput,
  ParallelLaunchOutput,
  MCPToolDefinition,
} from '../types/mcp.js';
import type { TaskDefinition } from '../types/task.js';

export const parallelLaunchToolDefinition: MCPToolDefinition = {
  name: 'parallel_launch',
  description: '创建 worktrees 并打开新终端窗口执行任务。指定 self_task_id 表示当前 Claude Code 执行的任务。',
  inputSchema: {
    type: 'object',
    properties: {
      tasks: {
        type: 'array',
        description: '任务定义列表',
        items: {
          type: 'object',
        },
      },
      project_root: {
        type: 'string',
        description: '项目根目录路径（必须是 git 仓库）',
      },
      session_id: {
        type: 'string',
        description: '会话 ID（可选，用于恢复会话）',
      },
      self_task_id: {
        type: 'string',
        description: '当前 Claude Code 自己执行的任务 ID（仅在 participant 模式下有效）',
      },
      mode: {
        type: 'string',
        enum: ['coordinator', 'participant'],
        description: '执行模式：coordinator（默认）- 主终端只负责协调和合并，所有任务在独立终端执行；participant - 主终端也执行一个任务',
      },
      agent_config: {
        type: 'object',
        description: 'Agent 启动配置（可选）',
        properties: {
          codex: {
            type: 'object',
            properties: {
              command: { type: 'string', description: '自定义 codex 命令路径' },
              autoApprove: { type: 'boolean', description: '自动批准（--full-auto），默认 true' },
            },
          },
          claude: {
            type: 'object',
            properties: {
              command: { type: 'string', description: '自定义 claude 命令路径' },
              maxTurns: { type: 'number', description: '最大执行轮次（--max-turns）' },
              skipPermissions: { type: 'boolean', description: '跳过权限提示（--dangerously-skip-permissions）' },
            },
          },
          autoDone: { type: 'boolean', description: '完成后自动调用 ccw-parallel done' },
        },
      },
    },
    required: ['tasks', 'project_root'],
  },
};

export async function parallelLaunch(input: ParallelLaunchInput): Promise<ParallelLaunchOutput> {
  const { tasks: rawTasks, project_root, self_task_id, agent_config, mode = 'coordinator' } = input;

  logger.setContext({ component: 'parallel-launch' });
  logger.time('parallel-launch-total');

  // 解析 tasks 参数（可能是 JSON 字符串或已解析的数组）
  let inputTasks: TaskDefinition[];
  if (typeof rawTasks === 'string') {
    try {
      inputTasks = JSON.parse(rawTasks);
      logger.debug('Parsed tasks from JSON string');
    } catch (e) {
      logger.error('Failed to parse tasks JSON string', { error: e });
      throw new Error('Invalid tasks format: expected JSON array');
    }
  } else if (Array.isArray(rawTasks)) {
    inputTasks = rawTasks;
  } else {
    throw new Error('Invalid tasks format: expected array or JSON string');
  }

  logger.debug('parallelLaunch called', {
    taskCount: inputTasks?.length || 0,
    projectRoot: project_root,
    selfTaskId: self_task_id,
    mode,
    hasAgentConfig: !!agent_config,
  });

  if (!inputTasks || inputTasks.length === 0) {
    logger.error('No tasks provided');
    throw new Error('No tasks provided. Please provide a task list.');
  }

  const tasks = inputTasks as TaskDefinition[];

  logger.header('Launching Parallel Execution');

  // 使用指定的项目路径或当前目录
  const targetDir = project_root || process.cwd();

  // 检查是否在 git 仓库中
  if (!(await isGitRepo(targetDir))) {
    throw new Error(`Not a git repository: ${targetDir}. Please ensure the project_root is a git repository.`);
  }

  // 获取项目根目录和当前分支
  const projectRoot = await getRepoRoot({ cwd: targetDir });
  const baseBranch = await getCurrentBranch({ cwd: projectRoot });

  // 根据 mode 决定是否需要 self task
  let selfTaskId: string | undefined = undefined;

  if (mode === 'participant') {
    // participant 模式：主终端需要执行一个任务
    selfTaskId = self_task_id;
    if (!selfTaskId) {
      // 找到标记为 is_self 的任务
      const selfTask = tasks.find((t) => t.meta.is_self);
      selfTaskId = selfTask?.id;
    }

    // 验证 selfTaskId 是否有效（必须存在于任务列表中）
    if (selfTaskId && !tasks.some((t) => t.id === selfTaskId)) {
      logger.warn(`Invalid self_task_id: ${selfTaskId}, task not found in list`);
      selfTaskId = undefined;
    }

    // 如果没有有效的 selfTaskId，使用兜底策略选择最合适的任务
    if (!selfTaskId && tasks.length > 0) {
      const selfTaskIndex = selectSelfTask(tasks);
      if (selfTaskIndex >= 0 && selfTaskIndex < tasks.length) {
        selfTaskId = tasks[selfTaskIndex].id;
        logger.info(`No self task specified, selected fallback task using strategy: ${selfTaskId}`);
      } else {
        // 极端情况：策略失败，回退到第一个任务
        selfTaskId = tasks[0].id;
        logger.warn(`Self task selection failed, falling back to first task: ${selfTaskId}`);
      }
    }
    logger.info(`Participant mode: main terminal will execute task ${selfTaskId}`);
  } else {
    // coordinator 模式：主终端不执行任务，只负责协调和合并
    logger.info('Coordinator mode: main terminal will only coordinate and merge, all tasks run in separate terminals');
  }

  // 更新任务的 is_self 标记，同时将路径统一转换为绝对路径
  // coordinator 模式：所有任务 is_self = false
  // participant 模式：selfTaskId 对应的任务 is_self = true
  const updatedTasks = tasks.map((task) => ({
    ...task,
    meta: {
      ...task.meta,
      is_self: mode === 'participant' && task.id === selfTaskId,
    },
    parallel_config: {
      ...task.parallel_config,
      // 统一转换为绝对路径，避免 MCP 工作目录不是项目目录时路径解析错误
      worktree_path: path.resolve(projectRoot, task.parallel_config.worktree_path),
    },
  }));

  // 1. 创建 worktrees
  logger.info('Creating worktrees...');
  logger.time('step-1-worktrees');
  await createWorktreesForTasks(updatedTasks, {
    projectRoot,
    baseBranch,
  });
  logger.timeEnd('step-1-worktrees');

  // 2. 生成任务提示词文件
  logger.info('Generating task prompts...');
  logger.time('step-2-prompts');
  await generateAllTaskPrompts(updatedTasks);
  logger.timeEnd('step-2-prompts');

  // 3. 创建会话
  logger.info('Creating session...');
  logger.time('step-3-session');
  const session = await createSession(projectRoot, baseBranch, updatedTasks);
  logger.timeEnd('step-3-session');
  logger.debug('Session created', { sessionId: session.session_id });

  // 4. 为其他任务启动终端窗口（只启动没有依赖或依赖已满足的任务）
  const otherTasks = updatedTasks.filter((t) => !t.meta.is_self);

  // 过滤出可以立即启动的任务（无依赖或依赖的任务是当前 Claude 执行的）
  const readyTasks = otherTasks.filter((task) => {
    const deps = task.context.depends_on || [];
    if (deps.length === 0) {
      return true; // 无依赖，可以立即启动
    }
    // 如果所有依赖都是 self 任务（当前 Claude 会先执行），则可以启动
    // 但实际上应该等待 self 任务完成后再启动
    // 所以这里只启动真正无依赖的任务
    return false;
  });

  const pendingTasks = otherTasks.filter((task) => {
    const deps = task.context.depends_on || [];
    return deps.length > 0;
  });

  if (pendingTasks.length > 0) {
    logger.info(`Tasks with dependencies (will start after deps complete): ${pendingTasks.map(t => t.id).join(', ')}`);
  }

  logger.info(`Launching ${readyTasks.length} terminal windows (${pendingTasks.length} waiting for dependencies)...`);
  logger.time('step-4-terminals');

  const launchResults = await launchTerminalsForTasks(readyTasks, 'auto', agent_config);
  logger.timeEnd('step-4-terminals');

  // 5. 更新任务状态
  // - self 任务和无依赖任务设为 running
  // - 有依赖的任务保持 pending，等待依赖完成后再启动
  for (const task of updatedTasks) {
    if (task.meta.is_self || readyTasks.some((t) => t.id === task.id)) {
      await updateTaskStatus(projectRoot, task.id, 'running');
    }
    // 有依赖的任务保持 pending 状态
  }

  // 6. 准备返回结果
  const selfTask = updatedTasks.find((t) => t.meta.is_self);

  const taskResults = updatedTasks.map((task) => {
    const launchResult = launchResults.get(task.id);
    return {
      id: task.id,
      agent: task.meta.assigned_agent,
      worktree_path: task.parallel_config.worktree_path,
      is_self: task.meta.is_self,
      terminal_launched: task.meta.is_self ? false : (launchResult?.success || false),
    };
  });

  // 7. 计算 self_task 的依赖状态
  let selfTaskReady = true;
  let selfTaskBlockedBy: string[] = [];

  if (selfTask) {
    const selfDeps = selfTask.context.depends_on || [];
    if (selfDeps.length > 0) {
      // 检查依赖任务的状态（刚 launch 时，其他任务都是 running 或 pending）
      selfTaskBlockedBy = selfDeps.filter(depId => {
        const depTask = updatedTasks.find(t => t.id === depId);
        return depTask && depTask.status !== 'completed';
      });
      selfTaskReady = selfTaskBlockedBy.length === 0;
    }
  }

  logger.separator();
  logger.success('Parallel execution launched!');

  if (mode === 'coordinator') {
    logger.info(`\nCoordinator mode: ${updatedTasks.length} tasks launched in separate terminals`);
    logger.info('Main terminal is ready for coordination tasks:');
    logger.info('  - Check status: ccw-parallel status');
    logger.info('  - Merge completed tasks: ccw-parallel merge');
  } else if (selfTask) {
    logger.info(`\nYour task (${selfTask.id}): ${selfTask.title}`);
    logger.info(`Worktree: ${selfTask.parallel_config.worktree_path}`);
    if (selfTaskReady) {
      logger.info('\nPlease start working on this task now.');
    } else {
      logger.warn(`\nYour task is blocked by: ${selfTaskBlockedBy.join(', ')}`);
      logger.info('Please wait for these tasks to complete first.');
    }
    logger.info(`When done, run: ccw-parallel done ${selfTask.id}`);
  }

  logger.timeEnd('parallel-launch-total');
  logger.debug('parallelLaunch completed', {
    sessionId: session.session_id,
    mode,
    launchedWindows: readyTasks.filter((t) => launchResults.get(t.id)?.success).length,
    totalTasks: updatedTasks.length,
    selfTaskReady,
    selfTaskBlockedBy,
  });
  logger.clearContext();

  return {
    session_id: session.session_id,
    mode,
    launched_windows: readyTasks.filter((t) => launchResults.get(t.id)?.success).length,
    tasks: taskResults,
    self_task: selfTask,
    self_worktree_path: selfTask?.parallel_config.worktree_path,
    self_task_ready: mode === 'coordinator' ? true : selfTaskReady,  // coordinator 模式下主终端始终 ready
    self_task_blocked_by: mode === 'coordinator' ? [] : selfTaskBlockedBy,
  };
}

