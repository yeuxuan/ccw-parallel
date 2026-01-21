/**
 * WezTerm 适配器 (跨平台)
 */

import { runCommand, getWezTermPath } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type {
  TerminalAdapter,
  TerminalCapabilities,
  TerminalLaunchOptions,
  TerminalLaunchResult,
} from '../types/terminal.js';

// 缓存 wezterm 路径
let cachedWezTermPath: string | undefined | null = null;

async function getWezTermCmd(): Promise<string | undefined> {
  if (cachedWezTermPath === null) {
    cachedWezTermPath = await getWezTermPath();
  }
  return cachedWezTermPath;
}

export class WezTermAdapter implements TerminalAdapter {
  type = 'wezterm' as const;

  async detect(): Promise<boolean> {
    // 检查 WEZTERM_PANE 环境变量
    if (process.env.WEZTERM_PANE) {
      return true;
    }

    // 检查 wezterm 是否可用
    const weztermPath = await getWezTermCmd();
    return !!weztermPath;
  }

  getCapabilities(): TerminalCapabilities {
    return {
      type: 'wezterm',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    };
  }

  async launch(options: TerminalLaunchOptions): Promise<TerminalLaunchResult> {
    const { title, cwd, command } = options;

    try {
      const weztermCmd = await getWezTermCmd();
      if (!weztermCmd) {
        throw new Error('WezTerm not found');
      }

      // WezTerm CLI 命令
      // wezterm cli spawn --new-window --cwd <dir> -- <command>
      const escapedCwd = cwd.replace(/"/g, '\\"');
      // 使用 bash -c 包裹命令，确保 $(...) 在新窗口中执行
      const wrappedCommand = `bash -c '${command.replace(/'/g, "'\\''")}'`;

      // 尝试在新标签页中启动
      let result = await runCommand(
        `"${weztermCmd}" cli spawn --cwd "${escapedCwd}" -- ${wrappedCommand}`,
        { silent: true }
      );

      if (!result.success) {
        // 如果不在 WezTerm 中，尝试启动新实例
        result = await runCommand(
          `"${weztermCmd}" start --cwd "${escapedCwd}" -- ${wrappedCommand}`,
          { silent: true }
        );
      }

      if (!result.success) {
        throw new Error(result.stderr || 'Failed to launch WezTerm');
      }

      // 设置标签页标题（通过发送转义序列）
      // WezTerm 支持 OSC 1 (icon name) 和 OSC 2 (window title)
      if (result.stdout) {
        const paneId = result.stdout.trim();
        await runCommand(
          `"${weztermCmd}" cli set-tab-title --pane-id ${paneId} "${title}"`,
          { silent: true }
        );
      }

      return {
        success: true,
        terminal_type: 'wezterm',
        window_id: result.stdout.trim(),
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Failed to launch WezTerm:', errorMessage);

      return {
        success: false,
        terminal_type: 'wezterm',
        error: errorMessage,
      };
    }
  }
}

/**
 * 在 WezTerm 中创建新标签页
 */
export async function spawnTab(
  cwd: string,
  command: string
): Promise<string | null> {
  try {
    const weztermCmd = await getWezTermCmd();
    if (!weztermCmd) return null;

    const result = await runCommand(
      `"${weztermCmd}" cli spawn --cwd "${cwd}" -- ${command}`,
      { silent: true }
    );

    return result.success ? result.stdout.trim() : null;
  } catch {
    return null;
  }
}

/**
 * 在 WezTerm 中创建新窗口
 */
export async function spawnWindow(
  cwd: string,
  command: string
): Promise<string | null> {
  try {
    const weztermCmd = await getWezTermCmd();
    if (!weztermCmd) return null;

    const result = await runCommand(
      `"${weztermCmd}" cli spawn --new-window --cwd "${cwd}" -- ${command}`,
      { silent: true }
    );

    return result.success ? result.stdout.trim() : null;
  } catch {
    return null;
  }
}

/**
 * 拆分当前窗格
 */
export async function splitPane(
  direction: 'horizontal' | 'vertical',
  cwd: string,
  command: string,
  paneId?: string
): Promise<string | null> {
  try {
    const weztermCmd = await getWezTermCmd();
    if (!weztermCmd) return null;

    const splitFlag = direction === 'horizontal' ? '--horizontal' : '--bottom';
    const paneFlag = paneId ? `--pane-id ${paneId}` : '';

    const result = await runCommand(
      `"${weztermCmd}" cli split-pane ${splitFlag} ${paneFlag} --cwd "${cwd}" -- ${command}`,
      { silent: true }
    );

    return result.success ? result.stdout.trim() : null;
  } catch {
    return null;
  }
}

/**
 * 设置标签页标题
 */
export async function setTabTitle(
  paneId: string,
  title: string
): Promise<boolean> {
  try {
    const weztermCmd = await getWezTermCmd();
    if (!weztermCmd) return false;

    const result = await runCommand(
      `"${weztermCmd}" cli set-tab-title --pane-id ${paneId} "${title}"`,
      { silent: true }
    );

    return result.success;
  } catch {
    return false;
  }
}

/**
 * 列出所有窗格
 */
export async function listPanes(): Promise<
  Array<{ pane_id: string; tab_id: string; window_id: string; title: string }>
> {
  try {
    const weztermCmd = await getWezTermCmd();
    if (!weztermCmd) return [];

    const result = await runCommand(
      `"${weztermCmd}" cli list --format json`,
      { silent: true }
    );

    if (!result.success) {
      return [];
    }

    return JSON.parse(result.stdout);
  } catch {
    return [];
  }
}

