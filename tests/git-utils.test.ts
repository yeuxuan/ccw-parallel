/**
 * Git 工具函数单元测试
 */
import { describe, it, expect } from 'vitest';
import {
  extractTaskIdFromBranch,
  TEMP_FILES,
} from '../src/utils/git.js';

describe('extractTaskIdFromBranch', () => {
  describe('旧格式 (WT-*)', () => {
    it('应该从 WT-IMPL-1 格式提取任务 ID', () => {
      expect(extractTaskIdFromBranch('WT-IMPL-1')).toBe('IMPL-1');
    });

    it('应该从 WT-IMPL-123 格式提取任务 ID', () => {
      expect(extractTaskIdFromBranch('WT-IMPL-123')).toBe('IMPL-123');
    });

    it('应该从 WT-TASK-42 格式提取任务 ID', () => {
      expect(extractTaskIdFromBranch('WT-TASK-42')).toBe('TASK-42');
    });

    it('应该处理复杂的旧格式', () => {
      expect(extractTaskIdFromBranch('WT-BUG-FIX-1')).toBe('BUG-FIX-1');
    });
  });

  describe('新格式 (parallel/*)', () => {
    it('应该从 parallel/feature/user-login-IMPL-1 格式提取任务 ID', () => {
      expect(extractTaskIdFromBranch('parallel/feature/user-login-IMPL-1')).toBe('IMPL-1');
    });

    it('应该从 parallel/fix/bug-fix-BUG-42 格式提取任务 ID', () => {
      expect(extractTaskIdFromBranch('parallel/fix/bug-fix-BUG-42')).toBe('BUG-42');
    });

    it('应该从 parallel/refactor/code-cleanup-REFACTOR-7 格式提取任务 ID', () => {
      expect(extractTaskIdFromBranch('parallel/refactor/code-cleanup-REFACTOR-7')).toBe('REFACTOR-7');
    });

    it('应该处理包含数字的 slug', () => {
      expect(extractTaskIdFromBranch('parallel/feature/auth2-login-IMPL-1')).toBe('IMPL-1');
    });

    it('应该处理长的分支名', () => {
      expect(extractTaskIdFromBranch('parallel/feature/implement-user-authentication-with-oauth2-IMPL-999')).toBe('IMPL-999');
    });
  });

  describe('无法提取的情况', () => {
    it('应该对普通分支返回 null', () => {
      expect(extractTaskIdFromBranch('main')).toBeNull();
      expect(extractTaskIdFromBranch('master')).toBeNull();
      expect(extractTaskIdFromBranch('develop')).toBeNull();
    });

    it('应该对普通 feature 分支返回 null', () => {
      expect(extractTaskIdFromBranch('feature/user-login')).toBeNull();
      expect(extractTaskIdFromBranch('bugfix/fix-issue')).toBeNull();
    });

    it('应该对不符合格式的分支返回 null', () => {
      expect(extractTaskIdFromBranch('parallel/feature/no-task-id')).toBeNull();
      expect(extractTaskIdFromBranch('WT-')).toBeNull();
      expect(extractTaskIdFromBranch('')).toBeNull();
    });

    it('应该对小写任务 ID 返回 null', () => {
      // 任务 ID 格式要求大写字母
      expect(extractTaskIdFromBranch('parallel/feature/test-impl-1')).toBeNull();
    });
  });

  describe('边界情况', () => {
    it('应该正确处理只有 ID 的情况', () => {
      // 新格式的正则只匹配末尾
      expect(extractTaskIdFromBranch('IMPL-1')).toBe('IMPL-1');
    });

    it('应该处理多个连字符', () => {
      expect(extractTaskIdFromBranch('parallel/feature/user-auth-login-page-IMPL-1')).toBe('IMPL-1');
    });

    it('应该正确处理大数字', () => {
      expect(extractTaskIdFromBranch('WT-IMPL-99999')).toBe('IMPL-99999');
      expect(extractTaskIdFromBranch('parallel/feature/task-IMPL-12345')).toBe('IMPL-12345');
    });
  });
});

describe('TEMP_FILES', () => {
  it('应该包含 TASK_PROMPT.md', () => {
    expect(TEMP_FILES).toContain('TASK_PROMPT.md');
  });

  it('应该包含 _run_agent.bat（兼容旧版本）', () => {
    expect(TEMP_FILES).toContain('_run_agent.bat');
  });

  it('不应该包含正常的源代码文件', () => {
    expect(TEMP_FILES).not.toContain('index.ts');
    expect(TEMP_FILES).not.toContain('package.json');
    expect(TEMP_FILES).not.toContain('.gitignore');
  });
});
