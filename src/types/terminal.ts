/**
 * 终端相关类型定义
 */

export type TerminalType =
  | 'windows-terminal'
  | 'iterm2'
  | 'tmux'
  | 'wezterm'
  | 'gnome-terminal'
  | 'konsole'
  | 'cmd'
  | 'powershell'
  | 'unknown';

export type TerminalLayout = 'tabs' | 'split' | 'windows';

export interface TerminalCapabilities {
  type: TerminalType;
  supportsTabs: boolean;
  supportsSplit: boolean;
  supportsNamedWindows: boolean;
  available: boolean;
}

export interface TerminalLaunchOptions {
  title: string;
  cwd: string;
  command: string;
  env?: Record<string, string>;
  layout?: TerminalLayout;
  focus?: boolean;
  shell?: 'bash' | 'cmd' | 'powershell';  // Windows: 指定使用的 shell，默认 bash
}

export interface TerminalLaunchResult {
  success: boolean;
  terminal_type: TerminalType;
  window_id?: string;
  error?: string;
}

export interface TerminalAdapter {
  type: TerminalType;
  detect(): Promise<boolean>;
  launch(options: TerminalLaunchOptions): Promise<TerminalLaunchResult>;
  getCapabilities(): TerminalCapabilities;
}

export interface TerminalConfig {
  preferred: TerminalType | 'auto';
  layout: TerminalLayout;
  shell?: string;
  customCommands?: Record<TerminalType, string>;
}
