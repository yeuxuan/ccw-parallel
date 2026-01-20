/**
 * 增强日志系统
 *
 * 功能：
 * - 控制台彩色输出
 * - 文件日志（JSON 格式）
 * - 日志上下文（session/task）
 * - 性能计时
 * - 日志级别控制
 */

import chalk from 'chalk';
import * as fs from 'fs';
import * as path from 'path';

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

interface LogContext {
  sessionId?: string;
  taskId?: string;
  component?: string;
  [key: string]: unknown;
}

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: LogContext;
  args?: unknown[];
  duration?: number;
  stack?: string;
}

interface LoggerConfig {
  level: LogLevel;
  enableFileLog: boolean;
  logDir: string;
  maxFileSize: number;  // bytes
  maxFiles: number;
  enableConsole: boolean;
  jsonOutput: boolean;  // 控制台也输出 JSON
}

const DEFAULT_CONFIG: LoggerConfig = {
  level: 'info',
  enableFileLog: true,
  logDir: '.parallel/logs',
  maxFileSize: 10 * 1024 * 1024,  // 10MB
  maxFiles: 5,
  enableConsole: true,
  jsonOutput: false,
};

const levelPriority: Record<LogLevel, number> = {
  trace: 0,
  debug: 1,
  info: 2,
  warn: 3,
  error: 4,
};

const levelColors: Record<LogLevel, typeof chalk.gray> = {
  trace: chalk.gray,
  debug: chalk.gray,
  info: chalk.blue,
  warn: chalk.yellow,
  error: chalk.red,
};

class Logger {
  private config: LoggerConfig;
  private context: LogContext = {};
  private timers: Map<string, number> = new Map();
  private logFile: string | null = null;
  private currentFileSize: number = 0;

  constructor(config: Partial<LoggerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.initFileLog();
  }

  private initFileLog(): void {
    if (!this.config.enableFileLog) return;

    try {
      // 确保日志目录存在
      if (!fs.existsSync(this.config.logDir)) {
        fs.mkdirSync(this.config.logDir, { recursive: true });
      }

      // 创建新的日志文件
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      this.logFile = path.join(this.config.logDir, `ccw-parallel-${timestamp}.log`);
      this.currentFileSize = 0;

      // 清理旧日志文件
      this.cleanupOldLogs();
    } catch (err) {
      console.error('Failed to initialize file logging:', err);
      this.config.enableFileLog = false;
    }
  }

  private cleanupOldLogs(): void {
    try {
      const files = fs.readdirSync(this.config.logDir)
        .filter(f => f.startsWith('ccw-parallel-') && f.endsWith('.log'))
        .map(f => ({
          name: f,
          path: path.join(this.config.logDir, f),
          mtime: fs.statSync(path.join(this.config.logDir, f)).mtime.getTime(),
        }))
        .sort((a, b) => b.mtime - a.mtime);

      // 删除超出数量限制的旧文件
      for (let i = this.config.maxFiles; i < files.length; i++) {
        fs.unlinkSync(files[i].path);
      }
    } catch {
      // 忽略清理错误
    }
  }

  private rotateLogFile(): void {
    if (this.currentFileSize < this.config.maxFileSize) return;

    // 关闭当前文件，创建新文件
    this.initFileLog();
  }

  private writeToFile(entry: LogEntry): void {
    if (!this.config.enableFileLog || !this.logFile) return;

    try {
      const line = JSON.stringify(entry) + '\n';
      fs.appendFileSync(this.logFile, line, 'utf-8');
      this.currentFileSize += Buffer.byteLength(line, 'utf-8');
      this.rotateLogFile();
    } catch {
      // 忽略写入错误
    }
  }

  private formatTimestamp(): string {
    return new Date().toISOString();
  }

  private formatConsoleTimestamp(): string {
    return new Date().toISOString().slice(11, 23);
  }

  private shouldLog(level: LogLevel): boolean {
    return levelPriority[level] >= levelPriority[this.config.level];
  }

  private formatArgs(args: unknown[]): string {
    return args.map(arg => {
      if (typeof arg === 'object') {
        try {
          return JSON.stringify(arg, null, 2);
        } catch {
          return String(arg);
        }
      }
      return String(arg);
    }).join(' ');
  }

  private log(level: LogLevel, message: string, args: unknown[] = []): void {
    if (!this.shouldLog(level)) return;

    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level,
      message,
      context: Object.keys(this.context).length > 0 ? { ...this.context } : undefined,
      args: args.length > 0 ? args : undefined,
    };

    // 写入文件
    this.writeToFile(entry);

    // 控制台输出
    if (this.config.enableConsole) {
      if (this.config.jsonOutput) {
        console.log(JSON.stringify(entry));
      } else {
        const colorFn = levelColors[level];
        const levelTag = colorFn(`[${this.formatConsoleTimestamp()}] [${level.toUpperCase()}]`);
        const contextStr = this.context.component ? chalk.cyan(`[${this.context.component}]`) : '';
        const argsStr = args.length > 0 ? ' ' + this.formatArgs(args) : '';
        console.log(`${levelTag}${contextStr} ${message}${argsStr}`);
      }
    }
  }

  // === 公共 API ===

  setLevel(level: LogLevel): void {
    this.config.level = level;
  }

  getLevel(): LogLevel {
    return this.config.level;
  }

  setContext(context: LogContext): void {
    this.context = { ...this.context, ...context };
  }

  clearContext(): void {
    this.context = {};
  }

  withContext(context: LogContext): Logger {
    const child = new Logger(this.config);
    child.context = { ...this.context, ...context };
    child.logFile = this.logFile;
    child.currentFileSize = this.currentFileSize;
    return child;
  }

  // 日志级别方法
  trace(message: string, ...args: unknown[]): void {
    this.log('trace', message, args);
  }

  debug(message: string, ...args: unknown[]): void {
    this.log('debug', message, args);
  }

  info(message: string, ...args: unknown[]): void {
    this.log('info', message, args);
  }

  warn(message: string, ...args: unknown[]): void {
    this.log('warn', message, args);
  }

  error(message: string, ...args: unknown[]): void {
    // 错误级别额外记录堆栈
    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level: 'error',
      message,
      context: Object.keys(this.context).length > 0 ? { ...this.context } : undefined,
      args: args.length > 0 ? args : undefined,
      stack: new Error().stack,
    };

    this.writeToFile(entry);

    if (this.config.enableConsole) {
      if (this.config.jsonOutput) {
        console.error(JSON.stringify(entry));
      } else {
        const levelTag = chalk.red(`[${this.formatConsoleTimestamp()}] [ERROR]`);
        const contextStr = this.context.component ? chalk.cyan(`[${this.context.component}]`) : '';
        const argsStr = args.length > 0 ? ' ' + this.formatArgs(args) : '';
        console.error(`${levelTag}${contextStr} ${message}${argsStr}`);
      }
    }
  }

  success(message: string, ...args: unknown[]): void {
    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level: 'info',
      message: `[SUCCESS] ${message}`,
      context: Object.keys(this.context).length > 0 ? { ...this.context } : undefined,
      args: args.length > 0 ? args : undefined,
    };

    this.writeToFile(entry);

    if (this.config.enableConsole) {
      const levelTag = chalk.green(`[${this.formatConsoleTimestamp()}] [SUCCESS]`);
      const argsStr = args.length > 0 ? ' ' + this.formatArgs(args) : '';
      console.log(`${levelTag} ${message}${argsStr}`);
    }
  }

  // 性能计时
  time(label: string): void {
    this.timers.set(label, Date.now());
    this.trace(`Timer started: ${label}`);
  }

  timeEnd(label: string): number {
    const start = this.timers.get(label);
    if (!start) {
      this.warn(`Timer not found: ${label}`);
      return 0;
    }

    const duration = Date.now() - start;
    this.timers.delete(label);

    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level: 'debug',
      message: `Timer ${label}: ${duration}ms`,
      context: Object.keys(this.context).length > 0 ? { ...this.context } : undefined,
      duration,
    };

    this.writeToFile(entry);

    if (this.config.enableConsole && this.shouldLog('debug')) {
      console.log(chalk.magenta(`[${this.formatConsoleTimestamp()}] [TIMER]`), `${label}: ${duration}ms`);
    }

    return duration;
  }

  // 任务状态日志
  task(taskId: string, status: string, message?: string): void {
    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level: 'info',
      message: `Task ${taskId} ${status}${message ? ': ' + message : ''}`,
      context: { ...this.context, taskId, taskStatus: status },
    };

    this.writeToFile(entry);

    if (this.config.enableConsole) {
      const statusColors: Record<string, typeof chalk.green> = {
        pending: chalk.gray,
        running: chalk.blue,
        completed: chalk.green,
        failed: chalk.red,
      };
      const colorFn = statusColors[status] || chalk.white;
      const statusText = colorFn(`[${status.toUpperCase()}]`);
      const msg = message ? `: ${message}` : '';
      console.log(`  ${chalk.cyan(taskId)} ${statusText}${msg}`);
    }
  }

  // 格式化输出
  separator(): void {
    if (this.config.enableConsole) {
      console.log(chalk.gray('─'.repeat(60)));
    }
  }

  header(title: string): void {
    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level: 'info',
      message: `=== ${title} ===`,
      context: Object.keys(this.context).length > 0 ? { ...this.context } : undefined,
    };

    this.writeToFile(entry);

    if (this.config.enableConsole) {
      console.log();
      console.log(chalk.bold.cyan(`◆ ${title}`));
      this.separator();
    }
  }

  // 对象/数据打印
  data(label: string, data: unknown): void {
    const entry: LogEntry = {
      timestamp: this.formatTimestamp(),
      level: 'debug',
      message: label,
      context: Object.keys(this.context).length > 0 ? { ...this.context } : undefined,
      args: [data],
    };

    this.writeToFile(entry);

    if (this.config.enableConsole && this.shouldLog('debug')) {
      console.log(chalk.cyan(`[${this.formatConsoleTimestamp()}] [DATA]`), label + ':');
      console.log(typeof data === 'object' ? JSON.stringify(data, null, 2) : data);
    }
  }

  // 获取日志文件路径
  getLogFile(): string | null {
    return this.logFile;
  }

  // 获取日志目录
  getLogDir(): string {
    return this.config.logDir;
  }

  // 配置更新
  configure(config: Partial<LoggerConfig>): void {
    this.config = { ...this.config, ...config };
    if (config.logDir || config.enableFileLog) {
      this.initFileLog();
    }
  }

  // 禁用文件日志（用于测试）
  disableFileLog(): void {
    this.config.enableFileLog = false;
  }

  // 启用文件日志
  enableFileLog(): void {
    this.config.enableFileLog = true;
    this.initFileLog();
  }
}

// 创建全局 logger 实例
export const logger = new Logger();

// 兼容旧 API
export function setLogLevel(level: LogLevel): void {
  logger.setLevel(level);
}

// 导出 Logger 类供需要自定义的场景使用
export { Logger };
export type { LoggerConfig, LogContext, LogEntry };
