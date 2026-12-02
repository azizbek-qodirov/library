@echo off
setlocal
cd /d "%~dp0.."

if defined GIT_BASH (
    if exist "%GIT_BASH%" (
        set "library_bash=%GIT_BASH%"
        goto run
    )
    echo GIT_BASH does not point to an existing bash.exe. 1>&2
    exit /b 1
)

for %%B in ("%ProgramFiles%\Git\bin\bash.exe" "%LocalAppData%\Programs\Git\bin\bash.exe" "%ProgramFiles(x86)%\Git\bin\bash.exe") do (
    if exist "%%~B" (
        set "library_bash=%%~B"
        goto run
    )
)

echo Git Bash was not found. Install Git for Windows, then reopen this terminal. 1>&2
echo For a custom installation, set GIT_BASH to the full path to Git's bash.exe. 1>&2
exit /b 1

:run
echo Starting the library using Git Bash...
"%library_bash%" scripts/dev.sh
exit /b %errorlevel%
