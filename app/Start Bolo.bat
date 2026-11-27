@echo off
rem Starts Mithi v2 Flash TTS, the Bolo API and the web app, then opens the browser.
set MITHI_MODEL_DIR=D:\frontend\mithi-tts\model
cd /d D:\frontend\bolo-language-tutor\app
start "Mithi v2 Flash TTS" /min cmd /c "D:\frontend\mithi-tts\.venv\Scripts\python.exe server\mithi\mithi_server.py"
start "Bolo API" /min cmd /c "node server\index.js"
start "" cmd /c "timeout /t 6 >nul && start http://127.0.0.1:5199"
echo Bolo is starting on http://127.0.0.1:5199  (voice is ready about 1 minute after Mithi loads)
echo Sign-in on this PC shows the code on screen (no SMS is sent without the Fast2SMS key).
npm run web
