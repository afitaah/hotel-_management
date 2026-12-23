@echo off
setlocal
cd /d "%~dp0"
if not exist ".local\postgres\PG_VERSION" (
  echo No local database found. See DEVELOPER_GUIDE.md section 4 for first setup.
  exit /b 1
)
pg_isready -q -h 127.0.0.1 -p 55432 -U hms_app -d hms
if errorlevel 1 (
  pg_ctl start -D ".local\postgres" -l ".local\postgres.log" -o "-h 127.0.0.1 -p 55432" -w || exit /b 1
)
pg_isready -h 127.0.0.1 -p 55432 -U hms_app -d hms || exit /b 1
set "DATABASE_URL="
set "HTTP_ADDR=127.0.0.1:8080"
set "HMS_API_TARGET=http://127.0.0.1:8080"
node scripts/check-local.mjs
set "HMS_STATUS=%errorlevel%"
if "%HMS_STATUS%"=="3" exit /b 0
if not "%HMS_STATUS%"=="0" if not "%HMS_STATUS%"=="2" exit /b 1
if not exist "frontend\node_modules\vite\bin\vite.js" (
  call npm.cmd --prefix frontend ci || exit /b 1
)
if "%HMS_STATUS%"=="2" goto frontend
cd backend
go build -o ..\.local\hotelhub-local.exe ./cmd/api || exit /b 1
start "HotelHub API" /b "..\.local\hotelhub-local.exe"
cd ..
node scripts/check-local.mjs wait || exit /b 1
:frontend
cd frontend
echo Open http://127.0.0.1:5173 when Vite is ready. Keep this terminal open.
node node_modules\vite\bin\vite.js
