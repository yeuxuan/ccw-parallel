#!/bin/bash
# 测试脚本：验证 Codex 和 Claude Code 启动命令
# 使用方法：在 Git Bash 中运行 ./scripts/test-launch.sh

set -e

echo "=============================================="
echo "  ccw-parallel 启动命令测试脚本"
echo "=============================================="
echo ""

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 测试项目路径
TEST_PROJECT="${1:-C:/Users/liuqaing/Desktop/study/tianqi}"
TEST_WORKTREE_BASE="${TEST_PROJECT}/.parallel/worktrees"

echo -e "${BLUE}测试项目路径:${NC} $TEST_PROJECT"
echo -e "${BLUE}Worktree 基础路径:${NC} $TEST_WORKTREE_BASE"
echo ""

# 检查工具是否安装
check_tool() {
    local tool=$1
    if command -v "$tool" &> /dev/null; then
        echo -e "${GREEN}✓${NC} $tool 已安装: $(which $tool)"
        return 0
    else
        echo -e "${RED}✗${NC} $tool 未找到"
        return 1
    fi
}

echo "=== 步骤 1: 检查工具安装 ==="
echo ""

check_tool "codex" || CODEX_MISSING=1
check_tool "claude" || CLAUDE_MISSING=1
check_tool "wt.exe" || WT_MISSING=1
check_tool "bash" || BASH_MISSING=1

echo ""

# 检查测试项目
echo "=== 步骤 2: 检查测试项目 ==="
echo ""

if [ -d "$TEST_PROJECT" ]; then
    echo -e "${GREEN}✓${NC} 测试项目存在"
else
    echo -e "${RED}✗${NC} 测试项目不存在: $TEST_PROJECT"
    echo "  请先创建测试项目或指定正确的路径"
    exit 1
fi

# 检查是否是 git 仓库
if [ -d "$TEST_PROJECT/.git" ]; then
    echo -e "${GREEN}✓${NC} 是 Git 仓库"
else
    echo -e "${YELLOW}!${NC} 不是 Git 仓库，需要初始化"
    echo "  运行: cd $TEST_PROJECT && git init"
fi

echo ""

# 检查 worktrees
echo "=== 步骤 3: 检查 Worktrees ==="
echo ""

if [ -d "$TEST_WORKTREE_BASE" ]; then
    echo -e "${GREEN}✓${NC} Worktree 目录存在"
    echo "  已有 worktrees:"
    ls -la "$TEST_WORKTREE_BASE" 2>/dev/null || echo "  (空)"
else
    echo -e "${YELLOW}!${NC} Worktree 目录不存在"
    echo "  请先运行: ccw-parallel plan && ccw-parallel launch"
fi

echo ""

# 测试命令构建
echo "=== 步骤 4: 测试命令构建 ==="
echo ""

# 模拟 Codex 命令
CODEX_WORKTREE="$TEST_WORKTREE_BASE/WT-IMPL-2"
if [ -d "$CODEX_WORKTREE" ]; then
    UNIX_PATH=$(echo "$CODEX_WORKTREE" | sed 's/\\/\//g' | sed 's/^\([A-Za-z]\):/\/\1/')

    echo -e "${BLUE}Codex 命令 (模拟):${NC}"
    CODEX_CMD="cd '$UNIX_PATH' && codex --full-auto \"Read and execute the task described in TASK_PROMPT.md in current directory\""
    echo "  $CODEX_CMD"
    echo ""

    # 检查 TASK_PROMPT.md 是否存在
    if [ -f "$CODEX_WORKTREE/TASK_PROMPT.md" ]; then
        echo -e "${GREEN}✓${NC} TASK_PROMPT.md 存在"
        echo "  内容预览:"
        head -5 "$CODEX_WORKTREE/TASK_PROMPT.md" | sed 's/^/    /'
    else
        echo -e "${YELLOW}!${NC} TASK_PROMPT.md 不存在"
    fi
else
    echo -e "${YELLOW}!${NC} Codex worktree 不存在: $CODEX_WORKTREE"
fi

echo ""

# 模拟 Claude 命令
CLAUDE_WORKTREE="$TEST_WORKTREE_BASE/WT-IMPL-1"
if [ -d "$CLAUDE_WORKTREE" ]; then
    UNIX_PATH=$(echo "$CLAUDE_WORKTREE" | sed 's/\\/\//g' | sed 's/^\([A-Za-z]\):/\/\1/')

    echo -e "${BLUE}Claude Code 命令 (模拟):${NC}"
    CLAUDE_CMD="cd '$UNIX_PATH' && claude --append-system-prompt-file TASK_PROMPT.md \"Execute the task in TASK_PROMPT.md\""
    echo "  $CLAUDE_CMD"
    echo ""

    # 检查 TASK_PROMPT.md 是否存在
    if [ -f "$CLAUDE_WORKTREE/TASK_PROMPT.md" ]; then
        echo -e "${GREEN}✓${NC} TASK_PROMPT.md 存在"
        echo "  内容预览:"
        head -5 "$CLAUDE_WORKTREE/TASK_PROMPT.md" | sed 's/^/    /'
    else
        echo -e "${YELLOW}!${NC} TASK_PROMPT.md 不存在"
    fi
else
    echo -e "${YELLOW}!${NC} Claude worktree 不存在: $CLAUDE_WORKTREE"
fi

echo ""

# 交互式测试
echo "=== 步骤 5: 交互式测试 ==="
echo ""

echo "选择要测试的内容:"
echo "  1) 测试 Codex 启动 (手动)"
echo "  2) 测试 Claude Code 启动 (手动)"
echo "  3) 测试 Windows Terminal 新标签页"
echo "  4) 运行完整的 ccw-parallel launch"
echo "  5) 跳过交互测试"
echo ""

read -p "请输入选项 [1-5]: " choice

case $choice in
    1)
        echo ""
        echo -e "${YELLOW}测试 Codex 启动${NC}"
        if [ -d "$CODEX_WORKTREE" ]; then
            echo "执行命令:"
            echo "  cd '$CODEX_WORKTREE'"
            echo "  codex --full-auto \"Read and execute the task described in TASK_PROMPT.md in current directory\""
            echo ""
            read -p "按 Enter 开始测试，或 Ctrl+C 取消..."
            cd "$CODEX_WORKTREE"
            codex --full-auto "Read and execute the task described in TASK_PROMPT.md in current directory"
        else
            echo -e "${RED}Codex worktree 不存在${NC}"
        fi
        ;;
    2)
        echo ""
        echo -e "${YELLOW}测试 Claude Code 启动${NC}"
        if [ -d "$CLAUDE_WORKTREE" ]; then
            echo "执行命令:"
            echo "  cd '$CLAUDE_WORKTREE'"
            echo "  claude --append-system-prompt-file TASK_PROMPT.md \"Execute the task in TASK_PROMPT.md\""
            echo ""
            read -p "按 Enter 开始测试，或 Ctrl+C 取消..."
            cd "$CLAUDE_WORKTREE"
            claude --append-system-prompt-file TASK_PROMPT.md "Execute the task in TASK_PROMPT.md"
        else
            echo -e "${RED}Claude worktree 不存在${NC}"
        fi
        ;;
    3)
        echo ""
        echo -e "${YELLOW}测试 Windows Terminal 新标签页${NC}"
        echo "执行命令: wt.exe -w 0 new-tab --title \"Test Tab\" bash -c 'echo Hello from new tab && read'"
        read -p "按 Enter 开始测试..."
        wt.exe -w 0 new-tab --title "Test Tab" bash -c 'echo "Hello from new tab! Press Enter to close..." && read'
        ;;
    4)
        echo ""
        echo -e "${YELLOW}运行完整的 ccw-parallel launch${NC}"
        echo "执行命令:"
        echo "  cd $TEST_PROJECT"
        echo "  ccw-parallel launch"
        echo ""
        read -p "按 Enter 开始测试..."
        cd "$TEST_PROJECT"
        ccw-parallel launch
        ;;
    5)
        echo "跳过交互测试"
        ;;
    *)
        echo "无效选项"
        ;;
esac

echo ""
echo "=============================================="
echo "  测试完成"
echo "=============================================="
