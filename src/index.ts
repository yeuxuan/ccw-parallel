/**
 * CCW-Parallel 主入口
 *
 * Claude Code 内置的多 Agent 并行执行系统
 */

// 导出类型
export * from './types/index.js';

// 导出核心模块
export * from './core/index.js';

// 导出 MCP 工具
export * from './mcp/index.js';

// 导出 Worktree 管理（使用命名空间避免冲突）
export * as worktree from './worktree/index.js';

// 导出终端管理（使用命名空间避免冲突）
export * as terminal from './terminal/index.js';

// 导出状态管理
export * as state from './state/index.js';

// 导出工具函数（使用命名空间避免冲突）
export * as utils from './utils/index.js';

// 版本信息
export const VERSION = '1.0.0';
export const NAME = 'ccw-parallel';
