/**
 * Windows Terminal 适配器
 */

import { runCommand } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type {
  TerminalAdapter,
  TerminalCapabilities,
  TerminalLaunchOptions,
  TerminalLaunchResult,
} from '../types/terminal.js';

export class WindowsTerminalAdapter implements TerminalAdapter {
  type = 'windows-terminal' as const;

  async detect(): Promise<boolean> {
    // 检查是否在 Windows Terminal 中运行
    if (process.env.WT_SESSION) {
      return true;
    }

    // 检查 wt.exe 是否可用
    const result = await runCommand('where wt.exe', { silent: true });
    return result.success;
  }

  getCapabilities(): TerminalCapabilities {
    return {
      type: 'windows-terminal',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    };
  }

  async launch(options: TerminalLaunchOptions): Promise<TerminalLaunchResult> {
    const { title, cwd, command, shell } = options;

    try {
      // 构建 Windows Terminal 命令
      // wt [options] [command ; command ...]
      // -w 0: 在当前窗口打开新标签页
      // -w -1: 打开新窗口
      // -d: 设置工作目录
      // --title: 设置标签页标题

      // 默认使用 cmd（Windows 原生）
      const shellToUse: string = shell || 'cmd';

      // 转义 title 和 cwd 中的双引号
      const escapedTitle = title.replace(/"/g, '\\"');
      const escapedCwd = cwd.replace(/"/g, '\\"');

      let wtCommand: string;

      if (shellToUse === 'cmd') {
        // 使用 cmd 执行命令
        // 命令格式: wt.exe -w 0 new-tab --title "title" -d "cwd" cmd /k "command"
        wtCommand = `wt.exe -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" cmd /k "${command}"`;
      } else if (shellToUse === 'powershell' || shellToUse === 'pwsh') {
        // PowerShell
        const escapedCommand = command.replace(/"/g, '\\"');
        wtCommand = `wt.exe -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" ${shellToUse} -NoExit -Command "${escapedCommand}"`;
      } else if (shellToUse === 'bash') {
        // bash (Git Bash or WSL)
        const unixCwd = cwd
          .replace(/\\/g, '/')
          .replace(/^([A-Za-z]):/, '/$1')
          .replace(/'/g, "'\\''");  // 转义单引号
        const bashCommand = `cd '${unixCwd}' && ${command}`;
        const escapedBashCommand = bashCommand.replace(/'/g, "'\\''");
        wtCommand = `wt.exe -w 0 new-tab --title "${escapedTitle}" bash -c '${escapedBashCommand}'`;
      } else {
        // 其他 shell
        const escapedCommand = command.replace(/"/g, '\\"');
        wtCommand = `wt.exe -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" ${shellToUse} /k "${escapedCommand}"`;
      }

      logger.debug(`Launching Windows Terminal: ${wtCommand}`);

      const result = await runCommand(wtCommand, { silent: true });

      if (!result.success) {
        // 尝试打开新窗口而不是新标签页（去掉 -w 0）
        const newWindowCmd = wtCommand.replace('-w 0 new-tab', 'new-tab');
        logger.debug(`Retrying with new window: ${newWindowCmd}`);
        const retryResult = await runCommand(newWindowCmd, { silent: true });

        if (!retryResult.success) {
          throw new Error(retryResult.stderr || 'Failed to launch Windows Terminal');
        }
      }

      return {
        success: true,
        terminal_type: 'windows-terminal',
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Failed to launch Windows Terminal:', errorMessage);

      return {
        success: false,
        terminal_type: 'windows-terminal',
        error: errorMessage,
      };
    }
  }
}

/**
 * 在 Windows Terminal 中打开新标签页
 */
export async function openNewTab(
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  const adapter = new WindowsTerminalAdapter();
  const result = await adapter.launch({ title, cwd, command });
  return result.success;
}

/**
 * 在 Windows Terminal 中打开新窗口
 */
export async function openNewWindow(
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  try {
    const escapedCommand = command.replace(/"/g, '\\"');
    const escapedCwd = cwd.replace(/\\/g, '/');

    const wtCommand = `wt.exe -w -1 --title "${title}" -d "${escapedCwd}" cmd /k "${escapedCommand}"`;
    const result = await runCommand(wtCommand, { silent: true });

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 在 Windows Terminal 中拆分窗格
 */
export async function splitPane(
  direction: 'horizontal' | 'vertical',
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  try {
    const escapedCommand = command.replace(/"/g, '\\"');
    const escapedCwd = cwd.replace(/\\/g, '/');
    const splitFlag = direction === 'horizontal' ? '-H' : '-V';

    const wtCommand = `wt.exe -w 0 split-pane ${splitFlag} --title "${title}" -d "${escapedCwd}" cmd /k "${escapedCommand}"`;
    const result = await runCommand(wtCommand, { silent: true });

    return result.success;
  } catch {
    return false;
  }
}

