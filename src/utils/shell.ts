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
