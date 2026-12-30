@echo off
chcp 65001 >nul
rem 一键打开智营云三件套：系统网页（HTML）+ 功能清单 V3（Excel）+ PRD（记事本可读）
start "" "%~dp0apps\pm\index.html"
start "" "%~dp0docs\智营云-设计院项目经营管理系统-产品功能清单-v3.xlsx"
start "" notepad.exe "%~dp0docs\设计院项目管理系统-PRD.md"
exit
