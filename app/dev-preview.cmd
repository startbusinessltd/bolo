@echo off
rem Local preview: API on 8787, web on 5199 (the preview pane sets PORT, which the API would otherwise take).
rem HEALTH_KEY and QUIZ_MIN_MS_PER_Q are for the local QA scripts only; never set them like this in production.
cd /d "%~dp0"
set PORT=8787
set HEALTH_KEY=qa-health
set QUIZ_MIN_MS_PER_Q=20
npm run dev
