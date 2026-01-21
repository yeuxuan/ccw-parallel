/**
 * 分支命名工具单元测试
 */
import { describe, it, expect } from 'vitest';
import {
  generateBranchName,
  generateWorktreeDirName,
  isParallelBranch,
} from '../src/utils/branch-naming.js';

describe('generateBranchName', () => {
  it('应该为英文标题生成正确的分支名', () => {
    const result = generateBranchName({
      taskId: 'IMPL-1',
      title: 'Add user authentication',
      type: 'feature',
    });

    expect(result).toBe('parallel/feature/user-authentication-impl-1');
  });

  it('应该为中文标题生成正确的分支名', () => {
    const result = generateBranchName({
      taskId: 'IMPL-2',
      title: '实现用户登录功能',
      type: 'feature',
    });

    // 应该包含翻译后的关键词
    expect(result).toContain('parallel/feature/');
    expect(result).toContain('impl-2');
    expect(result).toMatch(/user|login/); // 应该包含 user 或 login
  });

  it('应该正确处理不同的任务类型', () => {
    const bugfix = generateBranchName({
      taskId: 'BUG-1',
      title: 'Fix login error',
      type: 'bugfix',
    });
    expect(bugfix).toContain('/fix/');

    const refactor = generateBranchName({
      taskId: 'REF-1',
      title: 'Refactor database layer',
      type: 'refactor',
    });
    expect(refactor).toContain('/refactor/');

    const test = generateBranchName({
      taskId: 'TEST-1',
      title: 'Add unit tests',
      type: 'test',
    });
    expect(test).toContain('/test/');

    const docs = generateBranchName({
      taskId: 'DOC-1',
      title: 'Update README',
      type: 'docs',
    });
    expect(docs).toContain('/docs/');
  });

  it('应该使用自定义前缀', () => {
    const result = generateBranchName({
      taskId: 'IMPL-1',
      title: 'Test feature',
      prefix: 'custom',
    });

    expect(result).toContain('custom/');
    expect(result).not.toContain('parallel/');
  });

  it('应该过滤通用词只保留有意义的词', () => {
    const result = generateBranchName({
      taskId: 'IMPL-1',
      title: 'Add new payment feature',
      type: 'feature',
    });

    // 应该包含 payment，不应该只有 add/new
    expect(result).toContain('payment');
  });

  it('应该处理特殊字符', () => {
    const result = generateBranchName({
      taskId: 'IMPL-1',
      title: 'Fix bug: user@login fails!',
    });

    // 不应该包含特殊字符
    expect(result).not.toMatch(/[@:!]/);
    // 应该是有效的 Git 分支名
    expect(result).toMatch(/^[a-z0-9\-_/]+$/);
  });

  it('应该限制分支名长度', () => {
    const result = generateBranchName({
      taskId: 'IMPL-1',
      title: 'This is a very very very very very very very long task title that should be truncated',
    });

    // 分支名不应该太长
    expect(result.length).toBeLessThanOrEqual(60);
  });

  it('应该处理空标题', () => {
    const result = generateBranchName({
      taskId: 'IMPL-1',
      title: '',
    });

    // 应该有默认的 slug
    expect(result).toContain('task');
    expect(result).toContain('impl-1');
  });

  it('应该正确翻译中文功能词', () => {
    const testCases = [
      { title: '微信登录', expected: ['wechat', 'login'] },
      { title: '购物车功能', expected: ['cart'] },
      { title: '支付系统', expected: ['payment'] },
      { title: '搜索优化', expected: ['search'] },
    ];

    for (const { title, expected } of testCases) {
      const result = generateBranchName({
        taskId: 'IMPL-1',
        title,
      });

      const hasExpected = expected.some(word => result.includes(word));
      expect(hasExpected).toBe(true);
    }
  });
});

describe('generateWorktreeDirName', () => {
  it('应该生成正确的 worktree 目录名', () => {
    const result = generateWorktreeDirName({
      taskId: 'IMPL-1',
      title: 'User authentication',
      type: 'feature',
    });

    expect(result).toBe('feature-user-authentication-impl-1');
  });

  it('应该处理中文标题', () => {
    const result = generateWorktreeDirName({
      taskId: 'IMPL-1',
      title: '用户认证',
      type: 'feature',
    });

    // 应该包含翻译后的词
    expect(result).toMatch(/feature-.+-impl-1/);
  });

  it('应该限制目录名长度', () => {
    const result = generateWorktreeDirName({
      taskId: 'IMPL-1',
      title: 'A very very very very very long title',
    });

    // worktree 目录名应该更短
    expect(result.length).toBeLessThanOrEqual(40);
  });

  it('不应该包含斜杠', () => {
    const result = generateWorktreeDirName({
      taskId: 'IMPL-1',
      title: 'Test feature',
    });

    expect(result).not.toContain('/');
  });
});

describe('isParallelBranch', () => {
  it('应该识别 parallel/ 前缀的分支', () => {
    expect(isParallelBranch('parallel/feature/user-login-impl-1')).toBe(true);
    expect(isParallelBranch('parallel/fix/bug-fix-bug-1')).toBe(true);
  });

  it('应该识别 WT- 前缀的分支', () => {
    expect(isParallelBranch('WT-feature-login')).toBe(true);
    expect(isParallelBranch('WT-123')).toBe(true);
  });

  it('不应该误识别普通分支', () => {
    expect(isParallelBranch('main')).toBe(false);
    expect(isParallelBranch('feature/user-login')).toBe(false);
    expect(isParallelBranch('develop')).toBe(false);
  });
});
