#!/usr/bin/env node

/**
 * 安装 ccw-parallel slash commands
 *
 * 用法:
 *   node scripts/install-commands.js [--global] [--project <path>]
 *
 * 选项:
 *   --global         安装到用户全局配置 (~/.claude/commands/)
 *   --project <path> 安装到指定项目 (<path>/.claude/commands/)
 *   无参数           安装到当前目录 (./.claude/commands/)
 */

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMMANDS_SOURCE = path.join(__dirname, '..', 'commands', 'claude');

async function copyCommands(targetDir) {
  // 确保目标目录存在
  await fs.mkdir(targetDir, { recursive: true });

  // 读取源目录中的所有命令文件
  const files = await fs.readdir(COMMANDS_SOURCE);

  for (const file of files) {
    if (file.endsWith('.md')) {
      const src = path.join(COMMANDS_SOURCE, file);
      const dest = path.join(targetDir, file);

      await fs.copyFile(src, dest);
      console.log(`  ✓ Installed: ${file}`);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);

  let targetDir;

  if (args.includes('--global')) {
    // 全局安装
    const homeDir = os.homedir();
    targetDir = path.join(homeDir, '.claude', 'commands');
    console.log('Installing to global config...');
  } else if (args.includes('--project')) {
    // 指定项目
    const projectIndex = args.indexOf('--project');
    const projectPath = args[projectIndex + 1];
    if (!projectPath) {
      console.error('Error: --project requires a path argument');
      process.exit(1);
    }
    targetDir = path.join(projectPath, '.claude', 'commands');
    console.log(`Installing to project: ${projectPath}`);
  } else {
    // 当前目录
    targetDir = path.join(process.cwd(), '.claude', 'commands');
    console.log('Installing to current directory...');
  }

  console.log(`Target: ${targetDir}\n`);

  try {
    await copyCommands(targetDir);
    console.log('\n✓ Installation complete!');
    console.log('\nAvailable commands:');
    console.log('  /parallel <requirement>     - 一键智能拆解并启动');
    console.log('  /parallel-done [task_id]    - 标记任务完成');
    console.log('  /parallel-status            - 查看任务状态');
    console.log('  /parallel-merge [task_id]   - 合并已完成分支');
    console.log('  /parallel-cleanup           - 清理环境');
    console.log('  /parallel-launch            - (高级) 手动启动');
  } catch (error) {
    console.error('Installation failed:', error.message);
    process.exit(1);
  }
}

main();
