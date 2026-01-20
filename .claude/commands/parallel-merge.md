# Parallel Merge

合并已完成的任务到主分支。

## 使用方式

```
/parallel-merge           # 合并所有已完成的任务
/parallel-merge IMPL-1    # 只合并指定任务
```

---

请调用 MCP 工具 `parallel_merge` 合并已完成的任务分支。

$ARGUMENTS

**前提条件**：
- 应在执行 `/parallel-done` 之后，已切换回主工作目录
- 如果当前不在主工作目录，请先 cd 到项目根目录

参数说明：
- 无参数：合并所有已完成但未合并的任务
- 指定 task_id：只合并该任务

合并后：
1. 报告合并结果和已合并的分支
2. 如果成功，告知用户代码已合并到主分支
3. 如果有冲突：
   - 列出冲突的任务和文件
   - 告知用户需要手动解决冲突
   - 提供解决步骤：进入对应 worktree → 解决冲突 → git add → git commit → 重新执行 /parallel-merge
4. 自动清理已合并任务的 worktree
5. 如果所有任务都已合并，提示可以执行 `/parallel-cleanup` 完成清理
