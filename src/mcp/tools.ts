/**
 * MCP 工具注册
 */

import { parallelPlanToolDefinition, parallelPlan } from './parallel-plan.js';
import { parallelLaunchToolDefinition, parallelLaunch } from './parallel-launch.js';
import { parallelStatusToolDefinition, parallelStatus } from './parallel-status.js';
import { parallelDoneToolDefinition, parallelDone } from './parallel-done.js';
import { parallelMergeToolDefinition, parallelMerge } from './parallel-merge.js';
import { parallelCleanupToolDefinition, parallelCleanup } from './parallel-cleanup.js';
import type { MCPToolDefinition } from '../types/mcp.js';

export interface ToolHandler {
  definition: MCPToolDefinition;
  handler: (input: unknown) => Promise<unknown>;
}

export const tools: ToolHandler[] = [
  {
    definition: parallelPlanToolDefinition,
    handler: parallelPlan as (input: unknown) => Promise<unknown>,
  },
  {
    definition: parallelLaunchToolDefinition,
    handler: parallelLaunch as (input: unknown) => Promise<unknown>,
  },
  {
    definition: parallelStatusToolDefinition,
    handler: parallelStatus as (input: unknown) => Promise<unknown>,
  },
  {
    definition: parallelDoneToolDefinition,
    handler: parallelDone as (input: unknown) => Promise<unknown>,
  },
  {
    definition: parallelMergeToolDefinition,
    handler: parallelMerge as (input: unknown) => Promise<unknown>,
  },
  {
    definition: parallelCleanupToolDefinition,
    handler: parallelCleanup as (input: unknown) => Promise<unknown>,
  },
];

export function getToolDefinitions(): MCPToolDefinition[] {
  return tools.map((t) => t.definition);
}

export function getToolHandler(name: string): ToolHandler | undefined {
  return tools.find((t) => t.definition.name === name);
}

export async function executeTool(name: string, input: unknown): Promise<unknown> {
  const tool = getToolHandler(name);
  if (!tool) {
    throw new Error(`Unknown tool: ${name}`);
  }
  return tool.handler(input);
}

// 重新导出各工具函数（便于直接导入）
export {
  parallelPlan,
  parallelLaunch,
  parallelStatus,
  parallelDone,
  parallelMerge,
  parallelCleanup,
};
