/**
 * 依赖分析（DAG）
 */

import type { TaskDefinition } from '../types/task.js';
import { logger } from '../utils/logger.js';

export interface DependencyGraph {
  nodes: string[];
  edges: Map<string, string[]>;  // task -> depends_on
  reverseEdges: Map<string, string[]>;  // task -> depended_by
}

export interface TopologicalOrder {
  order: string[];
  levels: Map<string, number>;  // task -> level (0 = no dependencies)
}

/**
 * 构建依赖图
 */
export function buildDependencyGraph(tasks: TaskDefinition[]): DependencyGraph {
  const nodes = tasks.map((t) => t.id);
  const edges = new Map<string, string[]>();
  const reverseEdges = new Map<string, string[]>();

  // 初始化
  for (const node of nodes) {
    edges.set(node, []);
    reverseEdges.set(node, []);
  }

  // 构建边
  for (const task of tasks) {
    const dependsOn = task.context.depends_on || [];
    edges.set(task.id, dependsOn.filter((dep) => nodes.includes(dep)));

    for (const dep of dependsOn) {
      if (nodes.includes(dep)) {
        const reverse = reverseEdges.get(dep) || [];
        reverse.push(task.id);
        reverseEdges.set(dep, reverse);
      }
    }
  }

  return { nodes, edges, reverseEdges };
}

/**
 * 检测循环依赖
 */
export function detectCycles(graph: DependencyGraph): string[][] {
  const cycles: string[][] = [];
  const visited = new Set<string>();
  const recursionStack = new Set<string>();
  const path: string[] = [];

  function dfs(node: string): boolean {
    visited.add(node);
    recursionStack.add(node);
    path.push(node);

    const deps = graph.edges.get(node) || [];
    for (const dep of deps) {
      if (!visited.has(dep)) {
        if (dfs(dep)) {
          return true;
        }
      } else if (recursionStack.has(dep)) {
        // 找到循环
        const cycleStart = path.indexOf(dep);
        const cycle = path.slice(cycleStart);
        cycles.push(cycle);
        return true;
      }
    }

    path.pop();
    recursionStack.delete(node);
    return false;
  }

  for (const node of graph.nodes) {
    if (!visited.has(node)) {
      dfs(node);
    }
  }

  return cycles;
}

/**
 * 拓扑排序
 */
export function topologicalSort(graph: DependencyGraph): TopologicalOrder | null {
  // 检测循环
  const cycles = detectCycles(graph);
  if (cycles.length > 0) {
    logger.error('Circular dependencies detected:', cycles);
    return null;
  }

  const inDegree = new Map<string, number>();
  const levels = new Map<string, number>();

  // 计算入度
  for (const node of graph.nodes) {
    inDegree.set(node, 0);
  }

  for (const [_node, deps] of graph.edges) {
    for (const dep of deps) {
      inDegree.set(dep, (inDegree.get(dep) || 0) + 1);
    }
  }

  // BFS 拓扑排序
  const queue: string[] = [];
  const order: string[] = [];

  // 找出所有入度为 0 的节点
  for (const node of graph.nodes) {
    if ((inDegree.get(node) || 0) === 0) {
      queue.push(node);
      levels.set(node, 0);
    }
  }

  while (queue.length > 0) {
    const node = queue.shift()!;
    order.push(node);

    // 该节点的被依赖者
    const dependedBy = graph.reverseEdges.get(node) || [];
    for (const next of dependedBy) {
      const newDegree = (inDegree.get(next) || 1) - 1;
      inDegree.set(next, newDegree);

      if (newDegree === 0) {
        queue.push(next);
        // 层级 = 所有依赖中的最大层级 + 1
        const deps = graph.edges.get(next) || [];
        const maxDepLevel = Math.max(0, ...deps.map((d) => levels.get(d) || 0));
        levels.set(next, maxDepLevel + 1);
      }
    }
  }

  // 检查是否所有节点都被处理
  if (order.length !== graph.nodes.length) {
    logger.error('Topological sort failed: not all nodes processed');
    return null;
  }

  return { order, levels };
}

/**
 * 获取可并行执行的任务组
 */
export function getParallelGroups(
  tasks: TaskDefinition[]
): TaskDefinition[][] {
  const graph = buildDependencyGraph(tasks);
  const sortResult = topologicalSort(graph);

  if (!sortResult) {
    // 如果有循环依赖，返回所有任务作为单个组
    logger.warn('Cannot determine parallel groups due to circular dependencies');
    return [tasks];
  }

  const { levels } = sortResult;
  const groups: Map<number, TaskDefinition[]> = new Map();

  // 按层级分组
  for (const task of tasks) {
    const level = levels.get(task.id) || 0;
    if (!groups.has(level)) {
      groups.set(level, []);
    }
    groups.get(level)!.push(task);
  }

  // 转换为数组（按层级排序）
  const sortedLevels = Array.from(groups.keys()).sort((a, b) => a - b);
  return sortedLevels.map((level) => groups.get(level)!);
}

/**
 * 计算任务的合并顺序
 */
export function calculateMergeOrder(tasks: TaskDefinition[]): TaskDefinition[] {
  const graph = buildDependencyGraph(tasks);
  const sortResult = topologicalSort(graph);

  if (!sortResult) {
    // 按原顺序返回
    return tasks.map((task, index) => ({
      ...task,
      parallel_config: {
        ...task.parallel_config,
        merge_order: index,
      },
    }));
  }

  const { order } = sortResult;

  return tasks.map((task) => {
    const mergeOrder = order.indexOf(task.id);
    return {
      ...task,
      parallel_config: {
        ...task.parallel_config,
        merge_order: mergeOrder >= 0 ? mergeOrder : tasks.length,
      },
    };
  });
}

/**
 * 验证依赖关系是否有效
 */
export function validateDependencies(tasks: TaskDefinition[]): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const taskIds = new Set(tasks.map((t) => t.id));

  // 检查未知依赖
  for (const task of tasks) {
    for (const dep of task.context.depends_on) {
      if (!taskIds.has(dep)) {
        errors.push(`Task ${task.id} depends on unknown task: ${dep}`);
      }
    }
  }

  // 检查循环依赖
  const graph = buildDependencyGraph(tasks);
  const cycles = detectCycles(graph);
  for (const cycle of cycles) {
    errors.push(`Circular dependency detected: ${cycle.join(' -> ')}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * 获取任务的所有前置依赖（递归）
 */
export function getAllDependencies(
  taskId: string,
  graph: DependencyGraph
): string[] {
  const result = new Set<string>();
  const queue = [taskId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const deps = graph.edges.get(current) || [];

    for (const dep of deps) {
      if (!result.has(dep)) {
        result.add(dep);
        queue.push(dep);
      }
    }
  }

  return Array.from(result);
}

/**
 * 获取依赖于某任务的所有任务（递归）
 */
export function getAllDependents(
  taskId: string,
  graph: DependencyGraph
): string[] {
  const result = new Set<string>();
  const queue = [taskId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const dependents = graph.reverseEdges.get(current) || [];

    for (const dep of dependents) {
      if (!result.has(dep)) {
        result.add(dep);
        queue.push(dep);
      }
    }
  }

  return Array.from(result);
}

