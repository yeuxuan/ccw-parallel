/**
 * Shell 命令执行封装
 */

import { spawn, exec } from 'child_process';
import { promisify } from 'util';
import { logger } from './logger.js';

const execAsync = promisify(exec);

export interface ShellOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeout?: number;
  silent?: boolean;
}

export interface ShellResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  success: boolean;
}

/**
 * 执行 shell 命令并返回结果
 */
export async function runCommand(
  command: string,
  options: ShellOptions = {}
): Promise<ShellResult> {
  const { cwd, env, timeout = 60000, silent = false } = options;

  if (!silent) {
    logger.debug(`Executing: ${command}`);
  }

  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      env: { ...process.env, ...env },
      timeout,
      maxBuffer: 10 * 1024 * 1024, // 10MB
    });

    return {
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      exitCode: 0,
      success: true,
    };
  } catch (error: unknown) {
    const execError = error as { stdout?: string; stderr?: string; code?: number };
    return {
      stdout: execError.stdout?.trim() || '',
      stderr: execError.stderr?.trim() || (error as Error).message,
      exitCode: execError.code || 1,
      success: false,
    };
  }
}

/**
 * 执行命令并流式输出
 */
export function spawnCommand(
  command: string,
  args: string[],
  options: ShellOptions = {}
): Promise<ShellResult> {
  return new Promise((resolve) => {
    const { cwd, env, silent = false } = options;

    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      shell: true,
      stdio: silent ? 'pipe' : 'inherit',
    });

    let stdout = '';
    let stderr = '';

    if (child.stdout) {
      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });
    }

    if (child.stderr) {
      child.stderr.on('data', (data) => {
        stderr += data.toString();
      });
    }

    child.on('close', (code) => {
      resolve({
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        exitCode: code || 0,
        success: code === 0,
      });
    });

    child.on('error', (error) => {
      resolve({
        stdout: '',
        stderr: error.message,
        exitCode: 1,
        success: false,
      });
    });
  });
}

/**
 * 检查命令是否可用
 */
export async function commandExists(command: string): Promise<boolean> {
  const isWindows = process.platform === 'win32';
  const checkCmd = isWindows ? `where ${command}` : `which ${command}`;

  const result = await runCommand(checkCmd, { silent: true });
  return result.success;
}

/**
 * 获取当前 shell 类型
 */
export function getShellType(): 'powershell' | 'cmd' | 'bash' | 'zsh' | 'sh' {
  const shell = process.env.SHELL || process.env.ComSpec || '';

  if (shell.includes('powershell') || shell.includes('pwsh')) {
    return 'powershell';
  }
  if (shell.includes('cmd')) {
    return 'cmd';
  }
  if (shell.includes('zsh')) {
    return 'zsh';
  }
  if (shell.includes('bash')) {
    return 'bash';
  }
  return 'sh';
}

/**
 * 获取平台特定的路径分隔符命令
 */
export function getPlatformCommand(
  windowsCmd: string,
  unixCmd: string
): string {
  return process.platform === 'win32' ? windowsCmd : unixCmd;
}

/**
 * 获取 Windows Terminal (wt.exe) 的完整路径
 * Windows Terminal 通常不在 PATH 中，需要使用完整路径
 */
export async function getWindowsTerminalPath(): Promise<string | undefined> {
  if (process.platform !== 'win32') {
    return undefined;
  }

  // 优先使用环境变量中的路径
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const wtPath = `${localAppData}\\Microsoft\\WindowsApps\\wt.exe`;
    // 检查是否存在
    const checkResult = await runCommand(`if exist "${wtPath}" echo found`, { silent: true });
    if (checkResult.stdout.includes('found')) {
      return wtPath;
    }
  }

  // 尝试 where 命令（可能在某些系统上能找到）
  const whereResult = await runCommand('where wt.exe', { silent: true });
  if (whereResult.success && whereResult.stdout) {
    return whereResult.stdout.split('\n')[0].trim();
  }

  // 搜索 Program Files
  const searchResult = await runCommand(
    'where /r "C:\\Program Files\\WindowsApps" wt.exe',
    { silent: true, timeout: 10000 }
  );
  if (searchResult.success && searchResult.stdout) {
    return searchResult.stdout.split('\n')[0].trim();
  }

  return undefined;
}

// 缓存路径
const pathCache: Record<string, string | undefined> = {};

/**
 * 获取 wt.exe 路径（带缓存）
 */
export async function getWtExePath(): Promise<string | undefined> {
  if (!('wt' in pathCache)) {
    pathCache['wt'] = await getWindowsTerminalPath();
  }
  return pathCache['wt'];
}

/**
 * 获取 Git 的完整路径
 */
export async function getGitPath(): Promise<string> {
  if ('git' in pathCache) {
    return pathCache['git'] || 'git';
  }

  const isWindows = process.platform === 'win32';

  if (isWindows) {
    // 尝试 where 命令
    const whereResult = await runCommand('where git', { silent: true });
    if (whereResult.success && whereResult.stdout) {
      const gitPath = whereResult.stdout.split('\n')[0].trim();
      pathCache['git'] = gitPath;
      return gitPath;
    }

    // 常见安装路径
    const commonPaths = [
      'C:\\Program Files\\Git\\cmd\\git.exe',
      'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
      'C:\\Program Files\\Git\\bin\\git.exe',
      'D:\\Program Files\\Git\\cmd\\git.exe',
      'D:\\Git\\cmd\\git.exe',
    ];

    for (const p of commonPaths) {
      const checkResult = await runCommand(`if exist "${p}" echo found`, { silent: true });
      if (checkResult.stdout.includes('found')) {
        pathCache['git'] = p;
        return p;
      }
    }
  } else {
    // Unix: 使用 which
    const whichResult = await runCommand('which git', { silent: true });
    if (whichResult.success && whichResult.stdout) {
      const gitPath = whichResult.stdout.trim();
      pathCache['git'] = gitPath;
      return gitPath;
    }
  }

  // 回退到默认
  pathCache['git'] = 'git';
  return 'git';
}

/**
 * 获取 PowerShell 的完整路径
 */
export async function getPowerShellPath(): Promise<string | undefined> {
  if ('powershell' in pathCache) {
    return pathCache['powershell'];
  }

  const isWindows = process.platform === 'win32';
  if (!isWindows) {
    pathCache['powershell'] = undefined;
    return undefined;
  }

  // 优先查找 pwsh (PowerShell Core)
  const pwshResult = await runCommand('where pwsh', { silent: true });
  if (pwshResult.success && pwshResult.stdout) {
    const pwshPath = pwshResult.stdout.split('\n')[0].trim();
    pathCache['powershell'] = pwshPath;
    return pwshPath;
  }

  // 查找 Windows PowerShell
  const psResult = await runCommand('where powershell', { silent: true });
  if (psResult.success && psResult.stdout) {
    const psPath = psResult.stdout.split('\n')[0].trim();
    pathCache['powershell'] = psPath;
    return psPath;
  }

  // 常见路径
  const commonPaths = [
    `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    `${process.env.ProgramFiles}\\PowerShell\\7\\pwsh.exe`,
  ];

  for (const p of commonPaths) {
    const checkResult = await runCommand(`if exist "${p}" echo found`, { silent: true });
    if (checkResult.stdout.includes('found')) {
      pathCache['powershell'] = p;
      return p;
    }
  }

  pathCache['powershell'] = undefined;
  return undefined;
}

/**
 * 获取 tmux 的完整路径
 */
export async function getTmuxPath(): Promise<string | undefined> {
  if ('tmux' in pathCache) {
    return pathCache['tmux'];
  }

  const result = await runCommand('which tmux', { silent: true });
  if (result.success && result.stdout) {
    const tmuxPath = result.stdout.trim();
    pathCache['tmux'] = tmuxPath;
    return tmuxPath;
  }

  pathCache['tmux'] = undefined;
  return undefined;
}

/**
 * 获取 WezTerm 的完整路径
 */
export async function getWezTermPath(): Promise<string | undefined> {
  if ('wezterm' in pathCache) {
    return pathCache['wezterm'];
  }

  const isWindows = process.platform === 'win32';
  const checkCmd = isWindows ? 'where wezterm' : 'which wezterm';

  const result = await runCommand(checkCmd, { silent: true });
  if (result.success && result.stdout) {
    const weztermPath = result.stdout.split('\n')[0].trim();
    pathCache['wezterm'] = weztermPath;
    return weztermPath;
  }

  pathCache['wezterm'] = undefined;
  return undefined;
}

/**
 * 获取 osascript 的完整路径 (macOS)
 */
export async function getOsascriptPath(): Promise<string | undefined> {
  if ('osascript' in pathCache) {
    return pathCache['osascript'];
  }

  if (process.platform !== 'darwin') {
    pathCache['osascript'] = undefined;
    return undefined;
  }

  // osascript 是 macOS 系统命令，通常在 /usr/bin
  const commonPath = '/usr/bin/osascript';
  const checkResult = await runCommand(`test -x "${commonPath}" && echo found`, { silent: true });
  if (checkResult.stdout.includes('found')) {
    pathCache['osascript'] = commonPath;
    return commonPath;
  }

  // 回退到 which
  const result = await runCommand('which osascript', { silent: true });
  if (result.success && result.stdout) {
    const osascriptPath = result.stdout.trim();
    pathCache['osascript'] = osascriptPath;
    return osascriptPath;
  }

  pathCache['osascript'] = undefined;
  return undefined;
}

/**
 * 检测 Git Bash 路径（Windows 专用）
 * 返回 bash.exe 的路径，如果找不到则返回 undefined
 */
export async function detectGitBashPath(): Promise<string | undefined> {
  if (process.platform !== 'win32') {
    return undefined;
  }

  // 先检查环境变量
  if (process.env.CLAUDE_CODE_GIT_BASH_PATH) {
    return process.env.CLAUDE_CODE_GIT_BASH_PATH;
  }

  // 常见的 Git Bash 安装路径
  const commonPaths = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    'D:\\Program Files\\Git\\bin\\bash.exe',
    'D:\\Git\\bin\\bash.exe',
  ];

  // 尝试使用 where 命令查找
  const whereResult = await runCommand('where bash', { silent: true });
  if (whereResult.success) {
    const paths = whereResult.stdout.split('\n').map(p => p.trim()).filter(Boolean);
    // 优先选择 Git 目录下的 bash
    const gitBash = paths.find(p => p.toLowerCase().includes('git'));
    if (gitBash) {
      return gitBash;
    }
    // 否则返回第一个非 WSL 的 bash
    const nonWslBash = paths.find(p => !p.toLowerCase().includes('system32'));
    if (nonWslBash) {
      return nonWslBash;
    }
  }

  // 尝试常见路径
  for (const path of commonPaths) {
    try {
      const checkResult = await runCommand(`if exist "${path}" echo found`, { silent: true });
      if (checkResult.stdout.includes('found')) {
        return path;
      }
    } catch {
      // 忽略错误，继续尝试下一个路径
    }
  }

  return undefined;
}
