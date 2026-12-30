@echo off
setlocal
set "EXT_ID=com.textcomposer.panel"
set "SRC=%~dp0"
if "%SRC:~-1%"=="\" set "SRC=%SRC:~0,-1%"
set "DEST_ROOT=%APPDATA%\Adobe\CEP\extensions"
set "DEST=%DEST_ROOT%\%EXT_ID%"
set "REG_WARN=0"

:: Validate source payload before touching any existing installation
if not exist "%SRC%\CSXS\manifest.xml" (
    call :ShowError "Missing CSXS\manifest.xml next to Install.bat. Please extract the full folder before installing."
    exit /b 1
)
if not exist "%SRC%\client\index.html" (
    call :ShowError "Missing client\index.html next to Install.bat. Please extract the full folder before installing."
    exit /b 1
)
if not exist "%SRC%\host\index.jsx" (
    call :ShowError "Missing host\index.jsx next to Install.bat. Please extract the full folder before installing."
    exit /b 1
)
if not exist "%SRC%\package.json" (
    call :ShowError "Missing package.json next to Install.bat. Please extract the full folder before installing."
    exit /b 1
)

:: If already installed, offer a simple Reinstall / Uninstall / Cancel popup
if exist "%DEST%" (
    set "CHOICE="
    for /f "usebackq delims=" %%R in (`powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('Nyx Text Composer is already installed.' + [Environment]::NewLine + [Environment]::NewLine + 'YES = Reinstall / Update' + [Environment]::NewLine + 'NO = Uninstall' + [Environment]::NewLine + 'CANCEL = Close', 'Nyx Text Composer Installer', 'YesNoCancel', 'Question')"`) do set "CHOICE=%%R"
    if not defined CHOICE (
        call :ShowError "Could not read installer dialog selection. No changes were made."
        exit /b 1
    )
    if /i "%CHOICE%"=="Cancel" exit /b 0
    if /i "%CHOICE%"=="No" (
        rmdir "%DEST%" 2>nul
        if exist "%DEST%" rmdir /s /q "%DEST%" 2>nul
        if exist "%DEST%" (
            call :ShowError "Could not remove existing installation. Close After Effects and try again."
            exit /b 1
        )
        powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('Nyx Text Composer has been uninstalled.', 'Nyx Text Composer Installer', 'OK', 'Information')" >nul
        exit /b 0
    )
    if /i not "%CHOICE%"=="Yes" (
        call :ShowError "Unexpected installer dialog selection. No changes were made."
        exit /b 1
    )
    rmdir "%DEST%" 2>nul
    if exist "%DEST%" rmdir /s /q "%DEST%" 2>nul
    if exist "%DEST%" (
        call :ShowError "Could not remove existing installation. Close After Effects and try again."
        exit /b 1
    )
)

:: 1. Enable Adobe CEP PlayerDebugMode (AE 2022 - 2026+, CSXS 11-14)
for %%V in (11 12 13 14) do (
    reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
    if errorlevel 1 set "REG_WARN=1"
)

:: 2. Link extension folder (falls back to copy if needed)
if not exist "%DEST_ROOT%" (
    mkdir "%DEST_ROOT%" >nul 2>&1
    if errorlevel 1 (
        call :ShowError "Could not create CEP extensions folder: %DEST_ROOT%"
        exit /b 1
    )
)
mklink /J "%DEST%" "%SRC%" >nul 2>&1
if errorlevel 1 (
    if not exist "%DEST%" (
        mkdir "%DEST%" >nul 2>&1
        if errorlevel 1 (
            call :ShowError "Could not create extension folder: %DEST%"
            exit /b 1
        )
    )
    xcopy /E /I /Y /Q "%SRC%\CSXS" "%DEST%\CSXS" >nul
    if errorlevel 1 (
        call :ShowError "Failed copying CSXS folder to %DEST%."
        exit /b 1
    )
    xcopy /E /I /Y /Q "%SRC%\client" "%DEST%\client" >nul
    if errorlevel 1 (
        call :ShowError "Failed copying client folder to %DEST%."
        exit /b 1
    )
    xcopy /E /I /Y /Q "%SRC%\host" "%DEST%\host" >nul
    if errorlevel 1 (
        call :ShowError "Failed copying host folder to %DEST%."
        exit /b 1
    )
    copy /Y "%SRC%\package.json" "%DEST%\package.json" >nul
    if errorlevel 1 (
        call :ShowError "Failed copying package.json to %DEST%."
        exit /b 1
    )
)

if not exist "%DEST%\CSXS\manifest.xml" (
    call :ShowError "Installation verification failed: CSXS\manifest.xml not found in %DEST%."
    exit /b 1
)

:: 3. Done popup
if "%REG_WARN%"=="1" (
    powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('Nyx Text Composer files are installed, but enabling PlayerDebugMode returned a warning.' + [Environment]::NewLine + [Environment]::NewLine + 'Restart After Effects, then open:' + [Environment]::NewLine + 'Window > Extensions > Nyx Text Composer', 'Nyx Text Composer Installer', 'OK', 'Warning')" >nul
) else (
    powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('Nyx Text Composer is installed!' + [Environment]::NewLine + [Environment]::NewLine + 'Restart After Effects, then open:' + [Environment]::NewLine + 'Window > Extensions > Nyx Text Composer', 'Nyx Text Composer Installer', 'OK', 'Information')" >nul
)
exit /b 0

:ShowError
set "ERR_MSG=%~1"
powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show($env:ERR_MSG, 'Nyx Text Composer Installer', 'OK', 'Error')" >nul 2>&1
exit /b 0
