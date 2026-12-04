@echo off
setlocal EnableDelayedExpansion

REM Check for Administrator privileges
>nul 2>&1 "%SYSTEMROOT%\system32\cacls.exe" "%SYSTEMROOT%\system32\config\system"
if '%errorlevel%' NEQ '0' (
    echo Requesting Administrator privileges to compile app...
    goto UACPrompt
) else ( goto gotAdmin )

:UACPrompt
    echo Set UAC = CreateObject^("Shell.Application"^) > "%temp%\getadmin.vbs"
    echo UAC.ShellExecute "cmd.exe", "/c ""%~s0""", "", "runas", 1 >> "%temp%\getadmin.vbs"
    "%temp%\getadmin.vbs"
    del "%temp%\getadmin.vbs"
    exit /B

:gotAdmin
    pushd "%CD%"
    CD /D "%~dp0"

echo ==========================================
echo       FEDER NOTES DESKTOP BUILDER
echo ==========================================
echo.

if not exist "node_modules\" (
    echo node_modules not found. Installing dependencies...
    call npm install
    if %errorlevel% NEQ 0 (
        echo Failed to install dependencies.
        pause
        exit /b %errorlevel%
    )
)

echo Cleaning previous builds...
rmdir /s /q dist_electron 2>nul
rmdir /s /q dist 2>nul
echo.

echo Starting build process...
call npm run electron:build

if %errorlevel% NEQ 0 (
    echo ==========================================
    echo         BUILD FAILED
    echo ==========================================
    pause
    exit /b %errorlevel%
)

if not exist "download_installer" mkdir "download_installer"
for %%f in (dist_electron\*.exe) do (
    echo Found installer: %%~nxf
    copy /Y "%%f" "download_installer\" >nul
)

echo ==========================================
echo         BUILD SUCCESSFUL
echo ==========================================
pause
