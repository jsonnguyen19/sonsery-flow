@echo off
setlocal
if not defined WATCHCTX_NOPROMPT (
  set "WATCHCTX_NOPROMPT=1"
  <nul call "%~f0" %*
  exit /b
)
set "ROOT=%~dp0"
set "VENV=%ROOT%venv"
set "PY=%VENV%\Scripts\python.exe"
set "STAMP=%VENV%\requirements.stamp"
set PYTHONUTF8=1

if exist "%PY%" goto check_deps

echo [watchctx] First run - creating virtual environment...
where py >nul 2>nul
if not errorlevel 1 (py -3 -m venv "%VENV%") else (python -m venv "%VENV%")
if not exist "%PY%" (
  echo [watchctx] ERROR: cannot create venv. Install Python 3.8 or newer from python.org and tick Add Python to PATH.
  exit /b 1
)

:check_deps
fc /b "%ROOT%requirements.txt" "%STAMP%" >nul 2>nul && goto run

echo [watchctx] Installing dependencies...
"%PY%" -m pip install -q -r "%ROOT%requirements.txt"
if errorlevel 1 (
  echo [watchctx] ERROR: pip install failed.
  exit /b 1
)
copy /y "%ROOT%requirements.txt" "%STAMP%" >nul

:run
"%PY%" "%ROOT%watchctx.py" %*
