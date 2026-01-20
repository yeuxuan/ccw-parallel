/**
 * 任务类型定义
 */

export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed';
export type TaskType = 'feature' | 'bugfix' | 'refactor' | 'test' | 'docs';
export type AgentType = 'codex' | 'claude';

export interface TaskMeta {
  type: TaskType;
  assigned_agent: AgentType;
  is_self: boolean;  // 是否由当前 Claude Code 执行
}

export interface TaskContext {
  requirements: string[];
  focus_paths: string[];
  acceptance: string[];
  depends_on: string[];
}

export interface ParallelConfig {
  worktree_name: string;       // 工作树目录名，如 feature-user-login-IMPL-1
  worktree_path: string;       // 绝对路径，如 C:/project/.parallel/worktrees/feature-user-login-IMPL-1
  branch_name?: string;        // 分支名称，如 parallel/feature/user-login-IMPL-1（可选，兼容旧格式）
  merge_order: number;         // 合并顺序
}

export interface TaskDefinition {
  id: string;                  // IMPL-1, IMPL-2, ...
  title: string;
  description: string;
  status: TaskStatus;
  meta: TaskMeta;
  context: TaskContext;
  parallel_config: ParallelConfig;
  created_at?: string;
  started_at?: string;
  completed_at?: string;
  error?: string;
}

export interface SessionTask {
  id: string;
  title: string;  // 任务标题
  status: TaskStatus;
  assigned_agent: AgentType;
  is_self: boolean;
  worktree_path: string;
  branch_name: string;
  depends_on?: string[];  // 任务依赖关系（用于智能合并顺序）
  started_at?: string;
  completed_at?: string;
  error?: string;
}

export interface SessionState {
  session_id: string;
  created_at: string;
  base_branch: string;
  project_root: string;
  tasks: SessionTask[];
  merged_tasks: string[];
  status: 'active' | 'merging' | 'completed' | 'failed';
}

export interface PlanResult {
  session_id: string;
  requirement: string;
  tasks: TaskDefinition[];
  estimated_total: number;
  suggested_self_task?: string;
}

export type LaunchMode = 'coordinator' | 'participant';

export interface LaunchResult {
  session_id: string;
  mode: LaunchMode;                   // 执行模式
  launched_windows: number;
  tasks: {
    id: string;
    agent: AgentType;
    worktree_path: string;
    is_self: boolean;
    terminal_launched: boolean;
  }[];
  self_task?: TaskDefinition;         // 仅在 participant 模式下有值
  self_worktree_path?: string;        // 仅在 participant 模式下有值
  self_task_ready: boolean;           // coordinator 模式下始终为 true
  self_task_blocked_by: string[];     // coordinator 模式下始终为空数组
}

export interface StatusResult {
  session_id: string;
  status: SessionState['status'];
  tasks: {
    id: string;
    title: string;
    status: TaskStatus;
    agent: AgentType;
    is_self: boolean;
    progress?: string;
  }[];
  completed_count: number;
  total_count: number;
  ready_to_merge: boolean;
}

export interface MergeResult {
  success: boolean;
  merged_branches: string[];
  conflicts?: {
    task_id: string;
    files: string[];
    resolved: boolean;
  }[];
  final_branch: string;
}

export interface CleanupResult {
  removed_worktrees: string[];
  removed_branches: string[];
  session_archived: boolean;
}
