@echo off
REM =========================
REM SONSERY FLOW - CMD config example
REM =========================
REM CMD khong ho tro alias/function truc tiep nhu bash/zsh.
REM Cach dung: tao file .bat nhu duoi, dat vao thu muc trong %PATH%
REM (vi du C:\Users\<ban>\bin), roi goi `watchctx` tu bat ky dau.
REM
REM Sau khi setup (`python scripts\setup.py`), project root co wrapper `run.bat`.

REM Cach 1: Goi truc tiep wrapper `run.bat`
REM @"%USERPROFILE%\.config\sonsery\run.bat" %*

REM Cach 2: Goi truc tiep python
set SONSERY_CONFIG_DIR=%USERPROFILE%\.config\sonsery
python "%SONSERY_CONFIG_DIR%\watchctx.py" %*
