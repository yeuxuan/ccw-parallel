# Parallel

智能并行执行：分析需求、探索项目、规划任务、并行执行。

## 使用方式

```
/parallel <需求描述>
```

## 示例

```
/parallel 实现用户认证系统，包括注册、登录、JWT 验证
```

---

## 执行模式

默认使用 **Coordinator 模式**：主终端只负责协调和合并，所有任务在独立终端执行。

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Codex #1   │     │  Codex #2   │     │ 主终端 Claude │
│  IMPL-1     │     │  IMPL-2     │     │  协调/合并   │
└─────────────┘     └─────────────┘     └─────────────┘
```

---

## 执行流程

### 步骤 1：智能探索项目结构

首先使用 **`search_context`** 工具了解项目：

```
search_context(project_root_path, "<用户需求相关的关键词>")
```

**探索原则**：
- **不要假设项目类型** - 不同项目有不同结构（Node.js、Python、Go、Rust 等）
- **使用语义搜索** - 通过 `search_context` 搜索与需求相关的代码
- **按需探索** - 只有在 `search_context` 返回不足时，才使用 `ls` 或 `dir` 列出目录

**探索示例**：
- 需求是"用户认证" → `search_context(path, "用户认证 登录 authentication")`
- 需求是"支付功能" → `search_context(path, "支付 payment 订单")`

### 步骤 2：智能任务拆解

基于你对项目的理解和用户需求，**自己规划任务**：

**拆解原则**：
- 每个任务应该是独立的、可并行的工作单元
- 任务之间的依赖关系要明确
- 所有任务都将在独立终端中执行（Codex 或 Claude）
- 主终端负责协调、监控状态和合并结果
- 通常 2-5 个任务为宜

**任务格式**（每个任务需要包含）：
```
- id: IMPL-1, IMPL-2, ...（按顺序编号）
- title: 简短的任务标题
- description: 详细描述要做什么
- type: feature | bugfix | refactor | test | docs
- assigned_agent: codex | claude
- requirements: 具体需求列表
- focus_paths: 需要关注/修改的文件路径
- acceptance: 验收标准
- depends_on: 依赖的任务 ID 列表（如 ["IMPL-1", "IMPL-2"]）
```

### 步骤 3：展示计划并确认

向用户展示你规划的任务：

```
## 任务拆解

基于项目分析，我将需求拆解为 X 个任务：

### IMPL-1: [标题] → Codex
- 描述：...
- 关注文件：...
- 验收标准：...

### IMPL-2: [标题] → Codex
- 描述：...
- 依赖：IMPL-1

---

**执行模式**: Coordinator（主终端协调，所有任务在独立终端执行）

**确认启动并行执行？**
```

### 步骤 4：启动执行

用户确认后，调用 MCP 工具 `parallel_launch`：

**参数**：
- `project_root`: 当前工作目录的绝对路径
- `mode`: `coordinator`（默认，可省略）
- `tasks`: 你规划的任务列表，格式如下：

```json
[
  {
    "id": "IMPL-1",
    "title": "任务标题",
    "description": "详细描述",
    "status": "pending",
    "meta": {
      "type": "feature",
      "assigned_agent": "codex",
      "is_self": false
    },
    "context": {
      "requirements": ["需求1", "需求2"],
      "focus_paths": ["src/auth/", "src/api/"],
      "acceptance": ["验收标准1", "验收标准2"],
      "depends_on": []
    },
    "parallel_config": {
      "worktree_name": "feature-auth-impl-IMPL-1",
      "worktree_path": ".parallel/worktrees/feature-auth-impl-IMPL-1",
      "branch_name": "parallel/feature/auth-impl-IMPL-1",
      "merge_order": 1
    }
  }
]
```

### 步骤 5：协调任务执行

launch 成功后，主终端进入协调状态：

1. **报告启动结果**：告知用户启动了多少个终端窗口
2. **监控进度**：使用 `/parallel-status` 查看任务进度
3. **等待完成**：当所有任务完成后，提示用户可以合并
4. **执行合并**：使用 `/parallel-merge` 合并所有任务的结果
5. **处理冲突**：如有冲突，协助用户解决
