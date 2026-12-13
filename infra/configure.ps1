$ErrorActionPreference = 'Stop'
$store=Join-Path $env:LOCALAPPDATA 'AppStudio-Tencent'
New-Item -ItemType Directory -Force -Path $store | Out-Null
Write-Host 'Tencent Cloud CAM credentials - local Windows user only. Do not paste into chat.'
$id=Read-Host 'SecretId' -AsSecureString
$key=Read-Host 'SecretKey' -AsSecureString
$token=Read-Host 'Temporary session token (leave empty for non-temporary credentials)' -AsSecureString
if (!$id.Length -or !$key.Length){throw 'Missing credentials'}
$data=@{TENCENTCLOUD_SECRET_ID=($id | ConvertFrom-SecureString); TENCENTCLOUD_SECRET_KEY=($key | ConvertFrom-SecureString)}
if ($token.Length){$data['TENCENTCLOUD_SECURITY_TOKEN']=($token|ConvertFrom-SecureString)}
$data | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $store 'cam.dpapi') -Encoding ascii
Write-Host 'Saved using Windows DPAPI. No resources created.'
