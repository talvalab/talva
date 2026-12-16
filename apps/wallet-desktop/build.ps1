# Execute in the x64 VS Developer PowerShell with the exact trusted OpenSSL build.
$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
  $root=$env:OPENSSL_ROOT_DIR
  if (!$root -or !(Test-Path "$root\include\openssl\evp.h") -or !(Test-Path "$root\bin\libcrypto-3-x64.dll")) {
    throw 'OPENSSL_ROOT_DIR must contain include, lib and bin directories'
  }
  New-Item -ItemType Directory -Force .build | Out-Null
  Copy-Item -LiteralPath "$root\bin\libcrypto-3-x64.dll" -Destination .build
  rc.exe /nologo /fo .build\dialog.res src\dialog.rc
  if ($LASTEXITCODE) {throw 'Compile failed: native dialog'}
  function Compile($Source,$Name,$Resources=@()) {
    cl.exe /nologo /EHsc /std:c++20 /utf-8 /W4 /O2 /guard:cf /I"$root\include" "$Source.cpp" "/Fo.build\$Name.obj" "/Fe.build\$Name.exe" @Resources /link "/LIBPATH:$root\lib" libcrypto.lib user32.lib
    if ($LASTEXITCODE) {throw "Compile failed: $Name"}
  }
  Compile 'src\main' 'talva-wallet' @('.build\dialog.res')
  Compile 'tests\vault' 'vault-test'
  Compile 'src\host' 'talva-connect'
  & .\.build\talva-wallet.exe --dialog-resource-test
  if ($LASTEXITCODE) {throw 'Native approval resource verification failed'}
  node tests/run.ts
  if ($LASTEXITCODE) {throw 'Native verification failed'}
} finally { Pop-Location }
