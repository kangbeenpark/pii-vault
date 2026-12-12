@echo off
chcp 65001 >nul
rem 개인정보 금고 설치 (윈도우). 더블클릭으로 실행합니다.
setlocal
cd /d "%~dp0"
set "HERE=%CD%"
set "APP=%USERPROFILE%\.4242lab\pii-vault"
set "VAULT=%USERPROFILE%\Documents\개인정보금고"

echo.
echo 개인정보 금고를 설치합니다.

where node >nul 2>&1 || (start "" "https://nodejs.org/ko/download" & echo Node.js가 없습니다. 열린 누리집에서 LTS 버전을 설치한 뒤 다시 실행하세요. & goto :fail)
where claude >nul 2>&1 || (echo Claude Code가 없습니다. https://claude.com/claude-code 에서 Claude Code를 먼저 설치하세요. & goto :fail)
if not exist "%HERE%\plugin\.claude-plugin\plugin.json" (echo plugin 폴더를 찾지 못했습니다. 압축을 푼 폴더 안에서 실행하세요. & goto :fail)

if exist "%APP%\plugin" rmdir /s /q "%APP%\plugin"
mkdir "%APP%" 2>nul
xcopy "%HERE%\plugin" "%APP%\plugin\" /e /i /q /y >nul || (echo 프로그램을 복사하지 못했습니다. & goto :fail)
echo 1/4 프로그램을 복사했습니다: %APP%

claude plugin marketplace list 2>nul | findstr /c:"4242lab" >nul && (call claude plugin marketplace update 4242lab >nul 2>&1) || (call claude plugin marketplace add "%APP%\plugin" >nul 2>&1)
claude plugin list 2>nul | findstr /c:"pii-vault@4242lab" >nul && (call claude plugin update pii-vault@4242lab >nul 2>&1) || (call claude plugin install pii-vault@4242lab >nul 2>&1)
claude plugin list 2>nul | findstr /c:"pii-vault@4242lab" >nul || (echo 플러그인을 설치하지 못했습니다. & goto :fail)
echo 2/4 Claude Code에 개인정보 금고를 등록했습니다.

if not exist "%VAULT%" mkdir "%VAULT%"
node -e "require(process.argv[1]).init(process.argv[2])" "%APP%\plugin\server\engine.js" "%VAULT%" || (echo 금고 폴더를 만들지 못했습니다. & goto :fail)
echo 3/4 금고 폴더를 만들었습니다: %VAULT%

set "LINK=%USERPROFILE%\Desktop\개인정보 금고 열기.bat"
> "%LINK%" echo @echo off
>> "%LINK%" echo chcp 65001 ^>nul
>> "%LINK%" echo cd /d "%VAULT%"
>> "%LINK%" echo start "" "%VAULT%\개인정보_원본"
>> "%LINK%" echo node "%APP%\plugin\proxy\start.js" "%VAULT%" "/pii-vault:금고-시작"
echo 4/4 바탕화면에 '개인정보 금고 열기' 바로가기를 만들었습니다.

echo.
echo 설치를 마쳤습니다.
echo - 바탕화면의 '개인정보 금고 열기'를 더블클릭하면 금고 폴더에서 Claude Code가 열립니다.
echo   이렇게 열면 서버에는 가명만 가고, 화면에는 원래 이름이 보입니다.
echo - 실제 자료는 열린 개인정보_원본 폴더에 넣습니다.
echo - 개인 요금제(Pro, Max)라면 claude.ai 설정 ^> 개인정보 보호에서 'Claude 개선에 도움' 항목을 끄세요.
pause
exit /b 0

:fail
echo.
echo 설치를 멈췄습니다.
pause
exit /b 1
