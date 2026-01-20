/**
 * Agent 智能分配
 */

import type { TaskDefinition, AgentType, TaskType } from '../types/task.js';
import { logger } from '../utils/logger.js';

export interface AgentPreference {
  codex: number;   // Codex 偏好分数 0-100
  claude: number;  // Claude 偏好分数 0-100
}

export interface AssignmentStrategy {
  name: string;
  description: string;
  assign: (task: TaskDefinition, context: AssignmentContext) => AgentType;
}

export interface AssignmentContext {
  totalTasks: number;
  codexAssigned: number;
  claudeAssigned: number;
  preferredAgents?: AgentType[];
  hasSelfTask: boolean;
}

/**
 * 根据任务类型获取 Agent 偏好
 */
function getTaskTypePreference(taskType: TaskType): AgentPreference {
  const preferences: Record<TaskType, AgentPreference> = {
    feature: { codex: 70, claude: 80 },      // Claude 更适合复杂功能
    bugfix: { codex: 60, claude: 85 },       // Claude 更擅长调试推理
    refactor: { codex: 75, claude: 70 },     // Codex 擅长代码重构
    test: { codex: 80, claude: 65 },         // Codex 擅长生成测试
    docs: { codex: 50, claude: 90 },         // Claude 更擅长文档
  };

  return preferences[taskType] || { codex: 50, claude: 50 };
}

/**
 * 根据任务描述分析 Agent 偏好
 */
function analyzeDescriptionPreference(description: string): AgentPreference {
  const codexKeywords = [
    'generate', 'create', 'implement', 'boilerplate',
    'template', 'scaffold', 'CRUD', 'API', 'endpoint',
    'test case', 'unit test', 'mock',
  ];

  const claudeKeywords = [
    'complex', 'architecture', 'design', 'refactor',
    'optimize', 'security', 'debug', 'analyze',
    'integration', 'migration', 'review',
  ];

  const lowerDesc = description.toLowerCase();

  let codexScore = 50;
  let claudeScore = 50;

  for (const keyword of codexKeywords) {
    if (lowerDesc.includes(keyword.toLowerCase())) {
      codexScore += 5;
    }
  }

  for (const keyword of claudeKeywords) {
    if (lowerDesc.includes(keyword.toLowerCase())) {
      claudeScore += 5;
    }
  }

  // 归一化到 0-100
  const total = codexScore + claudeScore;
  return {
    codex: Math.round((codexScore / total) * 100),
    claude: Math.round((claudeScore / total) * 100),
  };
}

/**
 * 负载均衡策略
 */
function balanceAssignment(context: AssignmentContext): AgentType {
  const { codexAssigned, claudeAssigned, hasSelfTask } = context;

  // 如果还没有 self task，优先分配给 claude（当前会话）
  if (!hasSelfTask) {
    return 'claude';
  }

  // 负载均衡
  if (codexAssigned <= claudeAssigned) {
    return 'codex';
  }
  return 'claude';
}

/**
 * 综合评估并分配 Agent
 */
export function assignAgent(
  task: TaskDefinition,
  context: AssignmentContext
): AgentType {
  // 如果用户指定了偏好
  if (context.preferredAgents && context.preferredAgents.length > 0) {
    // 轮流分配
    const totalAssigned = context.codexAssigned + context.claudeAssigned;
    const preferredIndex = totalAssigned % context.preferredAgents.length;
    return context.preferredAgents[preferredIndex];
  }

  // 获取任务类型偏好
  const typePreference = getTaskTypePreference(task.meta.type);

  // 获取描述偏好
  const descPreference = analyzeDescriptionPreference(
    task.description + ' ' + task.context.requirements.join(' ')
  );

  // 综合评分（类型权重 60%，描述权重 40%）
  const codexScore = typePreference.codex * 0.6 + descPreference.codex * 0.4;
  const claudeScore = typePreference.claude * 0.6 + descPreference.claude * 0.4;

  // 考虑负载均衡（20% 权重）
  const balanceAgent = balanceAssignment(context);
  const balanceBonus = 10;

  const finalCodexScore = codexScore + (balanceAgent === 'codex' ? balanceBonus : 0);
  const finalClaudeScore = claudeScore + (balanceAgent === 'claude' ? balanceBonus : 0);

  const assigned = finalCodexScore > finalClaudeScore ? 'codex' : 'claude';

  logger.debug(
    `Agent assignment for ${task.id}: codex=${finalCodexScore.toFixed(1)}, claude=${finalClaudeScore.toFixed(1)} -> ${assigned}`
  );

  return assigned;
}

/**
 * 批量分配 Agent
 */
export function assignAgentsToTasks(
  tasks: TaskDefinition[],
  options: {
    preferredAgents?: AgentType[];
    selfTaskIndex?: number;  // 指定哪个任务由当前 Claude Code 执行
  } = {}
): TaskDefinition[] {
  const { preferredAgents, selfTaskIndex } = options;

  const context: AssignmentContext = {
    totalTasks: tasks.length,
    codexAssigned: 0,
    claudeAssigned: 0,
    preferredAgents,
    hasSelfTask: false,
  };

  return tasks.map((task, index) => {
    // 如果指定了 self task
    if (selfTaskIndex !== undefined && index === selfTaskIndex) {
      context.hasSelfTask = true;
      context.claudeAssigned++;
      return {
        ...task,
        meta: {
          ...task.meta,
          assigned_agent: 'claude' as AgentType,
          is_self: true,
        },
      };
    }

    // 分配 Agent
    const agent = assignAgent(task, context);

    if (agent === 'codex') {
      context.codexAssigned++;
    } else {
      context.claudeAssigned++;
    }

    return {
      ...task,
      meta: {
        ...task.meta,
        assigned_agent: agent,
        is_self: false,
      },
    };
  });
}

/**
 * 获取任务类型的"兜底适合度"分数
 * 主 Claude Code 应该承担轻量/收尾任务，而非主力开发任务
 */
function getSelfTaskTypeScore(taskType: TaskType): number {
  const scores: Record<TaskType, number> = {
    docs: 100,      // 文档最适合作为兜底任务
    test: 85,       // 测试/验收适合收尾
    refactor: 60,   // 重构中等
    bugfix: 40,     // 修 bug 偏主力
    feature: 20,    // 新功能是主力任务，不适合
  };
  return scores[taskType] || 50;
}

/**
 * 评估任务的轻量程度
 * 返回 0-100 分数，分数越高越轻量
 */
function evaluateTaskLightweight(task: TaskDefinition): number {
  let score = 50; // 基础分

  // 关联文件数量：文件越少越轻量
  const focusPathsCount = task.context.focus_paths?.length || 0;
  if (focusPathsCount === 0) {
    score += 20; // 无具体文件，可能是协调类任务
  } else if (focusPathsCount <= 3) {
    score += 15;
  } else if (focusPathsCount <= 5) {
    score += 5;
  } else {
    score -= 10; // 文件多，工作量大
  }

  // 需求数量：需求越少越轻量
  const requirementsCount = task.context.requirements?.length || 0;
  if (requirementsCount <= 1) {
    score += 10;
  } else if (requirementsCount > 3) {
    score -= 10;
  }

  // 描述长度：描述越短可能越简单
  const descLength = task.description?.length || 0;
  if (descLength < 50) {
    score += 5;
  } else if (descLength > 200) {
    score -= 5;
  }

  return Math.max(0, Math.min(100, score));
}

/**
 * 选择建议的 self task（当前 Claude Code 执行的任务）
 *
 * 策略：主 Claude Code 应该分配兜底/轻量任务，不负责主力开发任务
 * - 优先选择有依赖的收尾任务（如集成测试、文档整理）
 * - 次选轻量级任务（文件少、范围小）
 * - 任务类型优先级：docs > test > refactor > bugfix > feature
 */
export function selectSelfTask(tasks: TaskDefinition[]): number {
  if (tasks.length === 0) return -1;
  if (tasks.length === 1) return 0;

  let bestIndex = tasks.length - 1; // 默认最后一个（通常是收尾任务）
  let bestScore = -Infinity;

  tasks.forEach((task, index) => {
    // 1. 任务类型分数（兜底适合度）
    const typeScore = getSelfTaskTypeScore(task.meta.type);

    // 2. 轻量程度分数
    const lightweightScore = evaluateTaskLightweight(task);

    // 3. 依赖奖励：有依赖说明是收尾任务，更适合主 Claude Code
    const dependencyCount = task.context.depends_on?.length || 0;
    const dependencyBonus = dependencyCount * 15; // 每个依赖加 15 分

    // 4. 合并顺序奖励：合并顺序靠后的任务更适合作为收尾
    const mergeOrder = task.parallel_config?.merge_order || index;
    const mergeOrderBonus = mergeOrder * 5;

    // 综合评分
    // 类型权重 40%，轻量度 30%，依赖奖励 20%，合并顺序 10%
    const finalScore =
      typeScore * 0.4 +
      lightweightScore * 0.3 +
      dependencyBonus * 0.2 +
      mergeOrderBonus * 0.1;

    logger.debug(
      `Self task evaluation for ${task.id}: type=${typeScore}, lightweight=${lightweightScore}, deps=${dependencyBonus}, merge=${mergeOrderBonus} -> final=${finalScore.toFixed(1)}`
    );

    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestIndex = index;
    }
  });

  logger.info(`Selected self task: ${tasks[bestIndex]?.id} (score: ${bestScore.toFixed(1)})`);
  return bestIndex;
}

