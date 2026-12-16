#Requires -Version 7.2
param([switch]$SmokeTest)
$ErrorActionPreference='Stop'
if (!$IsWindows -or [Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') {
  throw 'Run Talva Wallet with PowerShell 7 on Windows in STA mode.'
}
Add-Type -AssemblyName PresentationFramework
$privateNode=Join-Path $PSScriptRoot 'runtime\node.exe'
$node=if (Test-Path -LiteralPath $privateNode -PathType Leaf) {$privateNode} else {(Get-Command node.exe -CommandType Application).Source}
$ui=[Windows.Markup.XamlReader]::Parse([IO.File]::ReadAllText("$PSScriptRoot\desktop.xaml"))
function Control($name) { $ui.FindName($name) }
(Control Rpc).Text=if ($env:TALVA_RPC) {$env:TALVA_RPC} else {'http://127.0.0.1:18545'}
(Control Pin).Text=[string]$env:TALVA_GENESIS
$labels=[ordered]@{
  status='Network status';create='Create vault';backup='Back up vault';recover='Recover vault'
  receive='Receive TLV';qr='Receive QR code';account='Balance and account';register='Register account'
  transfer='Send TLV';history='Transaction history';receipt='Check receipt';validators='Validators'
  delegate='Delegate TLV';undelegate='Undelegate TLV';claim='Claim rewards';withdraw='Withdraw stake'
}
$commands=@($labels.Keys)
$actions=Control Action
foreach ($name in $commands) {[void]$actions.Items.Add($labels[$name])}
$actions.Add_SelectionChanged({
  $cmd=$commands[$actions.SelectedIndex]
  foreach ($field in 'Target','Amount') {(Control $field).Clear()}
  (Control VaultGroup).Visibility=if ($cmd -in 'status','validators','receipt') {'Collapsed'} else {'Visible'}
  (Control TargetGroup).Visibility=if ($cmd -in 'transfer','delegate','undelegate','backup','recover','receipt') {'Visible'} else {'Collapsed'}
  (Control DestinationPicker).Visibility=if ($cmd -in 'backup','recover') {'Visible'} else {'Collapsed'}
  (Control AmountGroup).Visibility=if ($cmd -in 'transfer','delegate','undelegate') {'Visible'} else {'Collapsed'}
  (Control Run).Content=$labels[$cmd]
  (Control TargetLabel).Text=switch ($cmd) {
    'transfer' {'Recipient address'}
    'receipt' {'Transaction ID'}
    {$_ -in 'backup','recover'} {'New file path'}
    default {'Validator ID'}
  }
})
$actions.SelectedIndex=0
function Select-VaultFile($field,[bool]$destination){
  $picker=if($destination){[Microsoft.Win32.SaveFileDialog]::new()}else{[Microsoft.Win32.OpenFileDialog]::new()}
  $picker.Filter='Talva vault (*.vault)|*.vault|All files (*.*)|*.*'
  if($destination){$picker.DefaultExt='.vault';$picker.OverwritePrompt=$true}
  if($picker.ShowDialog($ui)){(Control $field).Text=$picker.FileName}
}
(Control VaultPicker).Add_Click({Select-VaultFile Vault ($commands[$actions.SelectedIndex] -eq 'create')})
(Control DestinationPicker).Add_Click({Select-VaultFile Target $true})
function Test-LocalVaultPath([string]$value){
  if($value -notmatch '^[A-Za-z]:\\[^:*?"<>|\x00-\x1f]+$'){return $false}
  $root=[IO.Path]::GetPathRoot($value)
  return ([IO.DriveInfo]::new($root).DriveType -eq [IO.DriveType]::Fixed)
}
$state=@{process=$null;output=$null;errors=$null;command=$null}
$timer=[Windows.Threading.DispatcherTimer]::new()
$timer.Interval=[TimeSpan]::FromMilliseconds(150)
$timer.Add_Tick({
  if (!$state.process -or !$state.process.HasExited -or !$state.output.IsCompleted -or !$state.errors.IsCompleted) {return}
  $timer.Stop()
  try {
    $output=$state.output.GetAwaiter().GetResult()
    $errors=$state.errors.GetAwaiter().GetResult()
    $code=$state.process.ExitCode
    $id=[regex]::Match($errors,'Transaction ID \(check receipt before any retry\): ([0-9a-f]{64})').Groups[1].Value
    (Control ResultTitle).Text=if($code) {'Not confirmed'} else {$labels[$state.command]}
    if($state.command -eq 'qr' -and !$code){
      (Control Result).TextWrapping='NoWrap'
      (Control Result).HorizontalScrollBarVisibility='Auto'
      (Control Result).FontSize=10
    }
    (Control Result).Text=if ($code) {
      ($output.Trim() + "`n" + $errors.Trim() + $(if($id){"`n`nCheck receipt for $id before retrying."})).Trim()
    } else {$output.TrimEnd()}
  }catch{
    (Control ResultTitle).Text='Result unavailable'
    (Control Result).Text='Check transaction history and receipts before retrying.'
  }finally{
    $state.process.Dispose();$state.process=$null
    (Control Run).IsEnabled=$true
  }
})
$ui.Add_Closing({param($sender,$eventArgs)
  if ($state.process){$eventArgs.Cancel=$true;(Control ResultTitle).Text='Finish or cancel the active operation first'}
})
(Control Run).Add_Click({
  if ($state.process){return}
  $process=$null
  try {
    $cmd=$commands[$actions.SelectedIndex]
    $info=[Diagnostics.ProcessStartInfo]::new($node)
    $info.UseShellExecute=$false
    $info.CreateNoWindow=$true
    $info.WorkingDirectory=$PSScriptRoot
    $info.RedirectStandardOutput=$true
    $info.RedirectStandardError=$true
    $info.StandardOutputEncoding=[Text.Encoding]::UTF8
    $info.StandardErrorEncoding=[Text.Encoding]::UTF8
    foreach ($arg in "$PSScriptRoot\wallet.ts",'--dialog',$cmd) {$info.ArgumentList.Add($arg)}
    foreach ($field in 'Vault','Target','Amount') {
      if ((Control ($field+'Group')).Visibility -eq 'Visible') {
        $value=(Control $field).Text.Trim()
        if (!$value) {throw "Missing $field"}
        if (($field -eq 'Vault' -or ($cmd -in 'backup','recover' -and $field -eq 'Target')) -and !(Test-LocalVaultPath $value)) {
          throw 'Use an absolute path on a fixed local drive.'
        }
        $info.ArgumentList.Add($value)
      }
    }
    $info.Environment['TALVA_RPC']=(Control Rpc).Text.Trim()
    $info.Environment['TALVA_GENESIS']=(Control Pin).Text.Trim()
    foreach ($key in 'NODE_OPTIONS','NODE_PATH','OPENSSL_CONF','OPENSSL_MODULES','OPENSSL_CONF_INCLUDE') {
      [void]$info.Environment.Remove($key)
    }
    (Control ResultTitle).Text='Operation in progress'
    (Control Result).Text='If requested, finish or cancel in the native Talva Wallet dialog.'
    (Control Result).TextWrapping='Wrap'
    (Control Result).HorizontalScrollBarVisibility='Disabled'
    (Control Result).FontSize=14
    (Control Run).IsEnabled=$false
    $process=[Diagnostics.Process]::Start($info)
    $state.output=$process.StandardOutput.ReadToEndAsync()
    $state.errors=$process.StandardError.ReadToEndAsync()
    $state.command=$cmd
    $state.process=$process
    $timer.Start()
  } catch {
    if ($process -and !$state.process){$process.Dispose()}
    (Control Run).IsEnabled=$true
    (Control ResultTitle).Text='Check the action'
    (Control Result).Text=$_.Exception.Message
  }
})
if($SmokeTest){
  foreach($name in $commands){
    $actions.SelectedIndex=[array]::IndexOf($commands,$name)
    if((Control Run).Content -ne $labels[$name]){throw "Action not wired: $name"}
    if(((Control VaultGroup).Visibility -eq 'Collapsed') -ne ($name -in 'status','validators','receipt')){throw "Bad vault field: $name"}
    if(((Control TargetGroup).Visibility -eq 'Visible') -ne ($name -in 'transfer','delegate','undelegate','backup','recover','receipt')){throw "Bad target field: $name"}
  }
  Write-Output 'PASS: WPF loaded and all 16 action forms are wired (no dialogs were operated)'
  return
}
[void]$ui.ShowDialog()
