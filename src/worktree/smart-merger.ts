/**
 * 智能合并策略 - 基于冲突预测优化合并顺序
 */

import { predictConflicts } from './conflict-resolver.js';
import { buildDependencyGraph, topologicalSort } from '../core/dependency-analyzer.js';
import { logger } from '../utils/logger.js';
import type { SessionTask, TaskDefinition } from '../types/index.js';

export interface ConflictMatrix {
  // task_id -> [conflicting_task_ids]
  conflicts: Map<string, Set<string>>;
  // task_id -> number of total conflicts
  conflictCounts: Map<string, number>;
}

export interface MergeOrderResult {
  order: string[];
  strategy: 'dependency' | 'conflict-optimized' | 'hybrid';
  conflictMatrix: ConflictMatrix;
  estimatedConflicts: number;
}

/**
 * 构建冲突矩阵
 * 预测所有任务分支之间的冲突
 */
export async function buildConflictMatrix(
  tasks: SessionTask[],
  _baseBranch: string,
  projectRoot: string
): Promise<ConflictMatrix> {
  logger.debug('Building conflict matrix...', { taskCount: tasks.length });
  logger.time('build-conflict-matrix');

  const conflicts = new Map<string, Set<string>>();
  const conflictCounts = new Map<string, number>();

  // 初始化
  for (const task of tasks) {
    conflicts.set(task.id, new Set());
    conflictCounts.set(task.id, 0);
  }

  // 预测每对分支之间的冲突
  for (let i = 0; i < tasks.length; i++) {
    for (let j = i + 1; j < tasks.length; j++) {
      const task1 = tasks[i];
      const task2 = tasks[j];

      try {
        // 预测 task1 和 task2 之间的冲突
        const conflictFiles = await predictConflicts(
          task1.branch_name,
          task2.branch_name,
          projectRoot
        );

        if (conflictFiles.length > 0) {
          logger.debug(`Predicted ${conflictFiles.length} conflicts between ${task1.id} and ${task2.id}`, {
            files: conflictFiles,
          });

          // 记录冲突关系（双向）
          conflicts.get(task1.id)!.add(task2.id);
          conflicts.get(task2.id)!.add(task1.id);

          // 更新冲突计数
          conflictCounts.set(task1.id, (conflictCounts.get(task1.id) || 0) + conflictFiles.length);
          conflictCounts.set(task2.id, (conflictCounts.get(task2.id) || 0) + conflictFiles.length);
        }
      } catch (error) {
        logger.warn(`Failed to predict conflicts between ${task1.id} and ${task2.id}:`, error);
      }
    }
  }

  logger.timeEnd('build-conflict-matrix');
  logger.debug('Conflict matrix built', {
    totalPairs: (tasks.length * (tasks.length - 1)) / 2,
    conflictingPairs: Array.from(conflicts.values()).filter(s => s.size > 0).length,
  });

  return { conflicts, conflictCounts };
}

/**
 * 计算与已合并分支的冲突数
 */
function calculateConflictScore(
  taskId: string,
  mergedTasks: Set<string>,
  conflictMatrix: ConflictMatrix
): number {
  const taskConflicts = conflictMatrix.conflicts.get(taskId);
  if (!taskConflicts) return 0;

  // 计算与已合并任务的冲突数
  let score = 0;
  for (const conflictingTask of taskConflicts) {
    if (mergedTasks.has(conflictingTask)) {
      score += 1;
    }
  }

  return score;
}

/**
 * 使用贪心算法优化合并顺序
 * 策略：在满足依赖关系的前提下，每次选择与已合并分支冲突最少的任务
 */
export function optimizeMergeOrder(
  tasks: TaskDefinition[],
  conflictMatrix: ConflictMatrix
): string[] {
  logger.debug('Optimizing merge order using greedy algorithm');
  logger.time('optimize-merge-order');

  // 1. 构建依赖图并进行拓扑排序
  const graph = buildDependencyGraph(tasks);
  const topoResult = topologicalSort(graph);

  if (!topoResult) {
    logger.warn('Failed to perform topological sort, using original order');
    logger.timeEnd('optimize-merge-order');
    return tasks.map(t => t.id);
  }

  const { levels } = topoResult;

  // 2. 按层级分组
  const levelGroups = new Map<number, string[]>();
  for (const task of tasks) {
    const level = levels.get(task.id) || 0;
    if (!levelGroups.has(level)) {
      levelGroups.set(level, []);
    }
    levelGroups.get(level)!.push(task.id);
  }

  // 3. 对每个层级内的任务，根据冲突情况排序
  const optimizedOrder: string[] = [];
  const mergedTasks = new Set<string>();

  const sortedLevels = Array.from(levelGroups.keys()).sort((a, b) => a - b);

  for (const level of sortedLevels) {
    const levelTasks = levelGroups.get(level)!;

    if (levelTasks.length === 1) {
      // 只有一个任务，直接添加
      optimizedOrder.push(levelTasks[0]);
      mergedTasks.add(levelTasks[0]);
    } else {
      // 多个任务，使用贪心策略排序
      const remaining = new Set(levelTasks);

      while (remaining.size > 0) {
        // 找到与已合并任务冲突最少的任务
        let minConflictTask = '';
        let minConflictScore = Infinity;

        for (const taskId of remaining) {
          const conflictScore = calculateConflictScore(taskId, mergedTasks, conflictMatrix);

          // 如果冲突相同，优先选择总冲突数少的任务
          if (conflictScore < minConflictScore) {
            minConflictScore = conflictScore;
            minConflictTask = taskId;
          } else if (conflictScore === minConflictScore) {
            const totalConflicts1 = conflictMatrix.conflictCounts.get(taskId) || 0;
            const totalConflicts2 = conflictMatrix.conflictCounts.get(minConflictTask) || 0;
            if (totalConflicts1 < totalConflicts2) {
              minConflictTask = taskId;
            }
          }
        }

        optimizedOrder.push(minConflictTask);
        mergedTasks.add(minConflictTask);
        remaining.delete(minConflictTask);

        logger.trace(`Selected ${minConflictTask} with conflict score: ${minConflictScore}`);
      }
    }
  }

  logger.timeEnd('optimize-merge-order');
  logger.debug('Merge order optimized', {
    originalOrder: tasks.map(t => t.id),
    optimizedOrder,
  });

  return optimizedOrder;
}

/**
 * 估算按给定顺序合并的总冲突数
 */
export function estimateTotalConflicts(
  order: string[],
  conflictMatrix: ConflictMatrix
): number {
  let totalConflicts = 0;
  const merged = new Set<string>();

  for (const taskId of order) {
    const conflicts = conflictMatrix.conflicts.get(taskId);
    if (conflicts) {
      for (const conflictingTask of conflicts) {
        if (merged.has(conflictingTask)) {
          totalConflicts += 1;
        }
      }
    }
    merged.add(taskId);
  }

  return totalConflicts;
}

/**
 * 计算智能合并顺序
 * 返回优化后的合并顺序和策略信息
 */
export async function calculateSmartMergeOrder(
  tasks: TaskDefinition[],
  completedTasks: SessionTask[],
  baseBranch: string,
  projectRoot: string
): Promise<MergeOrderResult> {
  logger.header('Calculating Smart Merge Order');
  logger.time('calculate-smart-merge-order');

  // 1. 构建冲突矩阵
  const conflictMatrix = await buildConflictMatrix(completedTasks, baseBranch, projectRoot);

  // 2. 检查是否有冲突
  const hasConflicts = Array.from(conflictMatrix.conflicts.values()).some(s => s.size > 0);

  if (!hasConflicts) {
    logger.info('No conflicts detected, using dependency-based order');
    const order = tasks.map(t => t.id);
    logger.timeEnd('calculate-smart-merge-order');
    return {
      order,
      strategy: 'dependency',
      conflictMatrix,
      estimatedConflicts: 0,
    };
  }

  // 3. 优化合并顺序
  const optimizedOrder = optimizeMergeOrder(tasks, conflictMatrix);

  // 4. 估算冲突数
  const estimatedConflicts = estimateTotalConflicts(optimizedOrder, conflictMatrix);

  logger.separator();
  logger.info('Smart merge order calculated:');
  for (let i = 0; i < optimizedOrder.length; i++) {
    const taskId = optimizedOrder[i];
    const conflicts = conflictMatrix.conflictCounts.get(taskId) || 0;
    logger.info(`  ${i + 1}. ${taskId} (${conflicts} potential conflicts)`);
  }
  logger.info(`\nEstimated total conflicts: ${estimatedConflicts}`);

  logger.timeEnd('calculate-smart-merge-order');

  return {
    order: optimizedOrder,
    strategy: 'conflict-optimized',
    conflictMatrix,
    estimatedConflicts,
  };
}

/**
 * 对任务应用智能合并顺序
 * 返回重新排序后的任务列表
 */
export function applySmartMergeOrder(
  tasks: SessionTask[],
  order: string[]
): SessionTask[] {
  const taskMap = new Map(tasks.map(t => [t.id, t]));
  const orderedTasks: SessionTask[] = [];

  for (const taskId of order) {
    const task = taskMap.get(taskId);
    if (task) {
      orderedTasks.push(task);
    }
  }

  // 添加任何不在顺序中的任务（理论上不应该发生）
  for (const task of tasks) {
    if (!order.includes(task.id)) {
      logger.warn(`Task ${task.id} not in merge order, appending to end`);
      orderedTasks.push(task);
    }
  }

  return orderedTasks;
}
