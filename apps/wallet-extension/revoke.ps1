$ErrorActionPreference='Stop'
$key='HKCU:\Software\Google\Chrome\NativeMessagingHosts\org.talva.devlink'
if (Test-Path $key) { Remove-Item -Path $key }
$account=Join-Path $env:LOCALAPPDATA 'TalvaDevLink\account.txt'
if (Test-Path $account) { Remove-Item -LiteralPath $account }
