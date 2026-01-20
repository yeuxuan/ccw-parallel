#!/usr/bin/env node

/**
 * 安装 ccw-parallel Codex custom prompts 到全局目录
 *
 * 用法:
 *   node scripts/install-codex-commands.js
 *
 * 说明:
 *   - 项目级命令已内置在 .codex/prompts/ 目录，无需安装
 *   - 此脚本仅用于全局安装，使命令在所有项目中可用
 *   - Codex 使用 ~/.codex/prompts/ 目录存放自定义 prompts
 *   - 调用方式: /prompts:parallel-done, /prompts:parallel-status
 *
 * 参考: https://developers.openai.com/codex/guides/slash-commands
 */

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMMANDS_SOURCE = path.join(__dirname, '..', '.codex', 'prompts');

async function copyCommands(targetDir) {
  await fs.mkdir(targetDir, { recursive: true });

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
  const homeDir = os.homedir();
  const targetDir = path.join(homeDir, '.codex', 'prompts');

  console.log('Installing ccw-parallel Codex commands globally...');
  console.log(`Target: ${targetDir}\n`);

  try {
    await copyCommands(targetDir);
    console.log('\n✓ Installation complete!');
    console.log('\nAvailable Codex custom prompts:');
    console.log('  /prompts:parallel-done <task_id>   - Mark a task as completed');
    console.log('  /prompts:parallel-status           - Check parallel tasks status');
    console.log('\nNote: Restart Codex to load the new prompts.');
  } catch (error) {
    console.error('Installation failed:', error.message);
    process.exit(1);
  }
}

main();
