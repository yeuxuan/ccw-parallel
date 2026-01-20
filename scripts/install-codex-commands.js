#!/usr/bin/env node

/**
 * 安装 ccw-parallel Codex custom prompts (slash commands)
 *
 * 用法:
 *   node scripts/install-codex-commands.js [--global] [--project <path>]
 *
 * Codex 使用 ~/.codex/prompts/ 目录存放自定义 prompts
 * 调用方式: /prompts:<prompt-name>
 *
 * 参考: https://github.com/openai/codex
 */

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMMANDS_SOURCE = path.join(__dirname, '..', 'commands', 'codex');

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
  const args = process.argv.slice(2);

  let targetDir;

  if (args.includes('--global')) {
    const homeDir = os.homedir();
    targetDir = path.join(homeDir, '.codex', 'prompts');
    console.log('Installing to global Codex config...');
  } else if (args.includes('--project')) {
    const projectIndex = args.indexOf('--project');
    const projectPath = args[projectIndex + 1];
    if (!projectPath) {
      console.error('Error: --project requires a path argument');
      process.exit(1);
    }
    targetDir = path.join(projectPath, '.codex', 'prompts');
    console.log(`Installing to project: ${projectPath}`);
  } else {
    targetDir = path.join(process.cwd(), '.codex', 'prompts');
    console.log('Installing to current directory...');
  }

  console.log(`Target: ${targetDir}\n`);

  try {
    await copyCommands(targetDir);
    console.log('\n✓ Installation complete!');
    console.log('\nAvailable Codex custom prompts:');
    console.log('  /prompts:done <task_id>   - Mark a task as completed');
    console.log('  /prompts:status           - Check parallel tasks status');
    console.log('\nNote: Restart Codex to load the new prompts.');
  } catch (error) {
    console.error('Installation failed:', error.message);
    process.exit(1);
  }
}

main();
