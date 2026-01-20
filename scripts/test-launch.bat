@echo off
setlocal enabledelayedexpansion

echo ==============================================
echo   ccw-parallel Launch Test Script (Windows)
echo ==============================================
echo.

set "TEST_PROJECT=C:\Users\liuqaing\Desktop\study\tianqi"
set "TEST_WORKTREE_BASE=C:\Users\liuqaing\Desktop\study\.worktrees"

echo Test Project: %TEST_PROJECT%
echo Worktree Base: %TEST_WORKTREE_BASE%
echo.

echo === Step 1: Check Tools ===
echo.

set "HAS_CODEX=0"
set "HAS_CLAUDE=0"

where codex >nul 2>&1 && (
    echo [OK] codex installed
    set "HAS_CODEX=1"
) || echo [WARN] codex not found

where claude >nul 2>&1 && (
    echo [OK] claude installed
    set "HAS_CLAUDE=1"
) || echo [WARN] claude not found

set "WT_PATH="
if exist "%LOCALAPPDATA%\Microsoft\WindowsApps\wt.exe" set "WT_PATH=%LOCALAPPDATA%\Microsoft\WindowsApps\wt.exe"

if defined WT_PATH (
    echo [OK] Windows Terminal found
) else (
    echo [WARN] Windows Terminal not found, will use cmd.exe
)

echo.
echo === Step 2: Check Worktrees ===
echo.

if not exist "%TEST_WORKTREE_BASE%" (
    echo [INFO] Worktree directory not found: %TEST_WORKTREE_BASE%
    pause
    exit /b 1
)

echo [OK] Worktree directory exists
echo.
echo Available worktrees:
dir /b /ad "%TEST_WORKTREE_BASE%"

echo.
echo === Step 3: Select Worktree ===
echo.
set /p "WT_NAME=Enter worktree name (e.g. WT-TASK-1) or 'q' to quit: "

if /i "%WT_NAME%"=="q" goto end

set "SELECTED_WT=%TEST_WORKTREE_BASE%\%WT_NAME%"

if not exist "%SELECTED_WT%" (
    echo [ERROR] Worktree not found: %SELECTED_WT%
    goto end
)

echo.
echo Selected: %SELECTED_WT%

if exist "%SELECTED_WT%\TASK_PROMPT.md" (
    echo [OK] TASK_PROMPT.md found
) else (
    echo [WARN] TASK_PROMPT.md not found
)

echo.
echo === Step 4: Select Agent ===
echo.
echo   1. Codex   (codex --full-auto)
echo   2. Claude  (claude --append-system-prompt-file)
echo   3. Manual  (just open terminal in worktree directory)
echo.
set /p "AGENT_CHOICE=Select agent (1/2/3): "

set "LAUNCH_CMD="

if "%AGENT_CHOICE%"=="1" (
    if "!HAS_CODEX!"=="0" (
        echo [ERROR] Codex is not installed
        goto end
    )
    set "AGENT_TYPE=codex"
    echo.
    echo Will launch Codex in: %SELECTED_WT%
)

if "%AGENT_CHOICE%"=="2" (
    if "!HAS_CLAUDE!"=="0" (
        echo [ERROR] Claude is not installed
        goto end
    )
    set "AGENT_TYPE=claude"
    echo.
    echo Will launch Claude in: %SELECTED_WT%
)

if "%AGENT_CHOICE%"=="3" (
    set "AGENT_TYPE=manual"
    echo.
    echo Will open terminal in: %SELECTED_WT%
)

echo.
pause

:: Create a temporary launcher script in the worktree directory
set "LAUNCHER_SCRIPT=%SELECTED_WT%\_run_agent.bat"

if "%AGENT_TYPE%"=="codex" (
    echo @echo off > "%LAUNCHER_SCRIPT%"
    echo cd /d "%SELECTED_WT%" >> "%LAUNCHER_SCRIPT%"
    echo codex --full-auto "Read TASK_PROMPT.md and execute the task" >> "%LAUNCHER_SCRIPT%"
)

if "%AGENT_TYPE%"=="claude" (
    echo @echo off > "%LAUNCHER_SCRIPT%"
    echo cd /d "%SELECTED_WT%" >> "%LAUNCHER_SCRIPT%"
    echo claude --append-system-prompt-file TASK_PROMPT.md "Execute the task" >> "%LAUNCHER_SCRIPT%"
)

:: Launch terminal
if defined WT_PATH (
    echo [INFO] Opening Windows Terminal...
    if "%AGENT_TYPE%"=="manual" (
        "%WT_PATH%" -w 0 new-tab --title "%WT_NAME%" -d "%SELECTED_WT%"
    ) else (
        "%WT_PATH%" -w 0 new-tab --title "%WT_NAME%" -d "%SELECTED_WT%" cmd /k "call _run_agent.bat"
    )
) else (
    echo [INFO] Opening cmd.exe...
    if "%AGENT_TYPE%"=="manual" (
        start "%WT_NAME%" cmd /k "cd /d "%SELECTED_WT%""
    ) else (
        start "%WT_NAME%" cmd /k "cd /d "%SELECTED_WT%" && call _run_agent.bat"
    )
)

echo [OK] Terminal launched successfully

:end
echo.
echo === Done ===
pause
