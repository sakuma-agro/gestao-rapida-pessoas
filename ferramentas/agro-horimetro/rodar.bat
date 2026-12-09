@echo off
REM Gera o arquivo de horimetro do Agro para importar no LOP.
REM Chamado todo dia pelo Agendador de Tarefas do Windows.
chcp 65001 >nul
set PASTA=%~dp0
"C:\Users\Sakuma\AppData\Local\Programs\Python\Python312\python.exe" "%PASTA%agro_horimetro.py" >> "%PASTA%ultima-execucao.log" 2>&1
exit /b %errorlevel%
