# CCW-Parallel

Claude Code 内置的多 Agent 并行执行系统 - MCP Server + CLI + Slash Commands

## 功能特性

### 核心功能
- **Claude Code 内部触发** - 在对话中直接拆解任务、启动并行执行
- **Claude + Codex 混合并行** - 支持多种 Agent 同时执行
- **当前窗口参与执行** - Claude Code 自己也是执行者之一
- **自动打开新窗口** - 为其他 Agent 打开独立终端
- **Git Worktree 隔离** - 每个 Agent 在独立 worktree 中工作
- **Slash Commands** - 快捷命令支持 (`/parallel-done`, `/done` 等)

### 🚀 智能增强功能
- **自动任务识别** - 自动检测当前 worktree 的任务 ID，无需手动指定
- **智能任务拆解** - 基于代码结构分析，确保高内聚低耦合的任务划分
- **冲突优化合并** - 预测分支冲突，智能优化合并顺序，最小化冲突影响

## 安装

```bash
# 全局安装
npm install -g ccw-parallel

# 或在项目中安装
npm install ccw-parallel
```

## 配置

### 1. Claude Code MCP 配置

在 Claude Code 的 MCP 配置文件中添加：

**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
**Linux:** `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "ccw-parallel": {
      "command": "ccw-parallel",
      "args": ["mcp"]
    }
  }
}
```

### 2. 安装 Slash Commands

```bash
# Claude Code slash commands（全局）
npm run install-commands:global

# 或安装到当前项目
npm run install-commands

# Codex slash commands（全局）
npm run install-codex:global

# 或安装到当前项目
npm run install-codex
```

## 使用方式

### 完整工作流程

```
┌─────────────────────────────────────────────────────────────────┐
│  主窗口 (Claude Code)                                           │
│  ─────────────────────                                          │
│  用户: "帮我实现用户认证系统，包括注册、登录、JWT"              │
│                                                                 │
│  > /parallel 实现用户认证系统，包括注册、登录、JWT              │
│  Claude: 探索项目结构...                                        │
│          智能拆解为 3 个任务...                                 │
│          确认启动？                                             │
│                                                                 │
│  用户: 确认                                                     │
│  Claude: 创建 worktrees，打开 2 个新窗口                        │
│          开始执行 IMPL-3...                                     │
│                                                                 │
│  > /parallel-done                                               │
│  Claude: IMPL-3 完成！所有任务已完成，是否合并？                │
│                                                                 │
│  用户: 是                                                       │
│  Claude: 合并完成！                                             │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────┐    ┌─────────────────────────┐
│  新窗口 1 (Codex)       │    │  新窗口 2 (Claude)      │
│  ─────────────────────  │    │  ─────────────────────  │
│  执行 IMPL-1            │    │  执行 IMPL-2            │
│                         │    │                         │
│  > /prompts:done IMPL-1 │    │  > /parallel-done IMPL-2│
│  Codex: 完成！          │    │  Claude: 完成！         │
└─────────────────────────┘    └─────────────────────────┘
```

### Claude Code Slash Commands

| 命令 | 说明 |
|------|------|
| `/parallel <requirement>` | **一键命令** - 智能拆解需求并启动并行执行 |
| `/parallel-done [task_id]` | 标记任务完成（自动检测当前任务） |
| `/parallel-status` | 查看所有任务状态 |
| `/parallel-merge [task_id]` | 合并已完成的分支 |
| `/parallel-cleanup` | 清理 worktrees 和分支 |
| `/parallel-launch` | (高级) 手动启动任务列表 |

### Codex Custom Prompts

| 命令 | 说明 |
|------|------|
| `/prompts:done [task_id]` | 标记任务完成（自动检测或指定任务 ID） |
| `/prompts:status` | 查看所有任务状态 |

> **注意**: Codex 使用 `~/.codex/prompts/` 目录存储自定义 prompts，调用格式为 `/prompts:<name>`

### CLI 命令（备用）

```bash
ccw-parallel plan <requirement>  # 分析需求生成执行计划
ccw-parallel launch -f plan.json # 启动并行执行
ccw-parallel status              # 查看任务状态
ccw-parallel done <taskId>       # 标记任务完成
ccw-parallel merge               # 合并所有 worktrees
ccw-parallel cleanup             # 清理环境
```

## MCP Tools

配置 MCP 后，Claude Code 可以调用以下工具：

| 工具 | 说明 | 智能功能 |
|------|------|---------|
| `parallel_launch` | 创建 worktrees 并打开新终端窗口执行任务 | ✨ 依赖状态检测 |
| `parallel_status` | 查看所有并行任务的执行状态 | - |
| `parallel_done` | 标记某个任务完成 | ✨ 自动检测当前任务 ID |
| `parallel_merge` | 合并已完成的 worktrees 到主分支 | ✨ 智能合并顺序（冲突优化） |
| `parallel_cleanup` | 清理所有 worktrees 和临时分支 | - |
| `parallel_plan` | (低级) 基于关键词的任务拆解 | 建议使用 `/parallel` 替代 |

### 智能功能详解

#### 🎯 LLM 智能任务拆解
- **语义理解**：Claude 理解你的需求语义，而非简单关键词匹配
- **项目感知**：自动探索项目结构，理解现有架构和代码风格
- **智能分配**：主力开发任务分配给 Codex，轻量/收尾任务留给主窗口
- **依赖推断**：智能识别任务间的依赖关系，确保正确的执行顺序

#### 🔄 智能合并顺序
- **冲突预测**：使用 `git merge-tree` 预测分支间冲突
- **冲突矩阵**：构建完整的冲突关系图
- **贪心优化**：在满足依赖关系的前提下，每次选择冲突最少的分支合并
- **冲突估算**：提前告知预期冲突数量

#### ⚡ 自动任务识别
- **分支名解析**：从 `WT-IMPL-1` 格式的分支名自动提取任务 ID
- **上下文感知**：在任意 worktree 中执行命令时自动识别当前任务
- **无缝体验**：`/parallel-done` 和 `/parallel-merge` 无需手动指定任务 ID

## 配置文件

支持 `.ccw-parallel.json` 或 `ccw-parallel.config.js`:

```json
{
  "planner": {
    "useSmartPlanner": true,
    "maxTasks": 5
  },
  "terminal": {
    "preferred": "auto",
    "layout": "tabs"
  },
  "worktree": {
    "basePath": ".parallel/worktrees",
    "autoCleanup": true
  },
  "agents": {
    "codex": {
      "model": "gpt-4.1",
      "timeout": 300000
    },
    "claude": {
      "model": "sonnet",
      "timeout": 180000
    }
  },
  "merge": {
    "useSmartMerger": true,
    "autoResolve": true,
    "commitMessageTemplate": "feat({{task_id}}): {{title}}"
  }
}
```

## .gitignore 配置

建议在项目的 `.gitignore` 中添加以下内容：

```gitignore
# ccw-parallel 工作目录
.parallel/
```

这将忽略：
- `.parallel/worktrees/` - Git worktree 工作目录
- `.parallel/logs/` - 日志文件
- `.parallel/archives/` - 归档的会话
- `.parallel/session.json` - 当前会话状态
- `.parallel/plan.json` - 执行计划

## 支持的终端

- **Windows Terminal** (Windows)
- **iTerm2** (macOS)
- **Tmux** (Linux/macOS)
- **WezTerm** (跨平台)
- **GNOME Terminal** (Linux)
- **Konsole** (KDE)

## 项目结构

```
ccw-parallel/
├── src/
│   ├── mcp-server.ts         # MCP Server
│   ├── cli.ts                # CLI 命令
│   ├── mcp/                  # MCP Tools (6个)
│   ├── core/                 # 核心逻辑
│   ├── worktree/             # Git Worktree 管理
│   ├── terminal/             # 终端窗口管理
│   ├── state/                # 状态管理
│   └── utils/                # 工具函数
├── commands/
│   ├── claude/               # Claude Code slash commands
│   └── codex/                # Codex slash commands
├── scripts/
│   ├── install-commands.js   # 安装 Claude commands
│   └── install-codex-commands.js
└── templates/
    └── task-prompt.md.hbs    # 任务提示词模板
```

## 开发

```bash
git clone https://github.com/your-repo/ccw-parallel.git
cd ccw-parallel
npm install
npm run build
npm run dev  # 开发模式
```

## 环境要求

- Node.js 20+
- Git 2.20+ (支持 worktree)

## 许可证

MIT
