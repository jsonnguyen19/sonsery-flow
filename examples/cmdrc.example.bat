@echo off
REM =========================
REM SONSERY FLOW - cmd config example
REM =========================
REM Copy the lines below into a .bat file, then point cmd AutoRun to it (via registry),
REM or run directly inside the project.
REM Replace C:\path\to\sonsery-flow with the actual project path.

doskey watchctx=C:\path\to\sonsery-flow\run.bat $*
doskey watchctx-sync=C:\path\to\sonsery-flow\sync.bat $*
doskey watchmobile=C:\path\to\sonsery-flow\run-mobile.bat $*

REM Alternative: run directly inside the project (no alias needed)
REM   run.bat / sync.bat / run-mobile.bat
