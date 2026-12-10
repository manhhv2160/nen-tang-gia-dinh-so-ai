@echo off
chcp 65001 >nul
setlocal

rem ============================================================
rem  Tao user + database + schema + du lieu mau cho FamilyConnect
rem  Chay 1 lan sau khi cai PostgreSQL va da bat server (start-pg.cmd).
rem  Khong can Docker.
rem
rem  LUU Y: script cd vao thu muc chua file .sql roi truyen TEN FILE
rem  (khong truyen duong dan tuyet doi) - duong dan co dau tieng Viet
rem  se bi psql doc sai tren Windows.
rem ============================================================

if "%PG_BIN%"=="" set "PG_BIN=C:\Users\ADMIN\pgsql\bin"
set "PGHOST=localhost"
set "PGPORT=5432"
set "PSQL=%PG_BIN%\psql.exe"

if not exist "%PSQL%" (
  echo [LOI] Khong thay psql.exe tai %PSQL%
  echo       Dat bien PG_BIN tro toi thu muc bin cua PostgreSQL roi chay lai.
  exit /b 1
)

set "PROJ=%~dp0..\.."
set "INIT=%PROJ%\db\init"
set "DEV=%~dp0"

echo === [1/4] Tao user + database ===
set "PGUSER=postgres"
set "PGPASSWORD=postgres"
pushd "%INIT%"
"%PSQL%" -h %PGHOST% -p %PGPORT% -U postgres -d postgres -q -f 00-create-databases.sql 2>nul
popd
echo     (bo qua loi "already exists" la binh thuong)

echo.
echo === [2/4] Nap schema cho tung database ===
call :load auth_db      auth_svc      auth_dev_pw      10-auth.sql
call :load genealogy_db genealogy_svc genealogy_dev_pw 20-genealogy.sql
call :load community_db community_svc community_dev_pw 30-community.sql
call :load event_db     event_svc     event_dev_pw     40-event.sql
call :load heritage_db  heritage_svc  heritage_dev_pw  50-heritage.sql
call :load report_db    report_svc    report_dev_pw    60-report.sql

echo.
echo === [3/4] Database phu: community_test (npm test) + community_demo (demo API) ===
set "PGUSER=postgres"
set "PGPASSWORD=postgres"
call :mkdb community_test
call :mkdb community_demo

echo.
echo === [4/4] Du lieu mau cho demo (genealogy_db) ===
set "PGUSER=genealogy_svc"
set "PGPASSWORD=genealogy_dev_pw"
pushd "%DEV%"
"%PSQL%" -h %PGHOST% -p %PGPORT% -U genealogy_svc -d genealogy_db -q -f seed-demo.sql
popd

echo.
echo XONG. Database san sang cho: genealogy 3002, community 3003, report 3007.
exit /b 0

:mkdb
set "DBN=%~1"
"%PSQL%" -h %PGHOST% -p %PGPORT% -U postgres -d postgres -q -c "CREATE DATABASE %DBN% OWNER community_svc" >nul 2>nul
if errorlevel 1 (
  echo     - %DBN% da co
) else (
  echo     - da tao %DBN%
)
exit /b 0

:load
set "DB=%~1"
set "USR=%~2"
set "PWD_=%~3"
set "FILE=%~4"
set "PGUSER=%USR%"
set "PGPASSWORD=%PWD_%"
echo     - %DB% ^<- %FILE%
pushd "%INIT%"
"%PSQL%" -h %PGHOST% -p %PGPORT% -U %USR% -d %DB% -q -v ON_ERROR_STOP=0 -f %FILE% 2>nul
popd
exit /b 0
