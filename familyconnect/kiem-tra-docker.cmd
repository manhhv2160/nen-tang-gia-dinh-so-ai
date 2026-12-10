@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================================
echo  KIEM TRA community-service BANG DOCKER
echo  (build image - chay container - goi thu API - in ket qua)
echo ============================================================
echo.

where docker >nul 2>nul
if errorlevel 1 goto :khong_co_docker

docker info >nul 2>nul
if errorlevel 1 goto :docker_chua_chay

echo [1/6] Build image tu services\community-service\Dockerfile ...
docker build -t familyconnect/community-service:local -f services/community-service/Dockerfile .
if errorlevel 1 goto :loi_build

echo [2/6] Don dep lan chay truoc ...
docker rm -f fc-smoke-community fc-smoke-db >nul 2>nul
docker network rm fc-smoke >nul 2>nul
docker network create fc-smoke >nul
if errorlevel 1 goto :loi_mang

echo [3/6] Khoi dong PostgreSQL tam (nap schema trong db\init) ...
docker run -d --name fc-smoke-db --network fc-smoke -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -v "%CD%\db\init:/docker-entrypoint-initdb.d:ro" postgres:16-alpine >nul
if errorlevel 1 goto :loi_db

echo       cho PostgreSQL san sang ...
set /a lan=0
:cho_db
set /a lan+=1
docker exec fc-smoke-db pg_isready -U postgres -d postgres >nul 2>nul
if not errorlevel 1 goto :db_ok
if %lan% geq 45 goto :loi_db_timeout
ping -n 3 127.0.0.1 >nul
goto :cho_db
:db_ok
echo       PostgreSQL da san sang.

echo [4/6] Chay community-service trong container ...
docker run -d --name fc-smoke-community --network fc-smoke -e PORT=3003 -e DATABASE_URL=postgres://community_svc:community_dev_pw@fc-smoke-db:5432/community_db -e GENEALOGY_URL=http://127.0.0.1:9 -e REPORT_URL=http://127.0.0.1:9 familyconnect/community-service:local >nul
if errorlevel 1 goto :loi_service

echo       cho service tra loi /health ...
set /a lan=0
:cho_service
set /a lan+=1
docker exec fc-smoke-community node -e "fetch('http://127.0.0.1:3003/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>nul
if not errorlevel 1 goto :service_ok
if %lan% geq 30 goto :loi_service_timeout
ping -n 3 127.0.0.1 >nul
goto :cho_service
:service_ok
echo       service da san sang.

echo [5/6] Kiem tra API ...
docker cp "%CD%\scripts\smoke-docker.mjs" fc-smoke-community:/tmp/smoke.mjs >nul
docker exec fc-smoke-community node /tmp/smoke.mjs
set "KQ=%ERRORLEVEL%"

echo.
echo [6/6] Log cua service:
docker logs --tail 15 fc-smoke-community

echo.
echo === Container dang chay (chup anh bang chung) ===
docker ps --filter name=fc-smoke --format "table {{.Names}}	{{.Status}}"

echo.
if "%KQ%"=="0" echo KET LUAN: SERVICE HOAT DONG DUNG
if not "%KQ%"=="0" echo KET LUAN: CO CA SAI - xem ket qua ben tren
echo.
echo Don dep khi xong:
echo   docker rm -f fc-smoke-community fc-smoke-db ^&^& docker network rm fc-smoke
echo.
pause
exit /b %KQ%

:khong_co_docker
echo [LOI] Khong tim thay lenh "docker".
echo       May nay chua cai Docker Desktop. Xem docs\kiem-tra-docker.md muc 2.
goto :ket

:docker_chua_chay
echo [LOI] Da cai Docker nhung Docker Desktop chua chay.
echo       Mo Docker Desktop, cho den khi hien "Engine running" roi chay lai.
goto :ket

:loi_build
echo [LOI] Build image that bai. Xem loi o tren.
goto :ket

:loi_mang
echo [LOI] Khong tao duoc docker network fc-smoke.
goto :ket

:loi_db
echo [LOI] Khong chay duoc container PostgreSQL.
goto :ket

:loi_db_timeout
echo [LOI] PostgreSQL khong san sang sau 90 giay. Xem: docker logs fc-smoke-db
goto :ket

:loi_service
echo [LOI] Khong chay duoc container community-service.
goto :ket

:loi_service_timeout
echo [LOI] Service khong tra loi /health sau 60 giay. Xem: docker logs fc-smoke-community
goto :ket

:ket
echo.
pause
exit /b 1
