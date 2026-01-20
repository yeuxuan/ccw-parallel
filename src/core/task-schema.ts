/**
 * 任务 JSON Schema 定义
 */

import type { TaskDefinition, TaskType, AgentType, TaskStatus } from '../types/task.js';

/**
 * 任务类型到描述的映射
 */
export const TASK_TYPE_DESCRIPTIONS: Record<TaskType, string> = {
  feature: '新功能开发',
  bugfix: '错误修复',
  refactor: '代码重构',
  test: '测试编写',
  docs: '文档编写',
};

/**
 * Agent 类型到描述的映射
 */
export const AGENT_DESCRIPTIONS: Record<AgentType, string> = {
  codex: 'OpenAI Codex CLI - 适合自动化代码生成',
  claude: 'Claude Code CLI - 适合复杂推理和交互',
};

/**
 * 任务状态到描述的映射
 */
export const STATUS_DESCRIPTIONS: Record<TaskStatus, string> = {
  pending: '等待执行',
  running: '正在执行',
  completed: '已完成',
  failed: '执行失败',
};

/**
 * 创建默认任务定义
 */
export function createTaskDefinition(
  id: string,
  title: string,
  options: Partial<TaskDefinition> = {}
): TaskDefinition {
  return {
    id,
    title,
    description: options.description || '',
    status: options.status || 'pending',
    meta: {
      type: options.meta?.type || 'feature',
      assigned_agent: options.meta?.assigned_agent || 'claude',
      is_self: options.meta?.is_self || false,
    },
    context: {
      requirements: options.context?.requirements || [],
      focus_paths: options.context?.focus_paths || [],
      acceptance: options.context?.acceptance || [],
      depends_on: options.context?.depends_on || [],
    },
    parallel_config: {
      worktree_name: options.parallel_config?.worktree_name || `WT-${id}`,
      worktree_path: options.parallel_config?.worktree_path || '',
      branch_name: options.parallel_config?.branch_name || `WT-${id}`,
      merge_order: options.parallel_config?.merge_order || 0,
    },
    created_at: new Date().toISOString(),
  };
}

/**
 * 验证任务定义是否有效
 */
export function validateTaskDefinition(task: unknown): task is TaskDefinition {
  if (!task || typeof task !== 'object') {
    return false;
  }

  const t = task as Record<string, unknown>;

  // 检查必需字段
  if (typeof t.id !== 'string' || !t.id) {
    return false;
  }
  if (typeof t.title !== 'string' || !t.title) {
    return false;
  }
  if (typeof t.status !== 'string') {
    return false;
  }

  // 检查 meta
  if (!t.meta || typeof t.meta !== 'object') {
    return false;
  }
  const meta = t.meta as Record<string, unknown>;
  if (!['feature', 'bugfix', 'refactor', 'test', 'docs'].includes(meta.type as string)) {
    return false;
  }
  if (!['codex', 'claude'].includes(meta.assigned_agent as string)) {
    return false;
  }

  // 检查 context
  if (!t.context || typeof t.context !== 'object') {
    return false;
  }

  // 检查 parallel_config
  if (!t.parallel_config || typeof t.parallel_config !== 'object') {
    return false;
  }

  return true;
}

/**
 * 序列化任务为 JSON 字符串
 */
export function serializeTask(task: TaskDefinition): string {
  return JSON.stringify(task, null, 2);
}

/**
 * 从 JSON 字符串解析任务
 */
export function parseTask(json: string): TaskDefinition {
  const parsed = JSON.parse(json);
  if (!validateTaskDefinition(parsed)) {
    throw new Error('Invalid task definition');
  }
  return parsed;
}

/**
 * 生成任务 ID
 */
export function generateTaskId(index: number, prefix = 'IMPL'): string {
  return `${prefix}-${index}`;
}

/**
 * 任务 JSON Schema（用于验证）
 */
export const TASK_JSON_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  required: ['id', 'title', 'status', 'meta', 'context', 'parallel_config'],
  properties: {
    id: {
      type: 'string',
      pattern: '^[A-Z]+-\\d+$',
      description: '任务 ID，格式如 IMPL-1',
    },
    title: {
      type: 'string',
      minLength: 1,
      description: '任务标题',
    },
    description: {
      type: 'string',
      description: '任务详细描述',
    },
    status: {
      type: 'string',
      enum: ['pending', 'running', 'completed', 'failed'],
      description: '任务状态',
    },
    meta: {
      type: 'object',
      required: ['type', 'assigned_agent', 'is_self'],
      properties: {
        type: {
          type: 'string',
          enum: ['feature', 'bugfix', 'refactor', 'test', 'docs'],
          description: '任务类型',
        },
        assigned_agent: {
          type: 'string',
          enum: ['codex', 'claude'],
          description: '分配的 Agent',
        },
        is_self: {
          type: 'boolean',
          description: '是否由当前 Claude Code 执行',
        },
      },
    },
    context: {
      type: 'object',
      properties: {
        requirements: {
          type: 'array',
          items: { type: 'string' },
          description: '需求列表',
        },
        focus_paths: {
          type: 'array',
          items: { type: 'string' },
          description: '关注的文件路径',
        },
        acceptance: {
          type: 'array',
          items: { type: 'string' },
          description: '验收标准',
        },
        depends_on: {
          type: 'array',
          items: { type: 'string' },
          description: '依赖的任务 ID',
        },
      },
    },
    parallel_config: {
      type: 'object',
      required: ['worktree_name', 'worktree_path', 'merge_order'],
      properties: {
        worktree_name: {
          type: 'string',
          description: 'Worktree 目录名称',
        },
        worktree_path: {
          type: 'string',
          description: 'Worktree 绝对路径',
        },
        branch_name: {
          type: 'string',
          description: '分支名称，如 parallel/feature/user-login-IMPL-1',
        },
        merge_order: {
          type: 'integer',
          minimum: 0,
          description: '合并顺序',
        },
      },
    },
  },
};

