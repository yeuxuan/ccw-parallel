/**
 * 依赖分析器单元测试
 */
import { describe, it, expect } from 'vitest';
import {
  buildDependencyGraph,
  detectCycles,
  topologicalSort,
  getParallelGroups,
  calculateMergeOrder,
  validateDependencies,
  getAllDependencies,
  getAllDependents,
} from '../src/core/dependency-analyzer.js';
import type { TaskDefinition } from '../src/types/task.js';

// 辅助函数：创建测试任务
function createTask(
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

describe('buildDependencyGraph', () => {
  it('应该正确构建没有依赖的图', () => {
    const tasks = [
      createTask('A'),
      createTask('B'),
      createTask('C'),
    ];

    const graph = buildDependencyGraph(tasks);

    expect(graph.nodes).toEqual(['A', 'B', 'C']);
    expect(graph.edges.get('A')).toEqual([]);
    expect(graph.edges.get('B')).toEqual([]);
    expect(graph.edges.get('C')).toEqual([]);
  });

  it('应该正确构建有依赖的图', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['A', 'B']),
    ];

    const graph = buildDependencyGraph(tasks);

    // B 依赖 A
    expect(graph.edges.get('B')).toEqual(['A']);
    // C 依赖 A 和 B
    expect(graph.edges.get('C')).toEqual(['A', 'B']);

    // A 被 B 和 C 依赖
    expect(graph.reverseEdges.get('A')).toContain('B');
    expect(graph.reverseEdges.get('A')).toContain('C');
    // B 被 C 依赖
    expect(graph.reverseEdges.get('B')).toContain('C');
  });

  it('应该忽略不存在的依赖', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A', 'X']), // X 不存在
    ];

    const graph = buildDependencyGraph(tasks);

    // 只包含有效依赖
    expect(graph.edges.get('B')).toEqual(['A']);
  });
});

describe('detectCycles', () => {
  it('应该检测不到无循环图中的循环', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['B']),
    ];

    const graph = buildDependencyGraph(tasks);
    const cycles = detectCycles(graph);

    expect(cycles).toHaveLength(0);
  });

  it('应该检测简单的双节点循环', () => {
    const tasks = [
      createTask('A', ['B']),
      createTask('B', ['A']),
    ];

    const graph = buildDependencyGraph(tasks);
    const cycles = detectCycles(graph);

    expect(cycles.length).toBeGreaterThan(0);
  });

  it('应该检测三节点循环', () => {
    const tasks = [
      createTask('A', ['C']),
      createTask('B', ['A']),
      createTask('C', ['B']),
    ];

    const graph = buildDependencyGraph(tasks);
    const cycles = detectCycles(graph);

    expect(cycles.length).toBeGreaterThan(0);
  });

  it('应该检测自依赖', () => {
    const tasks = [
      createTask('A', ['A']), // 自己依赖自己
    ];

    const graph = buildDependencyGraph(tasks);
    const cycles = detectCycles(graph);

    expect(cycles.length).toBeGreaterThan(0);
  });
});

describe('topologicalSort', () => {
  it('应该正确排序线性依赖链', () => {
    const tasks = [
      createTask('C', ['B']),
      createTask('B', ['A']),
      createTask('A'),
    ];

    const graph = buildDependencyGraph(tasks);
    const result = topologicalSort(graph);

    expect(result).not.toBeNull();
    expect(result!.order).toEqual(['A', 'B', 'C']);
    expect(result!.levels.get('A')).toBe(0);
    expect(result!.levels.get('B')).toBe(1);
    expect(result!.levels.get('C')).toBe(2);
  });

  it('应该正确处理并行任务', () => {
    // A -> B, A -> C (B 和 C 可以并行)
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['A']),
    ];

    const graph = buildDependencyGraph(tasks);
    const result = topologicalSort(graph);

    expect(result).not.toBeNull();
    // A 必须在 B 和 C 之前
    expect(result!.order.indexOf('A')).toBeLessThan(result!.order.indexOf('B'));
    expect(result!.order.indexOf('A')).toBeLessThan(result!.order.indexOf('C'));
    // B 和 C 在同一层级
    expect(result!.levels.get('B')).toBe(1);
    expect(result!.levels.get('C')).toBe(1);
  });

  it('应该为循环依赖返回 null', () => {
    const tasks = [
      createTask('A', ['B']),
      createTask('B', ['A']),
    ];

    const graph = buildDependencyGraph(tasks);
    const result = topologicalSort(graph);

    expect(result).toBeNull();
  });

  it('应该处理复杂依赖图', () => {
    // D 依赖 B 和 C, B 和 C 都依赖 A
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['A']),
      createTask('D', ['B', 'C']),
    ];

    const graph = buildDependencyGraph(tasks);
    const result = topologicalSort(graph);

    expect(result).not.toBeNull();
    expect(result!.levels.get('A')).toBe(0);
    expect(result!.levels.get('B')).toBe(1);
    expect(result!.levels.get('C')).toBe(1);
    expect(result!.levels.get('D')).toBe(2);
  });
});

describe('getParallelGroups', () => {
  it('应该将独立任务放在同一组', () => {
    const tasks = [
      createTask('A'),
      createTask('B'),
      createTask('C'),
    ];

    const groups = getParallelGroups(tasks);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(3);
  });

  it('应该按依赖层级分组', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['A']),
      createTask('D', ['B', 'C']),
    ];

    const groups = getParallelGroups(tasks);

    // 应该有 3 个层级: [A], [B, C], [D]
    expect(groups).toHaveLength(3);
    expect(groups[0].map(t => t.id)).toEqual(['A']);
    expect(groups[1].map(t => t.id).sort()).toEqual(['B', 'C']);
    expect(groups[2].map(t => t.id)).toEqual(['D']);
  });
});

describe('calculateMergeOrder', () => {
  it('应该为任务分配正确的合并顺序', () => {
    const tasks = [
      createTask('C', ['B']),
      createTask('B', ['A']),
      createTask('A'),
    ];

    const orderedTasks = calculateMergeOrder(tasks);

    const mergeOrders = orderedTasks.map(t => ({
      id: t.id,
      order: t.parallel_config.merge_order,
    }));

    // A 应该最先合并 (order 0), 然后是 B (order 1), 最后是 C (order 2)
    expect(mergeOrders.find(t => t.id === 'A')?.order).toBe(0);
    expect(mergeOrders.find(t => t.id === 'B')?.order).toBe(1);
    expect(mergeOrders.find(t => t.id === 'C')?.order).toBe(2);
  });
});

describe('validateDependencies', () => {
  it('应该验证通过有效的依赖关系', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
    ];

    const result = validateDependencies(tasks);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('应该检测出不存在的依赖', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['X']), // X 不存在
    ];

    const result = validateDependencies(tasks);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('unknown task'))).toBe(true);
  });

  it('应该检测出循环依赖', () => {
    const tasks = [
      createTask('A', ['B']),
      createTask('B', ['A']),
    ];

    const result = validateDependencies(tasks);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('Circular'))).toBe(true);
  });
});

describe('getAllDependencies', () => {
  it('应该获取所有直接和间接依赖', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['B']),
    ];

    const graph = buildDependencyGraph(tasks);
    const deps = getAllDependencies('C', graph);

    expect(deps).toContain('A');
    expect(deps).toContain('B');
    expect(deps).toHaveLength(2);
  });

  it('应该返回空数组如果没有依赖', () => {
    const tasks = [createTask('A')];

    const graph = buildDependencyGraph(tasks);
    const deps = getAllDependencies('A', graph);

    expect(deps).toHaveLength(0);
  });
});

describe('getAllDependents', () => {
  it('应该获取所有依赖于指定任务的任务', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
      createTask('C', ['B']),
    ];

    const graph = buildDependencyGraph(tasks);
    const dependents = getAllDependents('A', graph);

    expect(dependents).toContain('B');
    expect(dependents).toContain('C');
    expect(dependents).toHaveLength(2);
  });

  it('应该返回空数组如果没有被依赖', () => {
    const tasks = [
      createTask('A'),
      createTask('B', ['A']),
    ];

    const graph = buildDependencyGraph(tasks);
    const dependents = getAllDependents('B', graph);

    expect(dependents).toHaveLength(0);
  });
});
