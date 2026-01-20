# Parallel Cleanup

清理所有 worktrees 和临时分支。

## 使用方式

```
/parallel-cleanup
```

## 选项

```
/parallel-cleanup --force    # 强制清理（即使有未完成任务）
```

---

请调用 MCP 工具 `parallel_cleanup` 清理并行会话的所有资源。

$ARGUMENTS

**前提条件**：
- 通常在 `/parallel-merge` 完成后执行
- 应在主工作目录下执行

**注意**：
- 如果有未完成的任务，默认不会清理（除非使用 --force）
- 清理操作会删除所有 worktrees，未提交的更改将丢失

清理后报告：
1. 删除了多少 worktrees
2. 删除了多少分支
3. 会话是否已归档

清理完成后，并行执行会话结束，可以开始新的任务。
