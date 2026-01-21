/**
 * 智能任务拆解 - 基于代码结构分析
 */

import path from 'path';
import fs from 'fs/promises';
import { runCommand, getGitPath } from '../utils/shell.js';
import { logger } from '../utils/logger.js';
import type { TaskInput } from './task-planner.js';
import type { TaskType } from '../types/index.js';

export interface ModuleInfo {
  name: string;
  path: string;
  files: string[];
  relatedKeywords: string[];
}

export interface FileCluster {
  module: string;
  files: string[];
  cohesion: number; // 0-1, 内聚度
}

export interface TaskSuggestion extends TaskInput {
  confidence: number; // 0-1, 置信度
  relatedFiles: string[];
  reasoning: string;
}

/**
 * 分析项目目录结构，识别主要模块
 * 支持多种常见项目结构：src, lib, app, packages 等
 */
export async function analyzeProjectStructure(projectRoot: string): Promise<ModuleInfo[]> {
  logger.debug('Analyzing project structure...', { projectRoot });
  logger.time('analyze-structure');

  const modules: ModuleInfo[] = [];

  // 常见的源代码目录（按优先级排序）
  const commonSourceDirs = ['src', 'lib', 'app', 'packages', 'modules', 'core'];

  try {
    let sourceDir: string | null = null;

    // 查找存在的源代码目录
    for (const dir of commonSourceDirs) {
      const dirPath = path.join(projectRoot, dir);
      const exists = await fs.stat(dirPath).then(() => true).catch(() => false);
      if (exists) {
        sourceDir = dirPath;
        logger.debug(`Found source directory: ${dir}`);
        break;
      }
    }

    if (!sourceDir) {
      // 如果没有找到标准目录，尝试直接分析项目根目录
      logger.debug('No standard source directory found, analyzing project root');
      sourceDir = projectRoot;
    }

    // 读取源目录下的子目录
    const entries = await fs.readdir(sourceDir, { withFileTypes: true });

    for (const entry of entries) {
      // 跳过隐藏目录和常见非模块目录
      if (entry.name.startsWith('.') ||
          entry.name === 'node_modules' ||
          entry.name === 'dist' ||
          entry.name === 'build' ||
          entry.name === '__pycache__' ||
          entry.name === 'target' ||
          entry.name === 'vendor') {
        continue;
      }

      if (entry.isDirectory()) {
        const modulePath = path.join(sourceDir, entry.name);
        const files = await getAllFiles(modulePath);

        // 只添加包含代码文件的目录
        if (files.length > 0) {
          modules.push({
            name: entry.name,
            path: modulePath,
            files: files.map(f => path.relative(projectRoot, f)),
            relatedKeywords: inferKeywords(entry.name),
          });
        }
      }
    }

    logger.debug(`Found ${modules.length} modules`, {
      modules: modules.map(m => m.name),
    });
  } catch (error) {
    logger.warn('Failed to analyze project structure:', error);
  }

  logger.timeEnd('analyze-structure');
  return modules;
}

/**
 * 递归获取目录下的所有文件
 */
async function getAllFiles(dir: string): Promise<string[]> {
  const files: string[] = [];

  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
        const subFiles = await getAllFiles(fullPath);
        files.push(...subFiles);
      } else if (entry.isFile() && /\.(ts|js|tsx|jsx|py|go|rs)$/.test(entry.name)) {
        files.push(fullPath);
      }
    }
  } catch (error) {
    // 忽略无法访问的目录
  }

  return files;
}

/**
 * 从模块名推断相关关键词
 */
function inferKeywords(moduleName: string): string[] {
  const keywords: string[] = [moduleName];

  // 常见模块名模式
  const patterns: Record<string, string[]> = {
    auth: ['login', 'register', 'authentication', 'signin', 'signup', 'JWT', 'token', '认证', '登录', '注册'],
    api: ['endpoint', 'route', 'controller', 'API', '接口', '路由'],
    db: ['database', 'model', 'schema', 'migration', '数据库', '模型'],
    models: ['database', 'schema', 'entity', '模型', '实体'],
    utils: ['helper', 'utility', '工具', '辅助'],
    services: ['business logic', 'service', '业务逻辑', '服务'],
    middleware: ['middleware', 'interceptor', '中间件', '拦截器'],
    routes: ['routing', 'endpoint', '路由', '端点'],
    controllers: ['controller', 'handler', '控制器', '处理器'],
    views: ['template', 'UI', 'view', '视图', '模板'],
    components: ['component', 'widget', '组件'],
    config: ['configuration', 'settings', '配置', '设置'],
    test: ['testing', 'spec', '测试', '单元测试'],
    types: ['type', 'interface', 'typedef', '类型', '接口'],
  };

  const lowerName = moduleName.toLowerCase();
  for (const [key, values] of Object.entries(patterns)) {
    if (lowerName.includes(key) || key.includes(lowerName)) {
      keywords.push(...values);
      break;
    }
  }

  return keywords;
}

/**
 * 基于 git 历史分析文件关联性
 * 经常一起修改的文件可能属于同一个功能模块
 */
export async function analyzeFileCooccurrence(
  projectRoot: string
): Promise<Map<string, Set<string>>> {
  logger.debug('Analyzing file co-occurrence from git history...');
  logger.time('analyze-cooccurrence');

  const cooccurrence = new Map<string, Set<string>>();

  try {
    // 获取最近 100 次提交涉及的文件
    const gitCmd = await getGitPath();
    const result = await runCommand(
      `"${gitCmd}" log --pretty=format: --name-only -100`,
      { cwd: projectRoot, silent: true }
    );

    const commits = result.stdout.split('\n\n').filter(Boolean);

    for (const commit of commits) {
      const files = commit.split('\n').filter(Boolean);

      // 记录共同出现的文件
      for (let i = 0; i < files.length; i++) {
        for (let j = i + 1; j < files.length; j++) {
          const file1 = files[i];
          const file2 = files[j];

          if (!cooccurrence.has(file1)) {
            cooccurrence.set(file1, new Set());
          }
          if (!cooccurrence.has(file2)) {
            cooccurrence.set(file2, new Set());
          }

          cooccurrence.get(file1)!.add(file2);
          cooccurrence.get(file2)!.add(file1);
        }
      }
    }

    logger.debug(`Analyzed ${commits.length} commits`, {
      uniqueFiles: cooccurrence.size,
    });
  } catch (error) {
    logger.warn('Failed to analyze git history:', error);
  }

  logger.timeEnd('analyze-cooccurrence');
  return cooccurrence;
}

/**
 * 智能任务拆解 - 结合需求和代码结构
 */
export async function smartExtractTasks(
  requirement: string,
  projectRoot: string,
  maxTasks = 5
): Promise<TaskSuggestion[]> {
  logger.header('Smart Task Extraction');
  logger.time('smart-extract-tasks');
  logger.info(`Requirement: ${requirement}`);

  const tasks: TaskSuggestion[] = [];

  // 1. 分析项目结构
  const modules = await analyzeProjectStructure(projectRoot);

  // 2. 识别需求中的关键词
  const requirementLower = requirement.toLowerCase();
  const requirementKeywords = extractKeywords(requirement);

  logger.debug('Extracted keywords from requirement:', requirementKeywords);

  // 3. 第一轮：收集匹配的模块和它们的依赖模块名
  interface ModuleMatch {
    module: ModuleInfo;
    matchedKeywords: string[];
    relevanceScore: number;
    dependentModuleNames: string[]; // 依赖的模块名（非任务ID）
  }
  const moduleMatches: ModuleMatch[] = [];

  for (const module of modules) {
    // 计算模块与需求的相关度
    let relevanceScore = 0;
    const matchedKeywords: string[] = [];

    for (const keyword of requirementKeywords) {
      for (const moduleKeyword of module.relatedKeywords) {
        if (
          moduleKeyword.toLowerCase().includes(keyword.toLowerCase()) ||
          keyword.toLowerCase().includes(moduleKeyword.toLowerCase())
        ) {
          relevanceScore += 1;
          if (!matchedKeywords.includes(keyword)) {
            matchedKeywords.push(keyword);
          }
        }
      }
    }

    // 如果相关度足够高，记录匹配
    if (relevanceScore > 0 && moduleMatches.length < maxTasks) {
      moduleMatches.push({
        module,
        matchedKeywords,
        relevanceScore,
        dependentModuleNames: inferModuleDependencies(module.name),
      });
    }
  }

  // 4. 按相关度排序
  moduleMatches.sort((a, b) => b.relevanceScore - a.relevanceScore);

  // 5. 创建模块名到任务索引的映射
  const moduleToTaskIndex = new Map<string, number>();
  for (let i = 0; i < moduleMatches.length; i++) {
    moduleToTaskIndex.set(moduleMatches[i].module.name.toLowerCase(), i);
  }

  // 6. 创建任务，将模块依赖转换为任务ID依赖
  for (let i = 0; i < moduleMatches.length; i++) {
    const match = moduleMatches[i];
    const taskType = inferTaskType(match.module.name, requirement);
    const confidence = Math.min(match.relevanceScore / requirementKeywords.length, 1.0);

    // 将模块名依赖转换为任务ID依赖
    const taskDependencies: string[] = [];
    for (const depModuleName of match.dependentModuleNames) {
      const depIndex = moduleToTaskIndex.get(depModuleName.toLowerCase());
      if (depIndex !== undefined && depIndex !== i) {
        // 依赖的模块也在任务列表中，添加任务ID依赖
        taskDependencies.push(`IMPL-${depIndex + 1}`);
      }
    }

    tasks.push({
      title: generateTaskTitle(match.module.name, match.matchedKeywords),
      description: `实现 ${match.module.name} 模块的相关功能`,
      type: taskType,
      requirements: [requirement],
      focusPaths: match.module.files.slice(0, 10), // 限制文件数量
      acceptance: generateAcceptanceCriteria(match.module.name, match.matchedKeywords),
      dependsOn: taskDependencies, // 现在是正确的任务ID
      confidence,
      relatedFiles: match.module.files,
      reasoning: `匹配关键词: ${match.matchedKeywords.join(', ')}`,
    });
  }

  // 7. 如果没有匹配到足够的模块，创建通用任务
  if (tasks.length === 0) {
    tasks.push({
      title: '实现核心功能',
      description: requirement,
      type: 'feature',
      requirements: [requirement],
      focusPaths: [],
      acceptance: ['功能正常运行', '代码通过测试'],
      dependsOn: [],
      confidence: 0.5,
      relatedFiles: [],
      reasoning: '无法匹配到具体模块，创建通用任务',
    });
  }

  // 8. 添加测试任务（如果需要）- 依赖所有前面的任务
  if (tasks.length < maxTasks && !requirementLower.includes('测试')) {
    const testTaskDependencies = tasks.map((_, index) => `IMPL-${index + 1}`);
    tasks.push({
      title: '编写测试用例',
      type: 'test',
      description: '为实现的功能编写单元测试和集成测试',
      requirements: [requirement],
      focusPaths: [],
      acceptance: ['测试覆盖率达标', '所有测试通过'],
      dependsOn: testTaskDependencies,
      confidence: 0.8,
      relatedFiles: [],
      reasoning: '自动添加的测试任务',
    });
  }

  logger.separator();
  logger.info(`Extracted ${tasks.length} task suggestions:`);
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const deps = task.dependsOn?.length ? ` [deps: ${task.dependsOn.join(', ')}]` : '';
    logger.info(`  • IMPL-${i + 1}: ${task.title} (confidence: ${(task.confidence * 100).toFixed(0)}%)${deps}`);
    logger.debug(`    Reasoning: ${task.reasoning}`);
  }

  logger.timeEnd('smart-extract-tasks');

  return tasks.slice(0, maxTasks);
}

/**
 * 从需求文本中提取关键词
 */
function extractKeywords(requirement: string): string[] {
  // 简单实现：分词 + 过滤停用词
  const stopWords = new Set([
    '的', '是', '在', '了', '和', '与', '或', '等', '及', '和',
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
  ]);

  const words = requirement
    .toLowerCase()
    .split(/[\s,，.。;；:：、]+/)
    .filter(w => w.length > 1 && !stopWords.has(w));

  return Array.from(new Set(words));
}

/**
 * 推断任务类型
 */
function inferTaskType(moduleName: string, requirement: string): TaskType {
  const lower = `${moduleName} ${requirement}`.toLowerCase();

  if (lower.includes('test') || lower.includes('测试')) return 'test';
  if (lower.includes('refactor') || lower.includes('重构')) return 'refactor';
  if (lower.includes('fix') || lower.includes('修复') || lower.includes('bug')) return 'bugfix';
  if (lower.includes('doc') || lower.includes('文档')) return 'docs';

  return 'feature';
}

/**
 * 生成任务标题
 */
function generateTaskTitle(moduleName: string, keywords: string[]): string {
  const moduleDisplay = moduleName.charAt(0).toUpperCase() + moduleName.slice(1);
  if (keywords.length > 0) {
    return `${moduleDisplay} - ${keywords.slice(0, 2).join('、')}`;
  }
  return `${moduleDisplay} 模块实现`;
}

/**
 * 生成验收标准
 */
function generateAcceptanceCriteria(moduleName: string, keywords: string[]): string[] {
  const criteria: string[] = [
    `${moduleName} 模块功能正常`,
    '代码符合项目规范',
  ];

  for (const keyword of keywords.slice(0, 2)) {
    criteria.push(`${keyword} 功能正确实现`);
  }

  return criteria;
}

/**
 * 推断模块间的依赖关系（返回模块名列表，非任务ID）
 * 这些依赖会在 smartExtractTasks 中被转换为任务ID
 */
function inferModuleDependencies(moduleName: string): string[] {
  // 常见依赖模式：key 模块依赖于 value 中的模块
  const dependencyPatterns: Record<string, string[]> = {
    routes: ['controllers', 'middleware'],
    controllers: ['services', 'models'],
    services: ['models', 'utils'],
    api: ['auth', 'db', 'models'],
    components: ['utils', 'services'],
    views: ['components', 'utils'],
    pages: ['components', 'services'],
  };

  const lowerName = moduleName.toLowerCase();

  // 直接匹配
  if (dependencyPatterns[lowerName]) {
    return dependencyPatterns[lowerName];
  }

  // 部分匹配
  for (const [key, deps] of Object.entries(dependencyPatterns)) {
    if (lowerName.includes(key) || key.includes(lowerName)) {
      return deps;
    }
  }

  return [];
}
