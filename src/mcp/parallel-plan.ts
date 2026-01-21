/**
 * MCP Tool: parallel_plan
 * 分析复杂任务，生成并行执行计划
 */

import { generatePlan } from '../core/task-planner.js';
import { getRepoRoot, isGitRepo } from '../utils/git.js';
import { logger } from '../utils/logger.js';
import type { ParallelPlanInput, ParallelPlanOutput, MCPToolDefinition } from '../types/mcp.js';

export const parallelPlanToolDefinition: MCPToolDefinition = {
  name: 'parallel_plan',
  description: '分析复杂任务，生成并行执行计划。返回任务列表供用户确认后再启动执行。默认使用智能任务拆解（基于代码结构分析）。',
  inputSchema: {
    type: 'object',
    properties: {
      requirement: {
        type: 'string',
        description: '需要实现的需求描述',
      },
      project_root: {
        type: 'string',
        description: '项目根目录路径（必须是 git 仓库）',
      },
      max_tasks: {
        type: 'number',
        description: '最大任务数量（默认 5）',
      },
      prefer_agents: {
        type: 'array',
        items: { type: 'string', enum: ['codex', 'claude'] },
        description: '偏好的 Agent 列表',
      },
      use_smart_planner: {
        type: 'boolean',
        description: '是否使用智能任务拆解（基于代码结构分析，默认 true）',
      },
    },
    required: ['requirement', 'project_root'],
  },
};

export async function parallelPlan(input: ParallelPlanInput): Promise<ParallelPlanOutput> {
  const { requirement, project_root, max_tasks = 5, prefer_agents: rawPreferAgents, use_smart_planner = true } = input;

  logger.setContext({ component: 'parallel-plan' });
  logger.time('parallel-plan-total');

  // 解析 prefer_agents 参数（可能是 JSON 字符串或已解析的数组）
  let prefer_agents: ('codex' | 'claude')[] | undefined;
  if (typeof rawPreferAgents === 'string') {
    try {
      prefer_agents = JSON.parse(rawPreferAgents);
      logger.debug('Parsed prefer_agents from JSON string');
    } catch {
      logger.warn('Failed to parse prefer_agents, ignoring');
      prefer_agents = undefined;
    }
  } else if (Array.isArray(rawPreferAgents)) {
    prefer_agents = rawPreferAgents as ('codex' | 'claude')[];
  }

  logger.debug('parallelPlan called', {
    requirementLength: requirement?.length || 0,
    projectRoot: project_root,
    maxTasks: max_tasks,
    preferAgents: prefer_agents,
    useSmartPlanner: use_smart_planner,
  });

  // 输入验证
  if (!requirement || typeof requirement !== 'string' || requirement.trim().length === 0) {
    logger.error('Invalid requirement provided');
    throw new Error('requirement is required and must be a non-empty string');
  }

  if (!project_root || typeof project_root !== 'string') {
    logger.error('Invalid project_root provided');
    throw new Error('project_root is required and must be a valid path');
  }

  logger.info('Generating parallel execution plan...');

  // 使用指定的项目路径或当前目录
  const targetDir = project_root || process.cwd();

  // 检查是否在 git 仓库中
  logger.debug('Checking git repository...');
  if (!(await isGitRepo(targetDir))) {
    logger.error(`Not a git repository: ${targetDir}`);
    throw new Error(`Not a git repository: ${targetDir}. Please ensure the project_root is a git repository.`);
  }

  // 获取项目根目录
  const projectRoot = await getRepoRoot({ cwd: targetDir });
  logger.debug(`Project root resolved: ${projectRoot}`);

  // 生成计划
  logger.time('generate-plan');
  const plan = await generatePlan(requirement, {
    maxTasks: max_tasks,
    preferAgents: prefer_agents as ('codex' | 'claude')[] | undefined,
    projectRoot,
    useSmartPlanner: use_smart_planner,
  });
  logger.timeEnd('generate-plan');

  logger.success(`Plan generated with ${plan.tasks.length} tasks`);
  logger.debug('Plan details', {
    taskIds: plan.tasks.map(t => t.id),
    taskTitles: plan.tasks.map(t => t.title),
  });

  logger.timeEnd('parallel-plan-total');
  logger.clearContext();

  return {
    ...plan,
    // 添加额外信息
    session_id: `parallel-${Date.now()}`,
  };
}

