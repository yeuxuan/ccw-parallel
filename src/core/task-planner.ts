/**
 * 任务拆解（生成执行计划）
 */

import path from 'path';
import fs from 'fs/promises';
import Handlebars from 'handlebars';
import { createTaskDefinition, generateTaskId } from './task-schema.js';
import { assignAgentsToTasks, selectSelfTask } from './agent-assigner.js';
import { calculateMergeOrder, validateDependencies } from './dependency-analyzer.js';
import { generateWorktreeConfig } from '../worktree/manager.js';
import { smartExtractTasks } from './smart-task-planner.js';
import { logger } from '../utils/logger.js';
import type { TaskDefinition, TaskType, AgentType, PlanResult } from '../types/index.js';

export interface PlanOptions {
  maxTasks?: number;
  preferAgents?: AgentType[];
  projectRoot?: string;
  worktreeBasePath?: string;
  useSmartPlanner?: boolean; // 是否使用智能任务拆解
}

export interface TaskInput {
  title: string;
  description?: string;
  type?: TaskType;
  requirements?: string[];
  focusPaths?: string[];
  acceptance?: string[];
  dependsOn?: string[];
}

/**
 * 从自然语言需求中提取任务
 */
export function extractTasksFromRequirement(
  requirement: string,
  maxTasks = 5
): TaskInput[] {
  // 这是一个简化的实现
  // 在实际场景中，这里应该调用 LLM 来分析需求并拆解任务

  const tasks: TaskInput[] = [];

  // 简单的关键词匹配来识别可能的任务
  const patterns = [
    { keywords: ['登录', 'login', 'signin'], title: '用户登录功能' },
    { keywords: ['注册', 'register', 'signup'], title: '用户注册功能' },
    { keywords: ['JWT', 'token', '令牌'], title: 'JWT 认证基础设施' },
    { keywords: ['OAuth', 'OAuth2', '第三方登录'], title: 'OAuth2 集成' },
    { keywords: ['密码', 'password', '加密'], title: '密码安全处理' },
    { keywords: ['权限', 'permission', 'RBAC'], title: '权限控制系统' },
    { keywords: ['验证', 'validation', '校验'], title: '输入验证' },
    { keywords: ['数据库', 'database', 'DB'], title: '数据库模型设计' },
    { keywords: ['API', '接口', 'endpoint'], title: 'API 接口实现' },
    { keywords: ['测试', 'test', '单元测试'], title: '测试用例编写', type: 'test' as TaskType },
  ];

  const lowerReq = requirement.toLowerCase();

  for (const pattern of patterns) {
    if (tasks.length >= maxTasks) break;

    for (const keyword of pattern.keywords) {
      if (lowerReq.includes(keyword.toLowerCase())) {
        // 检查是否已添加类似任务
        const exists = tasks.some((t) =>
          t.title.toLowerCase().includes(keyword.toLowerCase())
        );

        if (!exists) {
          tasks.push({
            title: pattern.title,
            type: pattern.type || 'feature',
            requirements: [requirement],
          });
        }
        break;
      }
    }
  }

  // 如果没有匹配到任何任务，创建一个通用任务
  if (tasks.length === 0) {
    tasks.push({
      title: '实现核心功能',
      type: 'feature',
      requirements: [requirement],
    });
  }

  return tasks;
}

/**
 * 从任务输入创建完整的任务定义列表
 */
export function createTasksFromInputs(
  inputs: TaskInput[],
  options: PlanOptions = {}
): TaskDefinition[] {
  const { projectRoot = process.cwd(), worktreeBasePath } = options;

  const tasks = inputs.map((input, index) => {
    const id = generateTaskId(index + 1);
    const taskType = input.type || 'feature';
    const worktreeConfig = generateWorktreeConfig({
      taskId: id,
      title: input.title,
      type: taskType,
      projectRoot,
      basePath: worktreeBasePath,
    });

    return createTaskDefinition(id, input.title, {
      description: input.description || '',
      meta: {
        type: taskType,
        assigned_agent: 'claude',  // 稍后会被 assignAgentsToTasks 覆盖
        is_self: false,
      },
      context: {
        requirements: input.requirements || [],
        focus_paths: input.focusPaths || [],
        acceptance: input.acceptance || [],
        depends_on: input.dependsOn || [],
      },
      parallel_config: worktreeConfig,
    });
  });

  return tasks;
}

/**
 * 生成完整的执行计划
 */
export async function generatePlan(
  requirement: string,
  options: PlanOptions = {}
): Promise<PlanResult> {
  const { maxTasks = 5, preferAgents, useSmartPlanner = true, projectRoot = process.cwd() } = options;

  logger.setContext({ component: 'task-planner' });
  logger.time('generate-plan-total');
  logger.header('Generating Execution Plan');
  logger.info(`Requirement: ${requirement}`);
  logger.debug('generatePlan called', {
    requirementLength: requirement.length,
    maxTasks,
    preferAgents,
    projectRoot,
    useSmartPlanner,
  });

  // 1. 提取任务 - 使用智能拆解或传统方法
  logger.time('extract-tasks');
  let taskInputs: TaskInput[];

  if (useSmartPlanner) {
    logger.info('Using smart task planner (code structure analysis)...');
    try {
      const smartTasks = await smartExtractTasks(requirement, projectRoot, maxTasks);
      taskInputs = smartTasks;
      logger.success(`Smart planner extracted ${taskInputs.length} tasks`);
    } catch (error) {
      logger.warn('Smart planner failed, falling back to keyword matching:', error);
      taskInputs = extractTasksFromRequirement(requirement, maxTasks);
    }
  } else {
    logger.info('Using keyword-based task extraction...');
    taskInputs = extractTasksFromRequirement(requirement, maxTasks);
  }

  logger.timeEnd('extract-tasks');
  logger.info(`Extracted ${taskInputs.length} tasks`);
  logger.debug('Extracted tasks', { taskTitles: taskInputs.map(t => t.title) });

  // 2. 创建任务定义
  let tasks = createTasksFromInputs(taskInputs, options);

  // 3. 验证依赖关系
  const validation = validateDependencies(tasks);
  if (!validation.valid) {
    logger.warn('Dependency validation warnings:', validation.errors);
  }

  // 4. 计算合并顺序
  tasks = calculateMergeOrder(tasks);

  // 5. 选择 self task
  const selfTaskIndex = selectSelfTask(tasks);

  // 6. 分配 Agent
  tasks = assignAgentsToTasks(tasks, {
    preferredAgents: preferAgents,
    selfTaskIndex,
  });

  // 7. 生成会话 ID
  const sessionId = `parallel-${Date.now()}`;

  logger.separator();
  logger.info('Plan generated:');
  for (const task of tasks) {
    const selfMark = task.meta.is_self ? ' (self)' : '';
    logger.task(task.id, 'pending', `${task.title} → ${task.meta.assigned_agent}${selfMark}`);
  }

  logger.timeEnd('generate-plan-total');
  logger.debug('generatePlan completed', {
    sessionId,
    taskCount: tasks.length,
    selfTaskId: tasks[selfTaskIndex]?.id,
  });
  logger.clearContext();

  return {
    session_id: sessionId,
    requirement,
    tasks,
    estimated_total: tasks.length,
    suggested_self_task: tasks[selfTaskIndex]?.id,
  };
}

/**
 * 从 JSON 文件加载计划
 */
export async function loadPlanFromFile(filePath: string): Promise<PlanResult> {
  const content = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(content) as PlanResult;
}

/**
 * 保存计划到 JSON 文件
 */
export async function savePlanToFile(
  plan: PlanResult,
  filePath: string
): Promise<void> {
  // 确保目录存在
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(plan, null, 2));
  logger.info(`Plan saved to: ${filePath}`);
}

/**
 * 生成任务提示词文件
 */
export async function generateTaskPromptFile(
  task: TaskDefinition,
  templatePath?: string
): Promise<string> {
  logger.debug(`Generating prompt file for task ${task.id}`, {
    worktreePath: task.parallel_config.worktree_path,
    hasCustomTemplate: !!templatePath,
  });
  const defaultTemplate = `# Task: {{title}}

## Task ID
{{id}}

## Description
{{description}}

## Requirements
{{#each context.requirements}}
- {{this}}
{{/each}}

## Focus Paths
{{#each context.focus_paths}}
- {{this}}
{{/each}}

## Acceptance Criteria
{{#each context.acceptance}}
- [ ] {{this}}
{{/each}}

## Dependencies
{{#if context.depends_on.length}}
This task depends on:
{{#each context.depends_on}}
- {{this}}
{{/each}}
{{else}}
No dependencies.
{{/if}}

---

## Instructions

Please implement this task following the requirements above.
After completion, run any relevant tests and ensure all acceptance criteria are met.

**IMPORTANT: Do NOT manually commit. The done command will handle committing automatically.**

When finished, just run:
\`\`\`bash
ccw-parallel done {{id}}
\`\`\`

This will automatically:
1. Clean up temporary files (TASK_PROMPT.md, _run_agent.bat)
2. Stage and commit your changes
3. Mark the task as completed
`;

  let template = defaultTemplate;

  if (templatePath) {
    try {
      template = await fs.readFile(templatePath, 'utf-8');
    } catch {
      logger.warn(`Template not found: ${templatePath}, using default`);
    }
  }

  const compile = Handlebars.compile(template);
  const content = compile(task);

  // 保存到 worktree 目录
  const promptPath = path.join(task.parallel_config.worktree_path, 'TASK_PROMPT.md');
  await fs.writeFile(promptPath, content);
  logger.trace(`Prompt file created: ${promptPath}`);

  return promptPath;
}

/**
 * 为所有任务生成提示词文件
 */
export async function generateAllTaskPrompts(
  tasks: TaskDefinition[],
  templatePath?: string
): Promise<Map<string, string>> {
  const results = new Map<string, string>();

  logger.time('generate-all-prompts');
  logger.debug(`Generating prompt files for ${tasks.length} tasks`);

  for (const task of tasks) {
    const promptPath = await generateTaskPromptFile(task, templatePath);
    results.set(task.id, promptPath);
  }

  logger.timeEnd('generate-all-prompts');
  logger.debug(`Generated ${results.size} prompt files`);

  return results;
}

