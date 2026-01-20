# Parallel Done

标记任务完成。

## 使用方式

```
/parallel-done           # 自动检测当前 worktree 对应的任务
/parallel-done IMPL-1    # 指定任务 ID
```

---

请调用 MCP 工具 `parallel_done` 标记任务完成：

$ARGUMENTS

如果没有指定任务 ID，将自动从当前 git 分支检测。

## 完成后的操作

### 1. 切换回主目录

**立即 cd 到返回值中的 `project_root` 目录**（切换回主工作目录）

### 2. 根据整体进度决定下一步

**如果 `all_tasks_completed` 为 `true`**：

所有任务已完成！执行以下操作：
1. 告知用户："所有并行任务已完成！"
2. **直接询问用户**："是否立即合并代码到主分支？"
3. 如果用户确认，执行 `/parallel-merge`

**如果 `all_tasks_completed` 为 `false`**：

还有任务在执行中：
1. 显示 `remaining_tasks` 中的剩余任务状态
2. 告知用户还需等待其他任务完成
3. 提示可以使用 `/parallel-status` 查看详细进度
