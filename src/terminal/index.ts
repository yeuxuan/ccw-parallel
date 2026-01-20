/**
 * 终端模块导出
 */

// 核心功能
export * from './detector.js';
export * from './launcher.js';

// 终端适配器类
export { WindowsTerminalAdapter } from './windows-terminal.js';
export { ITerm2Adapter } from './iterm2.js';
export { TmuxAdapter } from './tmux.js';
export { WezTermAdapter } from './wezterm.js';
