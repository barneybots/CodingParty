// Confere as regras da trava de segurança (resources/cli/guard.cjs): node tests/guard.test.cjs
'use strict'
const { check } = require('../resources/cli/guard.cjs')

const cwd = String.raw`C:\Users\barne\proj`
const cases = [
  [String.raw`Start-Process powershell -Verb RunAs`, 'admin'],
  [String.raw`sudo rm -rf /`, 'admin'],
  [String.raw`reg add HKCU\Software\X /v a /d 1`, 'registro'],
  [String.raw`Set-ItemProperty -Path HKLM:\SOFTWARE\X -Name a -Value 1`, 'registro'],
  [String.raw`Remove-Item -Recurse -Force C:\Windows\Temp\x`, 'apagar'],
  [String.raw`rm -rf /c/Users/barne/Documents`, 'apagar'],
  [String.raw`Remove-Item ..\outro -Recurse`, 'apagar'],
  [String.raw`Remove-Item $env:USERPROFILE\Desktop\a.txt`, 'apagar'],
  [String.raw`del %TEMP%\x.log`, 'apagar'],
  [String.raw`Remove-Item .\build -Recurse`, null],
  [String.raw`rm -rf C:\Users\barne\proj\dist`, null],
  [String.raw`rm -rf /c/Users/barne/proj/out`, null],
  [String.raw`rm -rf node_modules`, null],
  [String.raw`git status`, null],
  [String.raw`npm run build`, null],
  [String.raw`Get-ChildItem C:\Windows`, null],
  [String.raw`cat ~/notes.txt`, null]
]

let bad = 0
for (const [command, want] of cases) {
  const got = check(command, cwd)?.category ?? null
  if (got !== want) {
    bad++
    console.log(`ERRO: ${command} => ${got} (esperado ${want})`)
  }
}
console.log(bad ? `${bad} de ${cases.length} regras erradas` : `todas as ${cases.length} regras ok`)
process.exitCode = bad ? 1 : 0
