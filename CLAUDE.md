# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

ccw-parallel 是 Claude Code 的多 Agent 并行执行系统，支持 MCP Server 和 CLI 双模式。它通过 Git Worktree 实现任务隔离，允许多个 Agent（Codex 或 Claude）在不同终端窗口中并行执行任务，最后智能合并结果。

## 常用命令

```bash
# 开发
npm run build          # 编译 TypeScript
npm run dev            # 监听模式编译
npm test               # 运行测试 (vitest)
npm run test:run       # 单次测试运行

# 运行
npm run cli            # 运行 CLI (bin/ccw-parallel.js)
npm run mcp            # 启动 MCP Server

# 安装 slash commands 到 Claude Code
npm run install-commands           # 安装到当前项目
npm run install-commands:global    # 安装到用户全局配置
```

## 架构

### 核心模块 (`src/`)

- **mcp/**: MCP 工具实现，定义了 6 个工具（parallel_plan, parallel_launch, parallel_status, parallel_done, parallel_merge, parallel_cleanup）
- **core/**: 任务规划和分配逻辑（task-planner, agent-assigner, dependency-analyzer）
- **worktree/**: Git Worktree 管理和分支合并（manager, merger, smart-merger, conflict-resolver）
- **terminal/**: 跨平台终端适配器（Windows Terminal, iTerm2, tmux, WezTerm）
- **state/**: 会话状态管理，状态文件存储在 `.parallel/session.json`
- **types/**: TypeScript 类型定义

### 入口点

- `src/index.ts`: 库导出入口
- `src/mcp-server.ts`: MCP Server 实现
- `src/cli.ts`: CLI 实现（使用 commander）
- `bin/ccw-parallel.js`: CLI 可执行文件

### 工作流程

1. **plan**: 分析需求，生成任务拆解计划
2. **launch**: 为每个任务创建 Git Worktree，在独立终端启动 Agent
3. **status**: 查看所有任务执行状态
4. **done**: 任务完成后标记状态
5. **merge**: 智能合并所有完成的任务到主分支
6. **cleanup**: 清理 Worktree 和临时分支

### 执行模式

- **Coordinator 模式**（默认）: 主终端协调，所有任务在独立终端执行
- **Participant 模式**: 主终端也参与执行一个任务

### 状态存储

会话状态存储在 `.parallel/` 目录：
- `session.json`: 当前会话状态
- `plan.json`: 任务计划
- `worktrees/`: Git Worktree 目录
- `archives/`: 已归档的会话

## Slash Commands

安装后可在 Claude Code 中使用：
- `/parallel <需求>`: 智能拆解并启动并行执行
- `/parallel-status`: 查看任务状态
- `/parallel-done [task_id]`: 标记任务完成
- `/parallel-merge [task_id]`: 合并已完成分支
- `/parallel-cleanup`: 清理环境
- `/parallel-launch`: 手动启动（高级）

## 响应语言

响应优先使用中文。
