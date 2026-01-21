/**
 * Agent 智能分配单元测试
 */
import { describe, it, expect } from 'vitest';
import {
  assignAgent,
  assignAgentsToTasks,
  selectSelfTask,
  type AssignmentContext,
} from '../src/core/agent-assigner.js';
import type { TaskDefinition, TaskType, AgentType } from '../src/types/task.js';

// 辅助函数：创建测试任务
function createTask(
  id: string,
  type: TaskType = 'feature',
  options: {
    description?: string;
    requirements?: string[];
    depends_on?: string[];
    focus_paths?: string[];
  } = {}
): TaskDefinition {
  return {
    id,
    title: `Task ${id}`,
    description: options.description || `Description for ${id}`,
    type,
    priority: 'medium',
    context: {
      files: [],
      depends_on: options.depends_on || [],
      notes: '',
      requirements: options.requirements || [],
      focus_paths: options.focus_paths || [],
    },
    parallel_config: {
      can_parallel: true,
      estimated_complexity: 'medium',
    },
    agent_preference: 'auto',
    meta: {
      type,
      assigned_agent: 'auto' as AgentType,
      is_self: false,
    },
  };
}

// 辅助函数：创建测试上下文
function createContext(options: Partial<AssignmentContext> = {}): AssignmentContext {
  return {
    totalTasks: options.totalTasks || 3,
    codexAssigned: options.codexAssigned || 0,
    claudeAssigned: options.claudeAssigned || 0,
    preferredAgents: options.preferredAgents,
    hasSelfTask: options.hasSelfTask || false,
  };
}

describe('assignAgent', () => {
  it('应该根据任务类型分配合适的 Agent', () => {
    const context = createContext({ hasSelfTask: true });

    // 文档任务应该倾向 Claude
    const docsTask = createTask('docs-1', 'docs');
    const docsAgent = assignAgent(docsTask, context);
    expect(docsAgent).toBe('claude');

    // 测试任务应该倾向 Codex
    const testTask = createTask('test-1', 'test');
    const testAgent = assignAgent(testTask, { ...context, claudeAssigned: 1 });
    expect(testAgent).toBe('codex');
  });

  it('应该根据描述中的关键词调整分配', () => {
    const context = createContext({ hasSelfTask: true });

    // 包含 "complex" 和 "architecture" 的任务应该倾向 Claude
    const complexTask = createTask('complex-1', 'feature', {
      description: 'Design complex architecture for authentication system',
      requirements: ['Security review required'],
    });
    const complexAgent = assignAgent(complexTask, context);
    expect(complexAgent).toBe('claude');

    // 包含 "CRUD" 和 "API" 的任务应该倾向 Codex
    const crudTask = createTask('crud-1', 'feature', {
      description: 'Generate CRUD API endpoints for user management',
      requirements: ['Create REST endpoints'],
    });
    const crudAgent = assignAgent(crudTask, { ...context, claudeAssigned: 1 });
    expect(crudAgent).toBe('codex');
  });

  it('应该使用用户指定的 Agent 偏好', () => {
    const context = createContext({
      preferredAgents: ['codex', 'claude'],
      hasSelfTask: true,
    });

    const task1 = createTask('task-1', 'feature');
    const task2 = createTask('task-2', 'feature');

    // 应该按照指定的顺序轮流分配
    const agent1 = assignAgent(task1, context);
    expect(agent1).toBe('codex');

    const agent2 = assignAgent(task2, { ...context, codexAssigned: 1 });
    expect(agent2).toBe('claude');
  });

  it('应该在没有 self task 时优先分配给 Claude', () => {
    const context = createContext({ hasSelfTask: false });

    const task = createTask('task-1', 'refactor');
    const agent = assignAgent(task, context);

    // 当还没有 self task 时，负载均衡会偏向 claude
    expect(agent).toBe('claude');
  });
});

describe('assignAgentsToTasks', () => {
  it('应该为所有任务分配 Agent', () => {
    const tasks = [
      createTask('task-1', 'feature'),
      createTask('task-2', 'test'),
      createTask('task-3', 'docs'),
    ];

    const assigned = assignAgentsToTasks(tasks);

    // 所有任务都应该有分配的 agent
    for (const task of assigned) {
      expect(['codex', 'claude']).toContain(task.meta.assigned_agent);
    }
  });

  it('应该正确设置 self task', () => {
    const tasks = [
      createTask('task-1', 'feature'),
      createTask('task-2', 'test'),
      createTask('task-3', 'docs'),
    ];

    const assigned = assignAgentsToTasks(tasks, { selfTaskIndex: 1 });

    // 第二个任务应该是 self task
    expect(assigned[1].meta.is_self).toBe(true);
    expect(assigned[1].meta.assigned_agent).toBe('claude');

    // 其他任务不是 self task
    expect(assigned[0].meta.is_self).toBe(false);
    expect(assigned[2].meta.is_self).toBe(false);
  });

  it('应该按照偏好轮流分配 Agent', () => {
    const tasks = [
      createTask('task-1', 'feature'),
      createTask('task-2', 'feature'),
      createTask('task-3', 'feature'),
      createTask('task-4', 'feature'),
    ];

    const assigned = assignAgentsToTasks(tasks, {
      preferredAgents: ['codex', 'claude'],
    });

    expect(assigned[0].meta.assigned_agent).toBe('codex');
    expect(assigned[1].meta.assigned_agent).toBe('claude');
    expect(assigned[2].meta.assigned_agent).toBe('codex');
    expect(assigned[3].meta.assigned_agent).toBe('claude');
  });

  it('应该正确统计分配数量', () => {
    const tasks = [
      createTask('task-1', 'docs'),    // Claude
      createTask('task-2', 'docs'),    // Claude
      createTask('task-3', 'test'),    // 应该是 Codex（负载均衡）
    ];

    const assigned = assignAgentsToTasks(tasks);

    const codexCount = assigned.filter(t => t.meta.assigned_agent === 'codex').length;
    const claudeCount = assigned.filter(t => t.meta.assigned_agent === 'claude').length;

    expect(codexCount + claudeCount).toBe(3);
  });
});

describe('selectSelfTask', () => {
  it('应该返回 -1 对于空任务列表', () => {
    expect(selectSelfTask([])).toBe(-1);
  });

  it('应该返回 0 对于单任务列表', () => {
    const tasks = [createTask('task-1', 'feature')];
    expect(selectSelfTask(tasks)).toBe(0);
  });

  it('应该优先选择文档任务作为 self task', () => {
    const tasks = [
      createTask('task-1', 'feature'),
      createTask('task-2', 'bugfix'),
      createTask('task-3', 'docs'),
    ];

    const selfIndex = selectSelfTask(tasks);
    expect(selfIndex).toBe(2); // docs 任务最适合作为 self task
  });

  it('应该优先选择测试任务（当没有文档任务时）', () => {
    const tasks = [
      createTask('task-1', 'feature'),
      createTask('task-2', 'bugfix'),
      createTask('task-3', 'test'),
    ];

    const selfIndex = selectSelfTask(tasks);
    expect(selfIndex).toBe(2); // test 任务次优
  });

  it('应该考虑依赖关系（有依赖的收尾任务更适合）', () => {
    const tasks = [
      createTask('task-1', 'feature'),
      createTask('task-2', 'refactor', { depends_on: ['task-1'] }),
      createTask('task-3', 'test', { depends_on: ['task-1', 'task-2'] }),
    ];

    const selfIndex = selectSelfTask(tasks);
    // task-3 有最多依赖且是测试类型，应该被选中
    expect(selfIndex).toBe(2);
  });

  it('应该考虑任务轻量程度', () => {
    const tasks = [
      createTask('task-1', 'refactor', {
        focus_paths: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/e.ts', 'src/f.ts'],
        requirements: ['Req1', 'Req2', 'Req3', 'Req4'],
      }),
      createTask('task-2', 'refactor', {
        focus_paths: ['src/single.ts'],
        requirements: ['Simple change'],
      }),
    ];

    const selfIndex = selectSelfTask(tasks);
    // task-2 更轻量，应该被选中
    expect(selfIndex).toBe(1);
  });

  it('应该综合考虑所有因素选择最佳 self task', () => {
    const tasks = [
      createTask('task-1', 'feature', {
        description: 'Implement complex user authentication',
        focus_paths: ['src/auth/a.ts', 'src/auth/b.ts', 'src/auth/c.ts'],
        requirements: ['OAuth', 'JWT', 'Session management'],
      }),
      createTask('task-2', 'test', {
        description: 'Write integration tests',
        depends_on: ['task-1'],
        focus_paths: ['tests/integration.test.ts'],
        requirements: ['Test coverage'],
      }),
      createTask('task-3', 'docs', {
        description: 'Update API documentation',
        depends_on: ['task-1', 'task-2'],
        focus_paths: [],  // 无具体文件
        requirements: ['README'],
      }),
    ];

    const selfIndex = selectSelfTask(tasks);
    // task-3 是文档任务，有最多依赖，没有具体文件（轻量），应该是最佳选择
    expect(selfIndex).toBe(2);
  });
});
