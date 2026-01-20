# Parallel Launch

启动并行执行：创建 worktrees，打开终端窗口，分配任务给各 Agent。

## 使用方式

```
/parallel-launch
```

> **注意**: 推荐使用 `/parallel` 一键命令，它会自动完成任务规划和启动。
> 此命令用于手动启动已规划好的任务列表。

---

请调用 MCP 工具 `parallel_launch` 启动并行执行。

**重要**: 调用时必须传入以下参数：
- `tasks`: 任务定义列表（格式参见下方说明）
- `project_root`: 当前工作目录的绝对路径（必须是 git 仓库）

**可选参数**:
- `mode`: 执行模式（默认 `coordinator`）
  - `coordinator`: 主终端只负责协调和合并，所有任务在独立终端执行
  - `participant`: 主终端也执行一个任务
- `self_task_id`: 当前 Claude Code 自己执行的任务 ID（仅在 `participant` 模式下有效）
- `agent_config`: Agent 启动配置（可选）

---

## 执行模式说明

### Coordinator 模式（默认）

主终端作为协调者，不执行任务，所有任务都在独立终端中执行。

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Codex #1   │     │  Codex #2   │     │ 主终端 Claude │
│  IMPL-1     │     │  IMPL-2     │     │  协调/合并   │
└─────────────┘     └─────────────┘     └─────────────┘
```

**优势**：
- 主终端保持响应性，随时可以查看状态
- 职责清晰，执行与协调分离
- 更稳定，主终端不会被阻塞

### Participant 模式

主终端也参与执行一个任务，同时负责协调和合并。

```
┌─────────────┐     ┌──────────────────────┐
│  Codex #1   │     │    主终端 Claude      │
│  IMPL-1     │     │  IMPL-2 + 协调/合并   │
└─────────────┘     └──────────────────────┘
```

**适用场景**：任务较少时充分利用资源

---

启动后，按以下步骤执行：

## 1. 报告启动结果

告知用户：
- 执行模式（coordinator / participant）
- 成功打开了多少个终端窗口
- 各 Agent 正在并行执行的任务

## 2. 根据模式执行

### Coordinator 模式

主终端进入协调状态，可以：
- 使用 `/parallel-status` 查看任务进度
- 等待所有任务完成后使用 `/parallel-merge` 合并
- 处理合并冲突

### Participant 模式

检查任务依赖状态：

**如果 `self_task_ready` 为 `true`**：
- 你的任务没有依赖，或依赖已完成
- 立即 cd 到 `self_worktree_path` 目录
- 开始编码

**如果 `self_task_ready` 为 `false`**：
- 你的任务被 `self_task_blocked_by` 中的任务阻塞
- 告知用户："我的任务（{task_id}）需要等待 {blocked_by} 完成后才能开始"
- 询问用户是否需要查看任务状态（`/parallel-status`）
- 等待用户指示，或定期检查依赖任务是否完成

## 3. 开始编码（仅 Participant 模式）

1. cd 到 `self_worktree_path` 目录
2. 了解任务要求（从 `self_task` 字段）：
   - 任务描述：`self_task.description`
   - 具体需求：`self_task.context.requirements`
   - 关注文件：`self_task.context.focus_paths`
   - 验收标准：`self_task.context.acceptance`
3. 根据要求完成编码
4. **不要手动 git add/commit**，直接执行 `/parallel-done`

## 4. 标记完成（仅 Participant 模式）

任务完成后执行 `/parallel-done`，这会：
- 自动清理临时文件（TASK_PROMPT.md, _run_agent.bat）
- 自动暂存并提交你的更改
- 标记任务完成
- 自动切换回主工作目录
- 告知整体进度
