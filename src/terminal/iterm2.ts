/**
 * iTerm2 适配器 (macOS)
 */

import { runCommand, getOsascriptPath } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type {
  TerminalAdapter,
  TerminalCapabilities,
  TerminalLaunchOptions,
  TerminalLaunchResult,
} from '../types/terminal.js';

// 缓存 osascript 路径
let cachedOsascriptPath: string | undefined | null = null;

async function getOsascriptCmd(): Promise<string | undefined> {
  if (cachedOsascriptPath === null) {
    cachedOsascriptPath = await getOsascriptPath();
  }
  return cachedOsascriptPath;
}

export class ITerm2Adapter implements TerminalAdapter {
  type = 'iterm2' as const;

  async detect(): Promise<boolean> {
    // 检查是否在 macOS 上
    if (process.platform !== 'darwin') {
      return false;
    }

    // 检查 TERM_PROGRAM 环境变量
    if (process.env.TERM_PROGRAM === 'iTerm.app') {
      return true;
    }

    // 检查 iTerm2 是否安装
    const osascriptCmd = await getOsascriptCmd();
    if (!osascriptCmd) return false;

    const result = await runCommand(
      `"${osascriptCmd}" -e 'application "iTerm" exists'`,
      { silent: true }
    );
    return result.stdout.trim() === 'true';
  }

  getCapabilities(): TerminalCapabilities {
    return {
      type: 'iterm2',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    };
  }

  async launch(options: TerminalLaunchOptions): Promise<TerminalLaunchResult> {
    const { title, cwd, command } = options;

    try {
      const osascriptCmd = await getOsascriptCmd();
      if (!osascriptCmd) {
        throw new Error('osascript not found');
      }

      // 使用 AppleScript 控制 iTerm2
      const escapedCommand = command.replace(/"/g, '\\"').replace(/'/g, "'\\''");
      const escapedCwd = cwd.replace(/"/g, '\\"');
      const escapedTitle = title.replace(/"/g, '\\"');

      const appleScript = `
        tell application "iTerm"
          activate
          tell current window
            create tab with default profile
            tell current session
              set name to "${escapedTitle}"
              write text "cd '${escapedCwd}' && ${escapedCommand}"
            end tell
          end tell
        end tell
      `;

      const result = await runCommand(
        `"${osascriptCmd}" -e '${appleScript.replace(/'/g, "'\\''")}'`,
        { silent: true }
      );

      if (!result.success) {
        throw new Error(result.stderr || 'Failed to launch iTerm2');
      }

      return {
        success: true,
        terminal_type: 'iterm2',
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Failed to launch iTerm2:', errorMessage);

      return {
        success: false,
        terminal_type: 'iterm2',
        error: errorMessage,
      };
    }
  }
}

/**
 * 在 iTerm2 中打开新标签页
 */
export async function openNewTab(
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  const adapter = new ITerm2Adapter();
  const result = await adapter.launch({ title, cwd, command });
  return result.success;
}

/**
 * 在 iTerm2 中打开新窗口
 */
export async function openNewWindow(
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  try {
    const osascriptCmd = await getOsascriptCmd();
    if (!osascriptCmd) return false;

    const escapedCommand = command.replace(/"/g, '\\"').replace(/'/g, "'\\''");
    const escapedCwd = cwd.replace(/"/g, '\\"');
    const escapedTitle = title.replace(/"/g, '\\"');

    const appleScript = `
      tell application "iTerm"
        activate
        create window with default profile
        tell current window
          tell current session
            set name to "${escapedTitle}"
            write text "cd '${escapedCwd}' && ${escapedCommand}"
          end tell
        end tell
      end tell
    `;

    const result = await runCommand(
      `"${osascriptCmd}" -e '${appleScript.replace(/'/g, "'\\''")}'`,
      { silent: true }
    );

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 在 iTerm2 中拆分窗格
 */
export async function splitPane(
  direction: 'horizontal' | 'vertical',
  title: string,
  cwd: string,
  command: string
): Promise<boolean> {
  try {
    const osascriptCmd = await getOsascriptCmd();
    if (!osascriptCmd) return false;

    const escapedCommand = command.replace(/"/g, '\\"').replace(/'/g, "'\\''");
    const escapedCwd = cwd.replace(/"/g, '\\"');
    const escapedTitle = title.replace(/"/g, '\\"');
    const splitDirection = direction === 'horizontal' ? 'horizontally' : 'vertically';

    const appleScript = `
      tell application "iTerm"
        activate
        tell current window
          tell current session
            split ${splitDirection} with default profile
          end tell
          tell current session
            set name to "${escapedTitle}"
            write text "cd '${escapedCwd}' && ${escapedCommand}"
          end tell
        end tell
      end tell
    `;

    const result = await runCommand(
      `"${osascriptCmd}" -e '${appleScript.replace(/'/g, "'\\''")}'`,
      { silent: true }
    );

    return result.success;
  } catch {
    return false;
  }
}

