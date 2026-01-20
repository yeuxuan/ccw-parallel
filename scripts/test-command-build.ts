/**
 * 测试脚本：验证 Agent 命令构建逻辑
 *
 * 使用方法：
 *   npx tsx scripts/test-command-build.ts
 *   或
 *   npm run test:commands
 */

import { buildAgentCommand, type AgentCommandResult } from '../src/terminal/launcher.js';
import type { TaskDefinition } from '../src/types/task.js';
import type { AgentLaunchConfig } from '../src/types/mcp.js';

// 颜色输出
const colors = {
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  blue: (s: string) => `\x1b[34m${s}\x1b[0m`,
  gray: (s: string) => `\x1b[90m${s}\x1b[0m`,
};

console.log('='.repeat(60));
console.log('  ccw-parallel 命令构建测试');
console.log('='.repeat(60));
console.log();

// 创建测试任务
function createTestTask(
  id: string,
  agent: 'codex' | 'claude',
  worktreePath: string
): TaskDefinition {
  return {
    id,
    title: `Test Task ${id}`,
    description: 'Test description',
    status: 'pending',
    meta: {
      type: 'feature',
      assigned_agent: agent,
      is_self: false,
    },
    context: {
      requirements: ['Test requirement'],
      focus_paths: ['test.ts'],
      acceptance: ['Test acceptance'],
      depends_on: [],
    },
    parallel_config: {
      worktree_name: `WT-${id}`,
      worktree_path: worktreePath,
      branch_name: `parallel/feature/test-task-${id}`,
      merge_order: 0,
    },
    created_at: new Date().toISOString(),
  };
}

// 测试用例
interface TestCase {
  name: string;
  task: TaskDefinition;
  config?: AgentLaunchConfig;
  // 检查 Windows 命令
  windowsContains: string[];
  windowsNotContains: string[];
  // 检查 Unix 命令
  unixContains: string[];
  unixNotContains: string[];
}

const testCases: TestCase[] = [
  {
    name: 'Codex 基础命令 (Windows 路径)',
    task: createTestTask('CODEX-1', 'codex', 'C:\\Users\\test\\.parallel\\worktrees\\WT-CODEX-1'),
    config: undefined,
    windowsContains: [
      'codex',
      '--full-auto',
      'TASK_PROMPT.md',
    ],
    windowsNotContains: [
      '$(cat',  // 不应该使用 $(cat file) 方式
    ],
    unixContains: [
      'codex',
      '--full-auto',
      'cd',
      '/C/Users/test/.parallel/worktrees/WT-CODEX-1', // Unix 风格路径
      'TASK_PROMPT.md',
    ],
    unixNotContains: [
      'C:\\',   // 不应该有 Windows 路径
    ],
  },
  {
    name: 'Codex 不带 --full-auto',
    task: createTestTask('CODEX-2', 'codex', 'D:\\project\\.parallel\\worktrees\\WT-CODEX-2'),
    config: { codex: { autoApprove: false } },
    windowsContains: [
      'codex',
    ],
    windowsNotContains: [
      '--full-auto',
    ],
    unixContains: [
      'codex',
      'cd',
      '/D/project/.parallel/worktrees/WT-CODEX-2',
    ],
    unixNotContains: [
      '--full-auto',
    ],
  },
  {
    name: 'Codex 带 autoDone',
    task: createTestTask('CODEX-3', 'codex', '/home/user/.parallel/worktrees/WT-CODEX-3'),
    config: { autoDone: true },
    windowsContains: [
      'codex',
      '--full-auto',
      'ccw-parallel done CODEX-3',
    ],
    windowsNotContains: [],
    unixContains: [
      'codex',
      '--full-auto',
      'ccw-parallel done CODEX-3',
    ],
    unixNotContains: [],
  },
  {
    name: 'Claude Code 基础命令',
    task: createTestTask('CLAUDE-1', 'claude', 'C:\\Users\\test\\.parallel\\worktrees\\WT-CLAUDE-1'),
    config: undefined,
    windowsContains: [
      'claude',
      '--append-system-prompt-file TASK_PROMPT.md',
      'Execute the task',
    ],
    windowsNotContains: [
      '--dangerously-skip-permissions',
      '--max-turns',
    ],
    unixContains: [
      'claude',
      '--append-system-prompt-file TASK_PROMPT.md',
      'Execute the task',
    ],
    unixNotContains: [
      '--dangerously-skip-permissions',
      '--max-turns',
    ],
  },
  {
    name: 'Claude Code 带所有选项',
    task: createTestTask('CLAUDE-2', 'claude', 'D:\\project\\.parallel/worktrees\\WT-CLAUDE-2'),
    config: {
      claude: {
        skipPermissions: true,
        maxTurns: 50,
      },
      autoDone: true,
    },
    windowsContains: [
      'claude',
      '--dangerously-skip-permissions',
      '--max-turns 50',
      '--append-system-prompt-file TASK_PROMPT.md',
      'ccw-parallel done CLAUDE-2',
    ],
    windowsNotContains: [],
    unixContains: [
      'claude',
      '--dangerously-skip-permissions',
      '--max-turns 50',
      '--append-system-prompt-file TASK_PROMPT.md',
      'ccw-parallel done CLAUDE-2',
    ],
    unixNotContains: [],
  },
  {
    name: 'Claude Code Unix 路径',
    task: createTestTask('CLAUDE-3', 'claude', '/home/user/worktrees/WT-CLAUDE-3'),
    config: undefined,
    windowsContains: [
      'claude',
      '--append-system-prompt-file TASK_PROMPT.md',
    ],
    windowsNotContains: [],
    unixContains: [
      'claude',
      '--append-system-prompt-file TASK_PROMPT.md',
    ],
    unixNotContains: [],
  },
];

// 运行测试
let passed = 0;
let failed = 0;

function checkCommand(
  command: string,
  contains: string[],
  notContains: string[],
  label: string
): boolean {
  let ok = true;
  for (const expected of contains) {
    if (!command.includes(expected)) {
      console.log(colors.red(`  ✗ [${label}] 应该包含: "${expected}"`));
      ok = false;
    }
  }
  for (const notExpected of notContains) {
    if (command.includes(notExpected)) {
      console.log(colors.red(`  ✗ [${label}] 不应该包含: "${notExpected}"`));
      ok = false;
    }
  }
  return ok;
}

for (const tc of testCases) {
  console.log(colors.blue(`测试: ${tc.name}`));

  try {
    const result = buildAgentCommand(tc.task, tc.config);
    console.log(colors.gray(`  Windows: ${result.windowsCmd}`));
    console.log(colors.gray(`  Unix:    ${result.unixCmd}`));

    let testPassed = true;

    // 检查 Windows 命令
    if (!checkCommand(result.windowsCmd, tc.windowsContains, tc.windowsNotContains, 'Win')) {
      testPassed = false;
    }

    // 检查 Unix 命令
    if (!checkCommand(result.unixCmd, tc.unixContains, tc.unixNotContains, 'Unix')) {
      testPassed = false;
    }

    if (testPassed) {
      console.log(colors.green(`  ✓ 通过`));
      passed++;
    } else {
      failed++;
    }
  } catch (error) {
    console.log(colors.red(`  ✗ 错误: ${error}`));
    failed++;
  }

  console.log();
}

// 输出结果
console.log('='.repeat(60));
console.log(`测试结果: ${colors.green(`${passed} 通过`)} / ${colors.red(`${failed} 失败`)}`);
console.log('='.repeat(60));

// 额外显示实际生成的命令示例
console.log();
console.log(colors.yellow('实际命令示例:'));
console.log();

const exampleCodexTask = createTestTask('IMPL-2', 'codex', 'C:\\Users\\liuqaing\\Desktop\\study\\.parallel/worktrees\\WT-IMPL-2');
const exampleClaudeTask = createTestTask('IMPL-1', 'claude', 'C:\\Users\\liuqaing\\Desktop\\study\\.parallel/worktrees\\WT-IMPL-1');

const codexResult = buildAgentCommand(exampleCodexTask);
console.log(colors.blue('Codex 命令:'));
console.log(`  Windows: ${codexResult.windowsCmd}`);
console.log(`  Unix:    ${codexResult.unixCmd}`);
console.log();

const claudeResult = buildAgentCommand(exampleClaudeTask, { claude: { skipPermissions: true } });
console.log(colors.blue('Claude Code 命令:'));
console.log(`  Windows: ${claudeResult.windowsCmd}`);
console.log(`  Unix:    ${claudeResult.unixCmd}`);
console.log();

process.exit(failed > 0 ? 1 : 0);
