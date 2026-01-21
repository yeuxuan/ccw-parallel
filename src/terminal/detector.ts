/**
 * 终端类型检测
 */

import { commandExists, getWtExePath, getPowerShellPath } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type { TerminalType, TerminalCapabilities } from '../types/terminal.js';

/**
 * 检测当前终端类型
 * 优先返回支持 tab 功能的终端类型
 */
export async function detectTerminalType(): Promise<TerminalType> {
  const platform = process.platform;

  // 检测环境变量
  const termProgram = process.env.TERM_PROGRAM;
  const wtSession = process.env.WT_SESSION;
  const tmux = process.env.TMUX;
  const weztermPane = process.env.WEZTERM_PANE;

  // Windows Terminal（优先，因为支持 tab）
  if (wtSession) {
    return 'windows-terminal';
  }
  if (platform === 'win32') {
    const wtPath = await getWtExePath();
    if (wtPath) {
      return 'windows-terminal';
    }
  }

  // WezTerm（支持 tab）
  if (weztermPane || await commandExists('wezterm')) {
    return 'wezterm';
  }

  // iTerm2 (macOS，支持 tab)
  if (termProgram === 'iTerm.app' || (platform === 'darwin' && await commandExists('osascript'))) {
    const hasIterm = await commandExists('osascript');
    if (hasIterm) {
      return 'iterm2';
    }
  }

  // Tmux（支持 window/tab）
  if (tmux || await commandExists('tmux')) {
    return 'tmux';
  }

  // GNOME Terminal (Linux，支持 tab)
  if (platform === 'linux' && await commandExists('gnome-terminal')) {
    return 'gnome-terminal';
  }

  // Konsole (KDE，支持 tab)
  if (platform === 'linux' && await commandExists('konsole')) {
    return 'konsole';
  }

  // Windows: 降级到不支持 tab 的终端
  // 注意：Windows Terminal 已在前面检测过了
  if (platform === 'win32') {
    const psPath = await getPowerShellPath();
    if (psPath) {
      return 'powershell';
    }
    return 'cmd';
  }

  return 'unknown';
}

/**
 * 获取指定终端的能力
 */
export function getTerminalCapabilities(type: TerminalType): TerminalCapabilities {
  const capabilities: Record<TerminalType, TerminalCapabilities> = {
    'windows-terminal': {
      type: 'windows-terminal',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    },
    'iterm2': {
      type: 'iterm2',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    },
    'tmux': {
      type: 'tmux',
      supportsTabs: true,  // 通过 windows
      supportsSplit: true,  // 通过 panes
      supportsNamedWindows: true,
      available: true,
    },
    'wezterm': {
      type: 'wezterm',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    },
    'gnome-terminal': {
      type: 'gnome-terminal',
      supportsTabs: true,
      supportsSplit: false,
      supportsNamedWindows: true,
      available: true,
    },
    'konsole': {
      type: 'konsole',
      supportsTabs: true,
      supportsSplit: true,
      supportsNamedWindows: true,
      available: true,
    },
    'cmd': {
      type: 'cmd',
      supportsTabs: false,
      supportsSplit: false,
      supportsNamedWindows: false,
      available: true,
    },
    'powershell': {
      type: 'powershell',
      supportsTabs: false,
      supportsSplit: false,
      supportsNamedWindows: false,
      available: true,
    },
    'unknown': {
      type: 'unknown',
      supportsTabs: false,
      supportsSplit: false,
      supportsNamedWindows: false,
      available: false,
    },
  };

  return capabilities[type] || capabilities['unknown'];
}

/**
 * 检测可用的终端类型列表
 */
export async function detectAvailableTerminals(): Promise<TerminalType[]> {
  const platform = process.platform;
  const available: TerminalType[] = [];

  if (platform === 'win32') {
    const wtPath = await getWtExePath();
    if (wtPath) {
      available.push('windows-terminal');
    }
    if (await commandExists('wezterm')) {
      available.push('wezterm');
    }
    const psPath = await getPowerShellPath();
    if (psPath) {
      available.push('powershell');
    }
    available.push('cmd');
  } else if (platform === 'darwin') {
    // macOS
    if (await commandExists('osascript')) {
      available.push('iterm2');
    }
    if (await commandExists('wezterm')) {
      available.push('wezterm');
    }
    if (await commandExists('tmux')) {
      available.push('tmux');
    }
  } else {
    // Linux
    if (await commandExists('gnome-terminal')) {
      available.push('gnome-terminal');
    }
    if (await commandExists('konsole')) {
      available.push('konsole');
    }
    if (await commandExists('wezterm')) {
      available.push('wezterm');
    }
    if (await commandExists('tmux')) {
      available.push('tmux');
    }
  }

  return available;
}

/**
 * 选择最佳可用终端
 */
export async function selectBestTerminal(
  preferred?: TerminalType | 'auto'
): Promise<TerminalType> {
  // 如果指定了首选终端且不是 auto
  if (preferred && preferred !== 'auto') {
    const caps = getTerminalCapabilities(preferred);
    if (caps.available) {
      return preferred;
    }
    logger.warn(`Preferred terminal ${preferred} not available, auto-detecting...`);
  }

  // 自动检测
  const detected = await detectTerminalType();
  if (detected !== 'unknown') {
    logger.debug(`Auto-detected terminal: ${detected}`);
    return detected;
  }

  // 如果检测失败，尝试查找可用的终端
  const available = await detectAvailableTerminals();
  if (available.length > 0) {
    logger.debug(`Using first available terminal: ${available[0]}`);
    return available[0];
  }

  return 'unknown';
}

