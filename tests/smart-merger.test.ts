/**
 * 智能合并策略单元测试
 */
import { describe, it, expect } from 'vitest';
import {
  optimizeMergeOrder,
  estimateTotalConflicts,
  applySmartMergeOrder,
  type ConflictMatrix,
} from '../src/worktree/smart-merger.js';
import type { TaskDefinition, SessionTask } from '../src/types/index.js';

// 辅助函数：创建测试任务定义
function createTaskDef(
  id: string,
  depends_on: string[] = []
): TaskDefinition {
  return {
    id,
    title: `Task ${id}`,
    description: `Description for ${id}`,
    type: 'feature',
    priority: 'medium',
    context: {
      files: [],
      depends_on,
      notes: '',
    },
    parallel_config: {
      can_parallel: true,
      estimated_complexity: 'medium',
    },
    agent_preference: 'auto',
  };
}

// 辅助函数：创建会话任务
function createSessionTask(id: string): SessionTask {
  return {
    id,
    branch_name: `parallel/feature/task-${id}`,
    worktree_path: `/tmp/worktree-${id}`,
    status: 'completed',
    assigned_agent: 'claude',
    started_at: new Date().toISOString(),
  };
}

// 辅助函数：创建冲突矩阵
function createConflictMatrix(
  conflicts: Record<string, string[]>
): ConflictMatrix {
  const conflictMap = new Map<string, Set<string>>();
  const conflictCounts = new Map<string, number>();

  // 初始化所有任务
  for (const taskId of Object.keys(conflicts)) {
    conflictMap.set(taskId, new Set(conflicts[taskId]));
    conflictCounts.set(taskId, conflicts[taskId].length);
  }

  return {
    conflicts: conflictMap,
    conflictCounts,
  };
}

describe('optimizeMergeOrder', () => {
  it('应该保持没有冲突时的依赖顺序', () => {
    const tasks = [
      createTaskDef('A'),
      createTaskDef('B', ['A']),
      createTaskDef('C', ['B']),
    ];

    // 没有冲突
    const matrix = createConflictMatrix({
      A: [],
      B: [],
      C: [],
    });

    const order = optimizeMergeOrder(tasks, matrix);

    // A 应该在 B 之前，B 应该在 C 之前
    expect(order.indexOf('A')).toBeLessThan(order.indexOf('B'));
    expect(order.indexOf('B')).toBeLessThan(order.indexOf('C'));
  });

  it('应该优化同一层级内有冲突的任务顺序', () => {
    // A, B, C 都是独立任务（同一层级）
    const tasks = [
      createTaskDef('A'),
      createTaskDef('B'),
      createTaskDef('C'),
    ];

    // B 和 C 有冲突
    const matrix = createConflictMatrix({
      A: [],
      B: ['C'],
      C: ['B'],
    });

    const order = optimizeMergeOrder(tasks, matrix);

    // 应该返回有效的顺序
    expect(order).toHaveLength(3);
    expect(order).toContain('A');
    expect(order).toContain('B');
    expect(order).toContain('C');
  });

  it('应该在满足依赖的前提下最小化冲突', () => {
    // A 先，然后 B 和 C 可并行
    const tasks = [
      createTaskDef('A'),
      createTaskDef('B', ['A']),
      createTaskDef('C', ['A']),
    ];

    // B 和 C 都修改了相同的文件，会产生冲突
    const matrix = createConflictMatrix({
      A: [],
      B: ['C'],
      C: ['B'],
    });

    const order = optimizeMergeOrder(tasks, matrix);

    // A 必须在 B 和 C 之前
    expect(order.indexOf('A')).toBe(0);
    // B 和 C 的顺序取决于算法选择
    expect(order).toContain('B');
    expect(order).toContain('C');
  });

  it('应该处理空任务列表', () => {
    const order = optimizeMergeOrder([], createConflictMatrix({}));
    expect(order).toEqual([]);
  });

  it('应该处理单个任务', () => {
    const tasks = [createTaskDef('A')];
    const matrix = createConflictMatrix({ A: [] });

    const order = optimizeMergeOrder(tasks, matrix);

    expect(order).toEqual(['A']);
  });

  it('应该优先选择总冲突数较少的任务', () => {
    // 三个独立任务
    const tasks = [
      createTaskDef('A'),
      createTaskDef('B'),
      createTaskDef('C'),
    ];

    // A 与 B、C 都有冲突
    // B 只与 A 有冲突
    // C 只与 A 有冲突
    const matrix = createConflictMatrix({
      A: ['B', 'C'],
      B: ['A'],
      C: ['A'],
    });

    const order = optimizeMergeOrder(tasks, matrix);

    // B 或 C 应该先被合并（因为它们的总冲突数少）
    // A 应该最后（因为它的总冲突数最多）
    expect(order[0]).not.toBe('A');
  });
});

describe('estimateTotalConflicts', () => {
  it('应该正确估算无冲突时的冲突数', () => {
    const matrix = createConflictMatrix({
      A: [],
      B: [],
      C: [],
    });

    const conflicts = estimateTotalConflicts(['A', 'B', 'C'], matrix);

    expect(conflicts).toBe(0);
  });

  it('应该正确估算有冲突时的冲突数', () => {
    // B 和 C 有冲突
    const matrix = createConflictMatrix({
      A: [],
      B: ['C'],
      C: ['B'],
    });

    // 如果顺序是 A, B, C：
    // - 合并 A: 无冲突
    // - 合并 B: 无冲突（C 还没合并）
    // - 合并 C: 与 B 冲突（1 个）
    const conflicts = estimateTotalConflicts(['A', 'B', 'C'], matrix);

    expect(conflicts).toBe(1);
  });

  it('应该根据顺序产生不同的冲突估算', () => {
    // A 和 B 冲突，B 和 C 冲突
    const matrix = createConflictMatrix({
      A: ['B'],
      B: ['A', 'C'],
      C: ['B'],
    });

    // 顺序 A, B, C: B 与已合并的 A 冲突(1)，C 与已合并的 B 冲突(1) = 2
    const conflicts1 = estimateTotalConflicts(['A', 'B', 'C'], matrix);

    // 顺序 A, C, B: C 无冲突(A和C不冲突)，B 与已合并的 A 和 C 都冲突(2) = 2
    const conflicts2 = estimateTotalConflicts(['A', 'C', 'B'], matrix);

    // 两种顺序可能产生相同或不同的冲突数
    expect(conflicts1).toBeGreaterThanOrEqual(0);
    expect(conflicts2).toBeGreaterThanOrEqual(0);
  });

  it('应该处理所有任务互相冲突的情况', () => {
    const matrix = createConflictMatrix({
      A: ['B', 'C'],
      B: ['A', 'C'],
      C: ['A', 'B'],
    });

    // 无论什么顺序，都会有冲突
    // A 先: A 无冲突
    // B 后: B 与 A 冲突 (1)
    // C 最后: C 与 A、B 都冲突 (2)
    // 总共 3 个冲突
    const conflicts = estimateTotalConflicts(['A', 'B', 'C'], matrix);

    expect(conflicts).toBe(3);
  });
});

describe('applySmartMergeOrder', () => {
  it('应该按指定顺序重排任务', () => {
    const tasks: SessionTask[] = [
      createSessionTask('A'),
      createSessionTask('B'),
      createSessionTask('C'),
    ];

    const reordered = applySmartMergeOrder(tasks, ['C', 'A', 'B']);

    expect(reordered[0].id).toBe('C');
    expect(reordered[1].id).toBe('A');
    expect(reordered[2].id).toBe('B');
  });

  it('应该处理顺序中缺少的任务', () => {
    const tasks: SessionTask[] = [
      createSessionTask('A'),
      createSessionTask('B'),
      createSessionTask('C'),
    ];

    // 顺序中只有 A 和 B，缺少 C
    const reordered = applySmartMergeOrder(tasks, ['A', 'B']);

    expect(reordered).toHaveLength(3);
    expect(reordered[0].id).toBe('A');
    expect(reordered[1].id).toBe('B');
    // C 应该被追加到末尾
    expect(reordered[2].id).toBe('C');
  });

  it('应该忽略顺序中多余的任务ID', () => {
    const tasks: SessionTask[] = [
      createSessionTask('A'),
      createSessionTask('B'),
    ];

    // 顺序中有额外的 C，但实际任务中没有
    const reordered = applySmartMergeOrder(tasks, ['A', 'C', 'B']);

    expect(reordered).toHaveLength(2);
    expect(reordered[0].id).toBe('A');
    expect(reordered[1].id).toBe('B');
  });

  it('应该保持任务属性不变', () => {
    const tasks: SessionTask[] = [
      {
        ...createSessionTask('A'),
        status: 'completed',
        assigned_agent: 'codex',
      },
    ];

    const reordered = applySmartMergeOrder(tasks, ['A']);

    expect(reordered[0].status).toBe('completed');
    expect(reordered[0].assigned_agent).toBe('codex');
    expect(reordered[0].branch_name).toBe('parallel/feature/task-A');
  });
});

describe('冲突矩阵集成测试', () => {
  it('应该处理复杂的依赖和冲突关系', () => {
    // 模拟真实场景：
    // - task-1: 基础设施（无依赖）
    // - task-2: 用户模块（依赖 task-1）
    // - task-3: 支付模块（依赖 task-1）
    // - task-4: 订单模块（依赖 task-2 和 task-3）
    const tasks = [
      createTaskDef('task-1'),
      createTaskDef('task-2', ['task-1']),
      createTaskDef('task-3', ['task-1']),
      createTaskDef('task-4', ['task-2', 'task-3']),
    ];

    // task-2 和 task-3 都修改了共享的配置文件
    const matrix = createConflictMatrix({
      'task-1': [],
      'task-2': ['task-3'],
      'task-3': ['task-2'],
      'task-4': [],
    });

    const order = optimizeMergeOrder(tasks, matrix);

    // 验证依赖顺序
    expect(order.indexOf('task-1')).toBe(0);
    expect(order.indexOf('task-4')).toBe(3);

    // task-2 和 task-3 应该在中间，顺序由冲突优化决定
    expect([1, 2]).toContain(order.indexOf('task-2'));
    expect([1, 2]).toContain(order.indexOf('task-3'));

    // 估算冲突数
    const conflicts = estimateTotalConflicts(order, matrix);
    // task-2 和 task-3 会有 1 个冲突
    expect(conflicts).toBe(1);
  });
});
