@echo off
echo Starting Feder Notes Desktop...

if exist "dist_electron\win-unpacked\Feder Notes.exe" (
    echo Launching Production Build...
    start "" "dist_electron\win-unpacked\Feder Notes.exe"
) else (
    echo Production build not found. Starting in Development Mode...
    echo ^(Note: Close the terminal to stop the app^)
    npm run electron:dev
)
