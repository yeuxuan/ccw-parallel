---
description: Mark a parallel task as completed
argument-hint: [task_id]
---

Mark a parallel task as completed.

## Instructions

Run the following command to mark the task as complete:

```bash
ccw-parallel done $1
```

If no task ID is provided (`$1` is empty), it will be auto-detected from the current git worktree branch.

## After marking complete

1. Confirm the task status update was successful
2. Check the output for `all_tasks_completed`:
   - If `true`: Tell the user "All tasks completed! Please go to the **main terminal** to merge the changes using `/parallel-merge`"
   - If `false`: Show remaining tasks and tell the user other tasks are still in progress

**Important**: Do NOT attempt to merge from this terminal. Merging should be done from the main terminal to avoid conflicts.
