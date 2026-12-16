# Windows user-scoped TPM key. No private material leaves the provider.
param(
  [Parameter(Mandatory=$true)]
  [ValidateSet('Enroll','Public','Sign')]
  [string]$Operation,
  [Parameter(Mandatory=$true)]
  [ValidatePattern('^Talva-SSH-[0-9a-f]{24}$')]
  [string]$Name
)
$ErrorActionPreference='Stop'
$provider=[System.Security.Cryptography.CngProvider]::new('Microsoft Platform Crypto Provider')
if ($Operation -eq 'Enroll') {
    if ([System.Security.Cryptography.CngKey]::Exists($Name,$provider)) { throw 'Choose a new key name.' }
    $parameters=[System.Security.Cryptography.CngKeyCreationParameters]::new()
    $parameters.Provider=$provider
    $parameters.ExportPolicy=[System.Security.Cryptography.CngExportPolicies]::None
    $key=[System.Security.Cryptography.CngKey]::Create([System.Security.Cryptography.CngAlgorithm]::ECDsaP256,$Name,$parameters)
    $key.Dispose()
}
$key=[System.Security.Cryptography.CngKey]::Open($Name,$provider)
try {
    if ($key.ExportPolicy -ne [System.Security.Cryptography.CngExportPolicies]::None -or $key.IsMachineKey -or
      $key.Provider.Provider -ne 'Microsoft Platform Crypto Provider' -or $key.KeySize -ne 256) {
        throw 'Unexpected key policy.'
    }
    if ($Operation -eq 'Sign') {
        $signer=[System.Security.Cryptography.ECDsaCng]::new($key)
        try {
            $hash=[Convert]::FromBase64String([Console]::ReadLine())
            if ($hash.Length -ne 32) { throw 'Invalid SSH digest length' }
            [Convert]::ToBase64String($signer.SignHash($hash))
        } finally { $signer.Dispose() }
    } else {
        $value=$key.Export([System.Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
        if ($value.Length -ne 72) { throw 'Unexpected public key type' }
        [Convert]::ToBase64String([byte[]]$value[8..71])
    }
} finally { $key.Dispose() }
