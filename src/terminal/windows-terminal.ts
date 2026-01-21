/**
 * Windows Terminal 适配器
 */

import { runCommand, getWtExePath, getPowerShellPath, detectGitBashPath } from '../utils/shell.js';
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

    // 检查 wt.exe 是否可用（使用完整路径检测）
    const wtPath = await getWtExePath();
    return !!wtPath;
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
      // 获取 wt.exe 完整路径
      const wtPath = await getWtExePath();
      if (!wtPath) {
        throw new Error('Windows Terminal (wt.exe) not found');
      }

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
        // 命令格式: "wt.exe" -w 0 new-tab --title "title" -d "cwd" cmd /k command
        // 注意：不在 command 外层加引号，避免与 command 内部的引号冲突
        wtCommand = `"${wtPath}" -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" cmd /k ${command}`;
      } else if (shellToUse === 'powershell' || shellToUse === 'pwsh') {
        // PowerShell - 使用完整路径
        const psPath = await getPowerShellPath();
        const psCmd = psPath ? `"${psPath}"` : shellToUse;
        const escapedCommand = command.replace(/"/g, '\\"');
        wtCommand = `"${wtPath}" -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" ${psCmd} -NoExit -Command "${escapedCommand}"`;
      } else if (shellToUse === 'bash') {
        // bash (Git Bash or WSL) - 使用完整路径
        const bashPath = await detectGitBashPath();
        const bashCmd = bashPath ? `"${bashPath}"` : 'bash';
        const unixCwd = cwd
          .replace(/\\/g, '/')
          .replace(/^([A-Za-z]):/, '/$1')
          .replace(/'/g, "'\\''");  // 转义单引号
        const bashCommand = `cd '${unixCwd}' && ${command}`;
        const escapedBashCommand = bashCommand.replace(/'/g, "'\\''");
        wtCommand = `"${wtPath}" -w 0 new-tab --title "${escapedTitle}" ${bashCmd} -c '${escapedBashCommand}'`;
      } else {
        // 其他 shell（假设使用类似 cmd 的 /k 语法）
        // 注意：不在 command 外层加引号，避免与 command 内部的引号冲突
        wtCommand = `"${wtPath}" -w 0 new-tab --title "${escapedTitle}" -d "${escapedCwd}" ${shellToUse} /k ${command}`;
      }

      logger.debug(`Launching Windows Terminal: ${wtCommand}`);

      const result = await runCommand(wtCommand, { silent: true });

      if (!result.success) {
        // -w 0 失败时，尝试使用 -w last（在最近激活的窗口打开 tab）
        const lastWindowCmd = wtCommand.replace('-w 0 new-tab', '-w last new-tab');
        logger.debug(`Retrying with last window: ${lastWindowCmd}`);
        const retryResult = await runCommand(lastWindowCmd, { silent: true });

        if (!retryResult.success) {
          // 仍然失败，尝试不指定窗口（让 Windows Terminal 自己决定）
          const autoWindowCmd = wtCommand.replace('-w 0 new-tab', 'new-tab');
          logger.debug(`Retrying with auto window: ${autoWindowCmd}`);
          const autoResult = await runCommand(autoWindowCmd, { silent: true });

          if (!autoResult.success) {
            throw new Error(autoResult.stderr || 'Failed to launch Windows Terminal');
          }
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
    const wtPath = await getWtExePath();
    if (!wtPath) {
      return false;
    }

    const escapedTitle = title.replace(/"/g, '\\"');
    const escapedCwd = cwd.replace(/"/g, '\\"');

    // 注意：不在 command 外层加引号，避免与 command 内部的引号冲突
    const wtCommand = `"${wtPath}" -w -1 --title "${escapedTitle}" -d "${escapedCwd}" cmd /k ${command}`;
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
    const wtPath = await getWtExePath();
    if (!wtPath) {
      return false;
    }

    const escapedTitle = title.replace(/"/g, '\\"');
    const escapedCwd = cwd.replace(/"/g, '\\"');
    const splitFlag = direction === 'horizontal' ? '-H' : '-V';

    // 注意：不在 command 外层加引号，避免与 command 内部的引号冲突
    const wtCommand = `"${wtPath}" -w 0 split-pane ${splitFlag} --title "${escapedTitle}" -d "${escapedCwd}" cmd /k ${command}`;
    const result = await runCommand(wtCommand, { silent: true });

    return result.success;
  } catch {
    return false;
  }
}

