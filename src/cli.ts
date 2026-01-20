/**
 * CLI 命令注册
 */

import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';

import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { parallelPlan } from './mcp/parallel-plan.js';
import { parallelLaunch } from './mcp/parallel-launch.js';
import { parallelStatus } from './mcp/parallel-status.js';
import { parallelDone } from './mcp/parallel-done.js';
import { parallelMerge } from './mcp/parallel-merge.js';
import { parallelCleanup } from './mcp/parallel-cleanup.js';
import { loadPlanFromFile, savePlanToFile } from './core/task-planner.js';
import { setLogLevel, logger, type LogEntry } from './utils/logger.js';

// 默认计划文件名
const DEFAULT_PLAN_FILE = '.parallel/plan.json';

const program = new Command();

program
  .name('ccw-parallel')
  .description('Claude Code 内置的多 Agent 并行执行系统')
  .version('1.0.0')
  .option('-v, --verbose', '显示详细日志')
  .hook('preAction', (thisCommand) => {
    if (thisCommand.opts().verbose) {
      setLogLevel('debug');
    }
  });

// mcp 子命令 - 启动 MCP Server
program
  .command('mcp')
  .description('启动 MCP Server（供 Claude Code 调用）')
  .action(async () => {
    // 动态导入 mcp-server 模块
    await import('./mcp-server.js');
  });

// plan 子命令
program
  .command('plan <requirement>')
  .description('分析需求并生成并行执行计划')
  .option('-m, --max-tasks <number>', '最大任务数量', '5')
  .option('-o, --output <file>', '保存计划到文件')
  .option('-p, --project <path>', '项目根目录路径（默认当前目录）')
  .option('--prefer <agents...>', '偏好的 Agent 列表 (codex, claude)')
  .action(async (requirement: string, options) => {
    const spinner = ora('分析需求中...').start();

    try {
      const result = await parallelPlan({
        requirement,
        project_root: options.project || process.cwd(),
        max_tasks: parseInt(options.maxTasks, 10),
        prefer_agents: options.prefer,
      });

      spinner.succeed('计划生成成功');

      // 显示计划
      console.log();
      console.log(chalk.bold('执行计划:'));
      console.log(chalk.gray('─'.repeat(60)));

      for (const task of result.tasks) {
        const selfMark = task.meta.is_self ? chalk.yellow(' (self)') : '';
        const agent = task.meta.assigned_agent === 'codex'
          ? chalk.blue('Codex')
          : chalk.green('Claude');

        console.log(
          `  ${chalk.cyan(task.id)} ${task.title} → ${agent}${selfMark}`
        );
      }

      console.log(chalk.gray('─'.repeat(60)));
      console.log(`共 ${result.tasks.length} 个任务`);

      if (result.suggested_self_task) {
        console.log(
          chalk.yellow(`\n建议由当前会话执行: ${result.suggested_self_task}`)
        );
      }

      // 保存到文件（默认保存到 .parallel/plan.json）
      const outputFile = options.output || DEFAULT_PLAN_FILE;
      await savePlanToFile(result, outputFile);
      console.log(chalk.green(`\n计划已保存到: ${outputFile}`));

      console.log(chalk.gray('\n使用 "ccw-parallel launch" 启动执行'));
    } catch (error) {
      spinner.fail('计划生成失败');
      console.error(chalk.red((error as Error).message));
      process.exit(1);
    }
  });

// launch 子命令
program
  .command('launch')
  .description('启动并行执行（创建 worktrees 并打开终端窗口）')
  .option('-f, --file <file>', '从文件加载计划（默认: .parallel/plan.json）')
  .option('-m, --mode <mode>', '执行模式: coordinator（默认）或 participant', 'coordinator')
  .option('-s, --self <taskId>', '指定当前会话执行的任务（仅 participant 模式）')
  .option('--auto-done', '任务完成后自动调用 ccw-parallel done')
  .option('--max-turns <number>', 'Claude Code 最大执行轮次')
  .option('--skip-permissions', 'Claude Code 跳过权限提示')
  .option('--codex-cmd <command>', '自定义 Codex 命令路径')
  .option('--claude-cmd <command>', '自定义 Claude 命令路径')
  .action(async (options) => {
    const spinner = ora('启动并行执行...').start();

    try {
      let tasks;
      const planFile = options.file || DEFAULT_PLAN_FILE;

      // 验证 mode 参数
      const mode = options.mode as 'coordinator' | 'participant';
      if (!['coordinator', 'participant'].includes(mode)) {
        spinner.fail(`无效的执行模式: ${mode}，请使用 coordinator 或 participant`);
        process.exit(1);
      }

      // 检查计划文件是否存在
      try {
        await fs.access(planFile);
      } catch {
        spinner.fail(`计划文件不存在: ${planFile}\n请先运行 "ccw-parallel plan <requirement>" 生成计划`);
        process.exit(1);
      }

      const plan = await loadPlanFromFile(planFile);
      tasks = plan.tasks;

      // 构建 agent 配置
      const agentConfig = {
        codex: options.codexCmd ? { command: options.codexCmd } : undefined,
        claude: {
          command: options.claudeCmd,
          maxTurns: options.maxTurns ? parseInt(options.maxTurns, 10) : undefined,
          skipPermissions: options.skipPermissions,
        },
        autoDone: options.autoDone,
      };

      const result = await parallelLaunch({
        tasks,
        mode,
        self_task_id: options.self,
        agent_config: agentConfig,
      });

      spinner.succeed('并行执行已启动');

      console.log();
      console.log(`会话 ID: ${chalk.cyan(result.session_id)}`);
      console.log(`执行模式: ${chalk.cyan(result.mode)}`);
      console.log(`启动了 ${result.launched_windows} 个终端窗口`);

      if (result.mode === 'coordinator') {
        console.log();
        console.log(chalk.green('Coordinator 模式：主终端负责协调和合并'));
        console.log(chalk.gray('  查看状态: ccw-parallel status'));
        console.log(chalk.gray('  合并结果: ccw-parallel merge'));
      } else if (result.self_task) {
        console.log();
        console.log(chalk.yellow('您的任务:'));
        console.log(`  ID: ${result.self_task.id}`);
        console.log(`  标题: ${result.self_task.title}`);
        console.log(`  工作目录: ${result.self_worktree_path}`);
        console.log();
        console.log(chalk.gray('完成后运行: ccw-parallel done ' + result.self_task.id));
      }
    } catch (error) {
      spinner.fail('启动失败');
      console.error(chalk.red((error as Error).message));
      process.exit(1);
    }
  });

// status 子命令 (别名: ps)
program
  .command('status')
  .alias('ps')
  .description('查看所有并行任务的状态')
  .action(async () => {
    try {
      const result = await parallelStatus({});

      console.log();
      console.log(`进度: ${result.completed_count}/${result.total_count}`);

      if (result.ready_to_merge) {
        console.log(chalk.green('\n所有任务已完成，可以合并了！'));
        console.log(chalk.gray('运行: ccw-parallel merge'));
      }
    } catch (error) {
      console.error(chalk.red((error as Error).message));
      process.exit(1);
    }
  });

// done 子命令
program
  .command('done [taskId]')
  .description('标记任务完成（不指定 taskId 则自动从当前 worktree 检测）')
  .option('-e, --error <message>', '标记为失败并提供错误信息')
  .action(async (taskId: string | undefined, options) => {
    try {
      const result = await parallelDone({
        task_id: taskId,
        error: options.error,
      });

      if (result.new_status === 'completed') {
        console.log(chalk.green(`✓ 任务 ${result.task_id} 已标记为完成`));
      } else if (result.new_status === 'failed') {
        console.log(chalk.red(`✗ 任务 ${result.task_id} 已标记为失败`));
      }
    } catch (error) {
      console.error(chalk.red((error as Error).message));
      process.exit(1);
    }
  });

// merge 子命令 (别名: pm)
program
  .command('merge [taskId]')
  .alias('pm')
  .description('合并已完成的任务到主分支（可指定单个任务 ID，或不指定合并所有已完成的任务）')
  .option('--skip-cleanup', '跳过清理已合并的 worktree')
  .action(async (taskId: string | undefined, options) => {
    const spinner = ora('合并中...').start();

    try {
      const result = await parallelMerge({
        task_id: taskId,
        skip_cleanup: options.skipCleanup,
      });

      if (result.success) {
        spinner.succeed('合并成功');
        console.log(`合并了 ${result.merged_branches.length} 个分支`);
        console.log(`最终分支: ${result.final_branch}`);
      } else {
        spinner.fail('合并有冲突');

        if (result.conflicts) {
          console.log(chalk.yellow('\n冲突文件:'));
          for (const conflict of result.conflicts) {
            console.log(`  ${conflict.task_id}:`);
            for (const file of conflict.files) {
              console.log(`    - ${file}`);
            }
          }
        }

        console.log(chalk.gray('\n请手动解决冲突后重试'));
      }
    } catch (error) {
      spinner.fail('合并失败');
      console.error(chalk.red((error as Error).message));
      process.exit(1);
    }
  });

// cleanup 子命令 (别名: pc)
program
  .command('cleanup')
  .alias('pc')
  .description('清理所有 worktrees 和临时分支')
  .option('-f, --force', '强制清理（即使有未完成的任务）')
  .action(async (options) => {
    const spinner = ora('清理中...').start();

    try {
      const result = await parallelCleanup({
        force: options.force,
      });

      spinner.succeed('清理完成');

      console.log(`删除了 ${result.removed_worktrees.length} 个 worktrees`);
      console.log(`删除了 ${result.removed_branches.length} 个分支`);

      if (result.session_archived) {
        console.log(chalk.gray('会话已归档'));
      }
    } catch (error) {
      spinner.fail('清理失败');
      console.error(chalk.red((error as Error).message));
      process.exit(1);
    }
  });

// logs 子命令 - 查看日志
program
  .command('logs')
  .description('查看和分析日志文件')
  .option('-n, --lines <number>', '显示最后 N 行', '50')
  .option('-l, --level <level>', '过滤日志级别 (trace, debug, info, warn, error)')
  .option('-t, --task <taskId>', '过滤任务 ID')
  .option('-s, --session <sessionId>', '过滤会话 ID')
  .option('-f, --follow', '实时跟踪日志（类似 tail -f）')
  .option('--json', '以 JSON 格式输出')
  .option('--list', '列出所有日志文件')
  .option('--file <file>', '指定日志文件')
  .option('--clear', '清理所有日志文件')
  .action(async (options) => {
    const logDir = logger.getLogDir();

    // 列出日志文件
    if (options.list) {
      try {
        if (!fsSync.existsSync(logDir)) {
          console.log(chalk.yellow('没有日志文件'));
          return;
        }

        const files = fsSync.readdirSync(logDir)
          .filter(f => f.endsWith('.log'))
          .map(f => {
            const filePath = path.join(logDir, f);
            const stat = fsSync.statSync(filePath);
            return {
              name: f,
              size: stat.size,
              mtime: stat.mtime,
            };
          })
          .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

        console.log(chalk.bold('\n日志文件:'));
        console.log(chalk.gray('─'.repeat(60)));

        for (const file of files) {
          const sizeStr = file.size > 1024 * 1024
            ? `${(file.size / 1024 / 1024).toFixed(2)} MB`
            : `${(file.size / 1024).toFixed(2)} KB`;
          const timeStr = file.mtime.toLocaleString();
          console.log(`  ${chalk.cyan(file.name)}  ${chalk.gray(sizeStr)}  ${chalk.gray(timeStr)}`);
        }

        console.log(chalk.gray('─'.repeat(60)));
        console.log(`日志目录: ${logDir}`);
      } catch (error) {
        console.error(chalk.red('读取日志目录失败:'), (error as Error).message);
      }
      return;
    }

    // 清理日志文件
    if (options.clear) {
      try {
        if (!fsSync.existsSync(logDir)) {
          console.log(chalk.yellow('没有日志文件需要清理'));
          return;
        }

        const files = fsSync.readdirSync(logDir).filter(f => f.endsWith('.log'));
        for (const file of files) {
          fsSync.unlinkSync(path.join(logDir, file));
        }

        console.log(chalk.green(`已清理 ${files.length} 个日志文件`));
      } catch (error) {
        console.error(chalk.red('清理日志失败:'), (error as Error).message);
      }
      return;
    }

    // 获取日志文件
    let logFile = options.file;
    if (!logFile) {
      // 使用最新的日志文件
      if (!fsSync.existsSync(logDir)) {
        console.log(chalk.yellow('没有日志文件'));
        return;
      }

      const files = fsSync.readdirSync(logDir)
        .filter(f => f.endsWith('.log'))
        .map(f => ({
          name: f,
          path: path.join(logDir, f),
          mtime: fsSync.statSync(path.join(logDir, f)).mtime.getTime(),
        }))
        .sort((a, b) => b.mtime - a.mtime);

      if (files.length === 0) {
        console.log(chalk.yellow('没有日志文件'));
        return;
      }

      logFile = files[0].path;
    }

    if (!fsSync.existsSync(logFile)) {
      console.log(chalk.yellow(`日志文件不存在: ${logFile}`));
      return;
    }

    // 实时跟踪
    if (options.follow) {
      console.log(chalk.gray(`跟踪日志文件: ${logFile}`));
      console.log(chalk.gray('按 Ctrl+C 退出\n'));

      // 先读取现有内容
      const existingContent = fsSync.readFileSync(logFile, 'utf-8');
      const existingLines = existingContent.trim().split('\n').filter(Boolean);
      const lastN = parseInt(options.lines, 10);

      for (const line of existingLines.slice(-lastN)) {
        printLogLine(line, options);
      }

      // 监听文件变化
      let lastSize = fsSync.statSync(logFile).size;

      fsSync.watchFile(logFile, { interval: 100 }, () => {
        const currentSize = fsSync.statSync(logFile).size;
        if (currentSize > lastSize) {
          const fd = fsSync.openSync(logFile, 'r');
          const buffer = Buffer.alloc(currentSize - lastSize);
          fsSync.readSync(fd, buffer, 0, buffer.length, lastSize);
          fsSync.closeSync(fd);

          const newContent = buffer.toString('utf-8');
          const newLines = newContent.split('\n').filter(Boolean);

          for (const line of newLines) {
            printLogLine(line, options);
          }

          lastSize = currentSize;
        }
      });

      // 等待退出
      await new Promise(() => {});
      return;
    }

    // 读取日志文件
    const content = fsSync.readFileSync(logFile, 'utf-8');
    const lines = content.trim().split('\n').filter(Boolean);
    const lastN = parseInt(options.lines, 10);

    console.log(chalk.gray(`日志文件: ${logFile}\n`));

    let count = 0;
    for (const line of lines.slice(-lastN)) {
      if (printLogLine(line, options)) {
        count++;
      }
    }

    console.log(chalk.gray(`\n显示 ${count} 条日志`));
  });

/**
 * 打印单行日志
 */
function printLogLine(line: string, options: {
  level?: string;
  task?: string;
  session?: string;
  json?: boolean;
}): boolean {
  try {
    const entry: LogEntry = JSON.parse(line);

    // 过滤
    if (options.level && entry.level !== options.level) {
      return false;
    }
    if (options.task && entry.context?.taskId !== options.task) {
      return false;
    }
    if (options.session && entry.context?.sessionId !== options.session) {
      return false;
    }

    // 输出
    if (options.json) {
      console.log(line);
    } else {
      const levelColors: Record<string, typeof chalk.gray> = {
        trace: chalk.gray,
        debug: chalk.gray,
        info: chalk.blue,
        warn: chalk.yellow,
        error: chalk.red,
      };

      const colorFn = levelColors[entry.level] || chalk.white;
      const timestamp = entry.timestamp.slice(11, 23);
      const levelTag = colorFn(`[${timestamp}] [${entry.level.toUpperCase()}]`);

      let contextStr = '';
      if (entry.context) {
        const parts: string[] = [];
        if (entry.context.component) parts.push(entry.context.component);
        if (entry.context.taskId) parts.push(`task:${entry.context.taskId}`);
        if (entry.context.sessionId) parts.push(`session:${entry.context.sessionId.slice(0, 8)}`);
        if (parts.length > 0) {
          contextStr = chalk.cyan(` [${parts.join(' ')}]`);
        }
      }

      let argsStr = '';
      if (entry.args && entry.args.length > 0) {
        argsStr = ' ' + entry.args.map(a =>
          typeof a === 'object' ? JSON.stringify(a) : String(a)
        ).join(' ');
      }

      console.log(`${levelTag}${contextStr} ${entry.message}${argsStr}`);

      if (entry.duration !== undefined) {
        console.log(chalk.magenta(`  Duration: ${entry.duration}ms`));
      }
    }

    return true;
  } catch {
    // 非 JSON 格式的行
    console.log(line);
    return true;
  }
}

// 解析命令行参数
program.parse();
