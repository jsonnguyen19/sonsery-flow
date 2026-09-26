@echo off
REM =========================
REM SONSERY FLOW - cmd config example
REM =========================
REM Copy cac dong duoi day vao file .bat roi tro AutoRun cua cmd (qua registry)
REM hoac chay truc tiep trong project.
REM Thay C:\duong\dan\sonsery-flow bang path thuc te cua project.

doskey watchctx=C:\duong\dan\sonsery-flow\run.bat $*
doskey watchctx-sync=C:\duong\dan\sonsery-flow\sync.bat $*
doskey watchmobile=C:\duong\dan\sonsery-flow\run-mobile.bat $*

REM Cach khac: chay truc tiep trong project (khong can alias)
REM   run.bat / sync.bat / run-mobile.bat
