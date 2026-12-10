@echo off
chcp 65001 >nul
setlocal

rem ============================================================
rem  FMLCN-71 - Kiem thu community-service (60 ca, 4 nhom)
rem  Chay bang: nhay dup file nay, hoac trong terminal VS Code:
rem      test\chay-fmlcn-71.cmd
rem
rem  Yeu cau: PostgreSQL dang chay (C:\Users\ADMIN\pgsql\start-pg.cmd)
rem  Database community_test se bi xoa/tai tao bang - khong dung cho du lieu that.
rem ============================================================

set "TEST_DATABASE_URL=postgres://community_svc:community_dev_pw@localhost:5432/community_test"
cd /d "%~dp0.."

echo Dang chay kiem thu FMLCN-71...
echo.
node --test --test-reporter=spec --test-concurrency=1 test/fmlcn-71.test.js
set "KQ=%ERRORLEVEL%"
echo.
if "%KQ%"=="0" (
  echo [KET QUA] DAT TOAN BO
) else (
  echo [KET QUA] CO CA HONG - xem chi tiet o tren
)
exit /b %KQ%
