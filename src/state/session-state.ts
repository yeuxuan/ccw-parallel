/**
 * 会话状态管理
 */

import fs from 'fs/promises';
import path from 'path';
import { withLock } from './file-lock.js';
import { logger } from '../utils/logger.js';
import type {
  SessionState,
  SessionTask,
  TaskStatus,
  TaskDefinition,
} from '../types/index.js';

const PARALLEL_DIR = '.parallel';
const STATE_FILE_NAME = 'session.json';
const ARCHIVE_DIR_NAME = 'archives';

/**
 * 向上查找状态文件（支持从 worktree 目录运行）
 */
async function findStateFile(startDir: string): Promise<string | null> {
  let currentDir = path.resolve(startDir);
  const root = path.parse(currentDir).root;

  while (currentDir !== root) {
    const stateFile = path.join(currentDir, PARALLEL_DIR, STATE_FILE_NAME);
    try {
      await fs.access(stateFile);
      return stateFile;
    } catch {
      // 继续向上查找
    }

    // 检查是否到达 git 仓库边界（.git 目录）
    const gitDir = path.join(currentDir, '.git');
    try {
      const stat = await fs.stat(gitDir);
      // 如果是文件（worktree 的 .git 是文件），读取其内容找到主仓库
      if (stat.isFile()) {
        const content = await fs.readFile(gitDir, 'utf-8');
        const match = content.match(/gitdir:\s*(.+)/);
        if (match) {
          // 从 worktree 的 .git 文件找到主仓库路径
          let gitPath = match[1].trim();
          // 统一路径分隔符（支持 Windows）
          gitPath = gitPath.replace(/\\/g, '/');
          // gitPath 格式: /path/to/main/repo/.git/worktrees/WT-IMPL-1
          const mainGitDir = gitPath.replace(/\/\.git\/worktrees\/.+$/, '');
          const mainStateFile = path.join(mainGitDir, PARALLEL_DIR, STATE_FILE_NAME);
          try {
            await fs.access(mainStateFile);
            return mainStateFile;
          } catch {
            // 主仓库也没有状态文件
          }
        }
      }
    } catch {
      // 没有 .git，继续向上
    }

    currentDir = path.dirname(currentDir);
  }

  return null;
}

/**
 * 获取状态文件路径
 */
export function getStateFilePath(projectRoot?: string): string {
  const root = projectRoot || process.cwd();
  return path.join(root, PARALLEL_DIR, STATE_FILE_NAME);
}

/**
 * 获取归档目录路径
 */
export function getArchiveDir(projectRoot?: string): string {
  const root = projectRoot || process.cwd();
  return path.join(root, PARALLEL_DIR, ARCHIVE_DIR_NAME);
}

/**
 * 生成会话 ID
 */
export function generateSessionId(): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  const timeStr = now.toISOString().slice(11, 19).replace(/:/g, '');
  return `parallel-${dateStr}-${timeStr}`;
}

/**
 * 创建新会话
 */
export async function createSession(
  projectRoot: string,
  baseBranch: string,
  tasks: TaskDefinition[]
): Promise<SessionState> {
  const stateFile = getStateFilePath(projectRoot);
  logger.debug('Creating new session', {
    projectRoot,
    baseBranch,
    taskCount: tasks.length,
    stateFile,
  });

  const sessionTasks: SessionTask[] = tasks.map((task) => ({
    id: task.id,
    title: task.title,  // 保存任务标题
    status: 'pending' as TaskStatus,
    assigned_agent: task.meta.assigned_agent,
    is_self: task.meta.is_self,
    worktree_path: task.parallel_config.worktree_path,
    // 兼容旧格式：如果没有 branch_name，使用旧的 WT-{id} 格式
    branch_name: task.parallel_config.branch_name || `WT-${task.id}`,
    depends_on: task.context.depends_on, // 保存依赖关系用于智能合并
  }));

  const session: SessionState = {
    session_id: generateSessionId(),
    created_at: new Date().toISOString(),
    base_branch: baseBranch,
    project_root: projectRoot,
    tasks: sessionTasks,
    merged_tasks: [],
    status: 'active',
  };

  logger.debug('Session object created', { sessionId: session.session_id });

  // 确保 .parallel 目录存在
  const parallelDir = path.join(projectRoot, PARALLEL_DIR);
  await fs.mkdir(parallelDir, { recursive: true });

  await withLock(stateFile, async () => {
    await fs.writeFile(stateFile, JSON.stringify(session, null, 2));
  });

  logger.info(`Created session: ${session.session_id}`);
  logger.trace('Session written to file', { stateFile });
  return session;
}

/**
 * 读取当前会话状态
 * 如果未指定 projectRoot，会自动向上查找状态文件（支持从 worktree 运行）
 */
export async function getSession(projectRoot?: string): Promise<SessionState | null> {
  let stateFile: string | null;

  if (projectRoot) {
    stateFile = getStateFilePath(projectRoot);
  } else {
    // 自动查找状态文件（支持从 worktree 目录运行）
    stateFile = await findStateFile(process.cwd());
    if (!stateFile) {
      return null;
    }
  }

  try {
    const content = await fs.readFile(stateFile, 'utf-8');
    return JSON.parse(content) as SessionState;
  } catch {
    return null;
  }
}

/**
 * 更新会话状态
 */
export async function updateSession(
  projectRoot: string,
  updates: Partial<SessionState>
): Promise<SessionState> {
  const stateFile = getStateFilePath(projectRoot);

  return await withLock(stateFile, async () => {
    const current = await getSession(projectRoot);
    if (!current) {
      throw new Error('No active session found');
    }

    const updated: SessionState = {
      ...current,
      ...updates,
    };

    await fs.writeFile(stateFile, JSON.stringify(updated, null, 2));
    return updated;
  });
}

/**
 * 更新任务状态
 */
export async function updateTaskStatus(
  projectRoot: string,
  taskId: string,
  status: TaskStatus,
  error?: string
): Promise<SessionTask> {
  const stateFile = getStateFilePath(projectRoot);
  logger.debug(`Updating task status: ${taskId} -> ${status}`, { error });

  return await withLock(stateFile, async () => {
    const session = await getSession(projectRoot);
    if (!session) {
      logger.error('No active session found when updating task status');
      throw new Error('No active session found');
    }

    const taskIndex = session.tasks.findIndex((t) => t.id === taskId);
    if (taskIndex === -1) {
      logger.error(`Task not found: ${taskId}`);
      throw new Error(`Task not found: ${taskId}`);
    }

    const task = session.tasks[taskIndex];
    const previousStatus = task.status;
    task.status = status;

    if (status === 'running') {
      task.started_at = new Date().toISOString();
    } else if (status === 'completed' || status === 'failed') {
      task.completed_at = new Date().toISOString();
      if (error) {
        task.error = error;
      }
    }

    await fs.writeFile(stateFile, JSON.stringify(session, null, 2));

    logger.task(taskId, status);
    logger.debug(`Task status updated: ${taskId}`, {
      previousStatus,
      newStatus: status,
      startedAt: task.started_at,
      completedAt: task.completed_at,
    });
    return task;
  });
}

/**
 * 标记任务已合并
 */
export async function markTaskMerged(
  projectRoot: string,
  taskId: string
): Promise<void> {
  const stateFile = getStateFilePath(projectRoot);

  await withLock(stateFile, async () => {
    const session = await getSession(projectRoot);
    if (!session) {
      throw new Error('No active session found');
    }

    if (!session.merged_tasks.includes(taskId)) {
      session.merged_tasks.push(taskId);
    }

    await fs.writeFile(stateFile, JSON.stringify(session, null, 2));
  });
}

/**
 * 检查所有任务是否完成
 */
export async function areAllTasksCompleted(projectRoot?: string): Promise<boolean> {
  const session = await getSession(projectRoot);
  if (!session) {
    return false;
  }

  return session.tasks.every(
    (task) => task.status === 'completed' || task.status === 'failed'
  );
}

/**
 * 获取待合并的任务（按顺序）
 */
export async function getPendingMergeTasks(
  projectRoot?: string
): Promise<SessionTask[]> {
  const session = await getSession(projectRoot);
  if (!session) {
    return [];
  }

  return session.tasks.filter(
    (task) =>
      task.status === 'completed' && !session.merged_tasks.includes(task.id)
  );
}

/**
 * 归档会话
 */
export async function archiveSession(projectRoot?: string): Promise<string> {
  const root = projectRoot || process.cwd();
  const session = await getSession(root);

  if (!session) {
    throw new Error('No session to archive');
  }

  const archiveDir = getArchiveDir(root);
  await fs.mkdir(archiveDir, { recursive: true });

  const archivePath = path.join(archiveDir, `${session.session_id}.json`);
  session.status = 'completed';

  await fs.writeFile(archivePath, JSON.stringify(session, null, 2));

  // 删除当前状态文件
  const stateFile = getStateFilePath(root);
  await fs.unlink(stateFile);

  logger.info(`Session archived: ${archivePath}`);
  return archivePath;
}

/**
 * 删除当前会话
 */
export async function deleteSession(projectRoot?: string): Promise<void> {
  const stateFile = getStateFilePath(projectRoot);

  try {
    await fs.unlink(stateFile);
    logger.info('Session deleted');
  } catch {
    // 文件不存在，忽略
  }
}

