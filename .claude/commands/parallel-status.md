# Parallel Status

查看所有并行任务的执行状态。

## 使用方式

```
/parallel-status
```

---

请调用 MCP 工具 `parallel_status` 查看当前并行会话的所有任务状态。

**说明**：
- 可以在任何目录下执行，会自动查找会话状态文件
- 通常在 `/parallel-done` 之后执行，查看其他任务的进度

展示：
1. 各任务的完成状态（pending/running/completed/failed）
2. 每个任务的执行 Agent 和进度信息
3. 已完成任务数 / 总任务数
4. 是否所有任务都已完成，可以开始合并

根据 `ready_to_merge` 字段判断下一步：
- 如果为 `true`：所有任务已完成，提示用户执行 `/parallel-merge`
- 如果为 `false`：告知用户还有任务在执行中，需要等待
