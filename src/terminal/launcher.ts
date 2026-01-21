/**
 * 终端启动统一接口
 */

import * as fs from 'fs';
import * as path from 'path';
import { selectBestTerminal, getTerminalCapabilities } from './detector.js';
import { WindowsTerminalAdapter } from './windows-terminal.js';
import { ITerm2Adapter } from './iterm2.js';
import { TmuxAdapter } from './tmux.js';
import { WezTermAdapter } from './wezterm.js';
import { runCommand, getWtExePath } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type {
  TerminalType,
  TerminalAdapter,
  TerminalLaunchOptions,
  TerminalLaunchResult,
} from '../types/terminal.js';
import type { TaskDefinition } from '../types/task.js';
import type { AgentLaunchConfig } from '../types/mcp.js';

/**
 * 获取终端适配器
 */
function getAdapter(type: TerminalType): TerminalAdapter | null {
  switch (type) {
    case 'windows-terminal':
      return new WindowsTerminalAdapter();
    case 'iterm2':
      return new ITerm2Adapter();
    case 'tmux':
      return new TmuxAdapter();
    case 'wezterm':
      return new WezTermAdapter();
    default:
      return null;
  }
}

/**
 * Agent 命令构建结果
 */
export interface AgentCommandResult {
  /** Windows cmd 格式的命令 */
  windowsCmd: string;
  /** Unix bash 格式的命令 */
  unixCmd: string;
  /** Agent 类型 */
  agent: 'codex' | 'claude';
  /** 工作目录 */
  worktreePath: string;
  /** 任务 ID */
  taskId: string;
}

/**
 * 构建 Agent 执行命令（交互模式）
 *
 * 基于官方文档：
 * - Codex CLI: https://developers.openai.com/codex/cli/reference/
 *   - 使用 `codex [--full-auto] "prompt"` 交互模式
 *
 * - Claude Code CLI: https://code.claude.com/docs/en/cli-reference
 *   - 使用 `claude --append-system-prompt-file <file> "prompt"` 交互模式
 *   - 支持 --max-turns 限制执行轮次
 *   - 支持 --dangerously-skip-permissions 跳过权限提示
 *
 * 返回包含 Windows 和 Unix 两种格式命令的对象
 */
export function buildAgentCommand(
  task: TaskDefinition,
  agentConfig?: AgentLaunchConfig
): AgentCommandResult {
  const agent = task.meta.assigned_agent as 'codex' | 'claude';
  const worktreePath = task.parallel_config.worktree_path;
  const taskId = task.id;
  const autoDone = agentConfig?.autoDone ?? false;

  logger.debug(`Building agent command for task ${taskId}`, {
    agent,
    worktreePath,
    autoDone,
    agentConfig,
  });

  // 构建完成后的回调命令
  const doneCmdWin = autoDone ? ` && ccw-parallel done ${taskId}` : '';
  const doneCmdUnix = autoDone ? ` && ccw-parallel done ${taskId}` : '';

  if (agent === 'codex') {
    const codexCmd = agentConfig?.codex?.command || 'codex';
    const autoApprove = agentConfig?.codex?.autoApprove ?? true;
    const approveFlag = autoApprove ? '--full-auto ' : '';

    // Windows cmd 格式
    const windowsCmd = `${codexCmd} ${approveFlag}"Read TASK_PROMPT.md and execute the task"${doneCmdWin}`;

    // Unix bash 格式
    // 转义路径中的单引号
    const unixWorktreePath = worktreePath
      .replace(/\\/g, '/')
      .replace(/^([A-Za-z]):/, '/$1')
      .replace(/'/g, "'\\''");
    const unixCmd = `cd '${unixWorktreePath}' && ${codexCmd} ${approveFlag}"Read TASK_PROMPT.md and execute the task"${doneCmdUnix}`;

    logger.trace('Codex command built', { windowsCmd, unixCmd });
    return { windowsCmd, unixCmd, agent, worktreePath, taskId };
  } else {
    const claudeCmd = agentConfig?.claude?.command || 'claude';
    const maxTurns = agentConfig?.claude?.maxTurns;
    const skipPermissions = agentConfig?.claude?.skipPermissions ?? false;

    // 构建可选参数
    const flags: string[] = [];
    if (skipPermissions) {
      flags.push('--dangerously-skip-permissions');
    }
    if (maxTurns) {
      flags.push(`--max-turns ${maxTurns}`);
    }
    // 使用 --append-system-prompt-file 加载任务提示词文件
    flags.push('--append-system-prompt-file TASK_PROMPT.md');
    const flagsStr = flags.length > 0 ? flags.join(' ') + ' ' : '';

    // Windows cmd 格式
    const windowsCmd = `${claudeCmd} ${flagsStr}"Execute the task"${doneCmdWin}`;

    // Unix bash 格式
    const unixCmd = `${claudeCmd} ${flagsStr}"Execute the task"${doneCmdUnix}`;

    logger.trace('Claude command built', { windowsCmd, unixCmd });
    return { windowsCmd, unixCmd, agent, worktreePath, taskId };
  }
}

/**
 * 清理 Windows 启动脚本（兼容旧版本会话）
 * @deprecated 新版本不再生成 bat 脚本，保留此函数用于清理旧会话
 */
export function cleanupWindowsLauncherScript(worktreePath: string): void {
  const scriptPath = path.join(worktreePath, '_run_agent.bat');
  try {
    if (fs.existsSync(scriptPath)) {
      fs.unlinkSync(scriptPath);
    }
  } catch {
    // 忽略清理错误
  }
}

/**
 * 启动单个终端窗口
 */
export async function launchTerminal(
  options: TerminalLaunchOptions,
  preferredTerminal?: TerminalType | 'auto'
): Promise<TerminalLaunchResult> {
  logger.debug('launchTerminal called', {
    title: options.title,
    cwd: options.cwd,
    shell: options.shell,
    preferredTerminal,
  });
  logger.time(`terminal-launch-${options.title}`);

  // 选择最佳终端
  const terminalType = await selectBestTerminal(preferredTerminal);
  logger.debug(`Selected terminal type: ${terminalType}`);

  if (terminalType === 'unknown') {
    // 降级到直接执行
    logger.warn('No supported terminal found, falling back to background execution');
    const result = await launchFallback(options);
    logger.timeEnd(`terminal-launch-${options.title}`);
    return result;
  }

  const adapter = getAdapter(terminalType);

  if (!adapter) {
    logger.warn(`No adapter for terminal type: ${terminalType}`);
    const result = await launchFallback(options);
    logger.timeEnd(`terminal-launch-${options.title}`);
    return result;
  }

  // 检查适配器是否可用
  const available = await adapter.detect();
  if (!available) {
    logger.warn(`Terminal ${terminalType} not available`);
    const result = await launchFallback(options);
    logger.timeEnd(`terminal-launch-${options.title}`);
    return result;
  }

  // 启动终端
  logger.debug(`Launching terminal using adapter: ${terminalType}`);
  const result = await adapter.launch(options);
  logger.timeEnd(`terminal-launch-${options.title}`);
  logger.debug('Terminal launch result', { success: result.success, error: result.error });
  return result;
}

/**
 * 降级启动方式
 * 优先尝试使用 Windows Terminal 在当前窗口打开新 tab
 */
async function launchFallback(
  options: TerminalLaunchOptions
): Promise<TerminalLaunchResult> {
  const { title, cwd, command } = options;

  try {
    const platform = process.platform;

    if (platform === 'win32') {
      // Windows: 优先尝试使用 Windows Terminal 打开 tab
      const wtPath = await getWtExePath();

      if (wtPath) {
        const escapedTitle = title.replace(/"/g, '\\"');
        const escapedCwd = cwd.replace(/"/g, '\\"');

        // 尝试 Windows Terminal（在当前窗口打开 tab）
        // 注意：不在 command 外层加引号，避免与 command 内部的引号冲突
        const wtResult = await runCommand(
          `"${wtPath}" -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" cmd /k ${command}`,
          { silent: true }
        );

        if (wtResult.success) {
          return {
            success: true,
            terminal_type: 'windows-terminal',
          };
        }

        // wt.exe -w 0 失败，尝试 -w last
        const wtLastResult = await runCommand(
          `"${wtPath}" -w last new-tab --title "${escapedTitle}" -d "${escapedCwd}" cmd /k ${command}`,
          { silent: true }
        );

        if (wtLastResult.success) {
          return {
            success: true,
            terminal_type: 'windows-terminal',
          };
        }
      }

      // Windows Terminal 不可用，降级到 start 命令（会打开新窗口）
      logger.warn('Windows Terminal not available, falling back to start command (new window)');
      const escapedCwdForStart = cwd.replace(/"/g, '""');
      const result = await runCommand(
        `start "${title}" cmd /k "cd /d ""${escapedCwdForStart}"" && ${command}"`,
        { silent: true }
      );

      return {
        success: result.success,
        terminal_type: 'cmd',
        error: result.success ? undefined : result.stderr,
      };
    } else {
      // Unix: 尝试使用 xterm 或 x-terminal-emulator
      const terminals = ['x-terminal-emulator', 'xterm', 'gnome-terminal', 'konsole'];

      for (const term of terminals) {
        const checkResult = await runCommand(`which ${term}`, { silent: true });
        if (checkResult.success && checkResult.stdout.trim()) {
          // 使用 which 返回的完整路径
          const termPath = checkResult.stdout.trim();
          const result = await runCommand(
            `"${termPath}" -e "cd ${cwd} && ${command}"`,
            { silent: true }
          );

          return {
            success: result.success,
            terminal_type: 'unknown',
            error: result.success ? undefined : result.stderr,
          };
        }
      }

      return {
        success: false,
        terminal_type: 'unknown',
        error: 'No terminal emulator found',
      };
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      terminal_type: 'unknown',
      error: errorMessage,
    };
  }
}

/**
 * 为任务列表启动终端窗口
 */
export async function launchTerminalsForTasks(
  tasks: TaskDefinition[],
  preferredTerminal?: TerminalType | 'auto',
  agentConfig?: AgentLaunchConfig
): Promise<Map<string, TerminalLaunchResult>> {
  const results = new Map<string, TerminalLaunchResult>();
  const isWindows = process.platform === 'win32';

  logger.header('Launching Terminal Windows');
  logger.setContext({ component: 'terminal-launcher' });
  logger.time('launch-all-terminals');
  logger.debug('launchTerminalsForTasks called', {
    taskCount: tasks.length,
    platform: process.platform,
    isWindows,
    preferredTerminal,
    hasAgentConfig: !!agentConfig,
  });

  // 过滤掉当前 Claude Code 自己执行的任务
  const otherTasks = tasks.filter((task) => !task.meta.is_self);
  logger.debug(`Filtered ${tasks.length - otherTasks.length} self tasks, ${otherTasks.length} to launch`);

  // 并行启动所有终端窗口
  const launchPromises = otherTasks.map(async (task, index) => {
    // 稍微错开启动时间（每个任务间隔 200ms），避免资源争用
    await new Promise((resolve) => setTimeout(resolve, index * 200));

    const cmdResult = buildAgentCommand(task, agentConfig);

    let options: TerminalLaunchOptions;

    if (isWindows) {
      // Windows: 直接使用 cmd 执行命令（不再生成 bat 脚本）
      options = {
        title: `[${task.id}] ${task.title}`,
        cwd: cmdResult.worktreePath,
        command: cmdResult.windowsCmd,
        shell: 'cmd',
      };
    } else {
      // Unix: 直接使用 bash 命令
      options = {
        title: `[${task.id}] ${task.title}`,
        cwd: cmdResult.worktreePath,
        command: cmdResult.unixCmd,
        shell: 'bash',
      };
    }

    logger.info(`Launching terminal for task ${task.id}...`);
    const result = await launchTerminal(options, preferredTerminal);

    if (result.success) {
      logger.success(`Terminal launched for ${task.id}`);
    } else {
      logger.error(`Failed to launch terminal for ${task.id}: ${result.error}`);
    }

    return { taskId: task.id, result };
  });

  // 等待所有终端启动完成
  const launchResults = await Promise.all(launchPromises);

  // 将结果转换为 Map
  for (const { taskId, result } of launchResults) {
    results.set(taskId, result);
  }

  logger.timeEnd('launch-all-terminals');
  const successCount = Array.from(results.values()).filter(r => r.success).length;
  logger.debug('Terminal launch summary', {
    total: otherTasks.length,
    success: successCount,
    failed: otherTasks.length - successCount,
  });
  logger.clearContext();

  return results;
}

/**
 * 为单个任务启动终端窗口（简化接口）
 * 用于 parallel-done 触发依赖任务时使用
 */
export async function launchTerminalForTask(
  taskInfo: {
    id: string;
    worktreePath: string;
    agent: 'codex' | 'claude';
  },
  preferredTerminal?: TerminalType | 'auto',
  agentConfig?: AgentLaunchConfig
): Promise<TerminalLaunchResult> {
  const isWindows = process.platform === 'win32';
  logger.debug(`launchTerminalForTask called for ${taskInfo.id}`, {
    agent: taskInfo.agent,
    worktreePath: taskInfo.worktreePath,
    isWindows,
  });

  // 构建简化的 TaskDefinition
  const task: TaskDefinition = {
    id: taskInfo.id,
    title: taskInfo.id,
    description: '',
    status: 'pending',
    meta: {
      type: 'feature',
      assigned_agent: taskInfo.agent,
      is_self: false,
    },
    context: {
      requirements: [],
      focus_paths: [],
      acceptance: [],
      depends_on: [],
    },
    parallel_config: {
      worktree_name: `WT-${taskInfo.id}`,
      worktree_path: taskInfo.worktreePath,
      branch_name: `WT-${taskInfo.id}`,  // 简化场景使用默认分支名
      merge_order: 0,
    },
  };

  const cmdResult = buildAgentCommand(task, agentConfig);

  let options: TerminalLaunchOptions;

  if (isWindows) {
    // Windows: 直接使用 cmd 执行命令（不再生成 bat 脚本）
    options = {
      title: `[${task.id}] ${task.title}`,
      cwd: cmdResult.worktreePath,
      command: cmdResult.windowsCmd,
      shell: 'cmd',
    };
  } else {
    options = {
      title: `[${task.id}] ${task.title}`,
      cwd: cmdResult.worktreePath,
      command: cmdResult.unixCmd,
      shell: 'bash',
    };
  }

  logger.info(`Launching terminal for task ${task.id}...`);
  const result = await launchTerminal(options, preferredTerminal);

  if (result.success) {
    logger.success(`Terminal launched for ${task.id}`);
  } else {
    logger.error(`Failed to launch terminal for ${task.id}: ${result.error}`);
  }

  return result;
}

/**
 * 获取支持的终端列表
 */
export async function getSupportedTerminals(): Promise<
  Array<{ type: TerminalType; available: boolean; capabilities: ReturnType<typeof getTerminalCapabilities> }>
> {
  const types: TerminalType[] = [
    'windows-terminal',
    'iterm2',
    'tmux',
    'wezterm',
    'gnome-terminal',
    'konsole',
  ];

  const results = await Promise.all(
    types.map(async (type) => {
      const adapter = getAdapter(type);
      const available = adapter ? await adapter.detect() : false;
      const capabilities = getTerminalCapabilities(type);

      return {
        type,
        available,
        capabilities: { ...capabilities, available },
      };
    })
  );

  return results;
}

