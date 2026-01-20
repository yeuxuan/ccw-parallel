/**
 * Tmux 适配器
 */

import { runCommand } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type {
  TerminalAdapter,
  TerminalCapabilities,
  TerminalLaunchOptions,
  TerminalLaunchResult,
} from '../types/terminal.js';

export class TmuxAdapter implements TerminalAdapter {
  type = 'tmux' as const;

  async detect(): Promise<boolean> {
    // 检查是否在 tmux 会话中
    if (process.env.TMUX) {
      return true;
    }

    // 检查 tmux 是否可用
    const result = await runCommand('which tmux', { silent: true });
    return result.success;
  }

  getCapabilities(): TerminalCapabilities {
    return {
      type: 'tmux',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    };
  }

  async launch(options: TerminalLaunchOptions): Promise<TerminalLaunchResult> {
    const { title, cwd, command } = options;

    try {
      // 检查是否在 tmux 会话中
      const inTmux = !!process.env.TMUX;

      if (inTmux) {
        // 在当前 tmux 会话中创建新窗口
        // 使用单引号包裹命令，避免 $(...) 在当前 shell 展开
        const escapedCommand = command.replace(/'/g, "'\\''");
        const result = await runCommand(
          `tmux new-window -n "${title}" -c "${cwd}" '${escapedCommand}'`,
          { silent: true }
        );

        if (!result.success) {
          throw new Error(result.stderr || 'Failed to create tmux window');
        }
      } else {
        // 创建新的 tmux 会话
        // 使用单引号包裹命令，避免 $(...) 在当前 shell 展开
        const escapedCommand = command.replace(/'/g, "'\\''");
        const sessionName = `ccw-${Date.now()}`;
        const result = await runCommand(
          `tmux new-session -d -s "${sessionName}" -n "${title}" -c "${cwd}" '${escapedCommand}'`,
          { silent: true }
        );

        if (!result.success) {
          throw new Error(result.stderr || 'Failed to create tmux session');
        }

        logger.info(`Created tmux session: ${sessionName}`);
      }

      return {
        success: true,
        terminal_type: 'tmux',
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Failed to launch tmux:', errorMessage);

      return {
        success: false,
        terminal_type: 'tmux',
        error: errorMessage,
      };
    }
  }
}

/**
 * 创建新的 tmux 窗口
 */
export async function createWindow(
  title: string,
  cwd: string,
  command: string,
  sessionName?: string
): Promise<boolean> {
  try {
    const session = sessionName || '';
    const targetFlag = session ? `-t "${session}"` : '';

    const result = await runCommand(
      `tmux new-window ${targetFlag} -n "${title}" -c "${cwd}" "${command}"`,
      { silent: true }
    );

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 创建新的 tmux 会话
 */
export async function createSession(
  sessionName: string,
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  try {
    const result = await runCommand(
      `tmux new-session -d -s "${sessionName}" -n "${title}" -c "${cwd}" "${command}"`,
      { silent: true }
    );

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 拆分当前窗格
 */
export async function splitPane(
  direction: 'horizontal' | 'vertical',
  cwd: string,
  command: string
): Promise<boolean> {
  try {
    const splitFlag = direction === 'horizontal' ? '-h' : '-v';

    const result = await runCommand(
      `tmux split-window ${splitFlag} -c "${cwd}" "${command}"`,
      { silent: true }
    );

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 列出所有 tmux 会话
 */
export async function listSessions(): Promise<string[]> {
  try {
    const result = await runCommand('tmux list-sessions -F "#{session_name}"', {
      silent: true,
    });

    if (!result.success) {
      return [];
    }

    return result.stdout.split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * 切换到指定会话
 */
export async function switchSession(sessionName: string): Promise<boolean> {
  try {
    const result = await runCommand(`tmux switch-client -t "${sessionName}"`, {
      silent: true,
    });

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 关闭会话
 */
export async function killSession(sessionName: string): Promise<boolean> {
  try {
    const result = await runCommand(`tmux kill-session -t "${sessionName}"`, {
      silent: true,
    });

    return result.success;
  } catch {
    return false;
  }
}

