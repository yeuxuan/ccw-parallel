/**
 * MCP 相关类型定义
 */

import type { TaskDefinition, PlanResult, LaunchResult, StatusResult, MergeResult, CleanupResult, LaunchMode } from './task.js';

// MCP Tool 输入参数类型
// 注意：MCP 可能传递 JSON 字符串而非已解析的数组，需要在处理函数中进行解析
export interface ParallelPlanInput {
  requirement: string;
  project_root?: string;  // 项目根目录路径（CLI 可省略，MCP 调用时必须指定）
  max_tasks?: number;
  prefer_agents?: ('codex' | 'claude')[] | string;  // 可能是 JSON 字符串
  use_smart_planner?: boolean; // 是否使用智能任务拆解（基于代码结构分析，默认 true）
}

/**
 * Agent 命令配置 (基于官方 CLI 文档)
 *
 * Codex CLI: https://developers.openai.com/codex/cli/reference/
 * Claude Code CLI: https://code.claude.com/docs/en/cli-reference
 */
export interface AgentLaunchConfig {
  codex?: {
    command?: string;        // 自定义 codex 命令路径
    autoApprove?: boolean;   // 自动批准（使用 --full-auto，默认 true）
    // 注意: Codex CLI 暂不支持 maxTurns 参数
  };
  claude?: {
    command?: string;        // 自定义 claude 命令路径
    maxTurns?: number;       // 最大执行轮次（--max-turns）
    skipPermissions?: boolean; // 跳过权限提示（--dangerously-skip-permissions）
  };
  autoDone?: boolean;        // 完成后自动调用 ccw-parallel done
}

export interface ParallelLaunchInput {
  tasks?: TaskDefinition[] | string;  // 可能是 JSON 字符串
  project_root?: string;     // 项目根目录路径
  session_id?: string;
  self_task_id?: string;     // 仅在 participant 模式下有效
  mode?: LaunchMode;         // 执行模式：coordinator（默认）或 participant
  agent_config?: AgentLaunchConfig;  // Agent 启动配置
}

export interface ParallelStatusInput {
  project_root?: string;
  session_id?: string;
}

export interface ParallelDoneInput {
  task_id?: string;  // 可选，不指定则自动从 worktree 检测
  project_root?: string;
  session_id?: string;
  error?: string;
}

export interface ParallelMergeInput {
  task_id?: string;
  project_root?: string;
  session_id?: string;
  skip_cleanup?: boolean;
}

export interface ParallelCleanupInput {
  project_root?: string;
  session_id?: string;
  force?: boolean;
}

// MCP Tool 输出类型
export type ParallelPlanOutput = PlanResult;
export type ParallelLaunchOutput = LaunchResult;
export type ParallelStatusOutput = StatusResult;
export type ParallelDoneOutput = {
  success: boolean;
  task_id: string;
  new_status: string;
  project_root: string;
  all_tasks_completed: boolean;
  remaining_tasks: Array<{ id: string; status: string; title: string }>;
};
export type ParallelMergeOutput = MergeResult;
export type ParallelCleanupOutput = CleanupResult;

// MCP Tool 定义
export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

// MCP 错误类型
export class MCPError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'MCPError';
  }
}

export const ErrorCodes = {
  SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
  TASK_NOT_FOUND: 'TASK_NOT_FOUND',
  WORKTREE_ERROR: 'WORKTREE_ERROR',
  TERMINAL_ERROR: 'TERMINAL_ERROR',
  MERGE_CONFLICT: 'MERGE_CONFLICT',
  INVALID_STATE: 'INVALID_STATE',
  GIT_ERROR: 'GIT_ERROR',
} as const;
