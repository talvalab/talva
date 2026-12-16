param([Parameter(Mandatory)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$AccountId)
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'TalvaDevLink'
$binary=(Resolve-Path "$PSScriptRoot\..\wallet-desktop\.build\talva-connect.exe").Path
New-Item -ItemType Directory -Force "$root\challenges" | Out-Null
Set-Content -Path "$root\account.txt" -Encoding ascii -Value "$ExtensionId $AccountId"
$manifest=Join-Path $root 'org.talva.devlink.json'
$json=@{ name='org.talva.devlink'; description='Talva public devnet address sharing'; path=$binary;
  type='stdio'; allowed_origins=@("chrome-extension://$ExtensionId/") }|ConvertTo-Json
[IO.File]::WriteAllText($manifest,$json,[Text.UTF8Encoding]::new($false))
$key='HKCU:\Software\Google\Chrome\NativeMessagingHosts\org.talva.devlink'
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $manifest
