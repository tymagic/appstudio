param([ValidateSet("Quote","Plan","Check","Apply")][string]$Action="Quote",[string]$AdminIP="")
$ErrorActionPreference="Stop"
Set-Location $PSScriptRoot
$base=Join-Path $env:LOCALAPPDATA 'AppStudio-Tencent'
$store=Join-Path $base 'cam.dpapi'
if(Test-Path $store){
 $data=Get-Content -Raw -LiteralPath $store | ConvertFrom-Json
 foreach($name in "TENCENTCLOUD_SECRET_ID","TENCENTCLOUD_SECRET_KEY","TENCENTCLOUD_SECURITY_TOKEN"){
  if($data.$name){
   $secure=ConvertTo-SecureString $data.$name
   [Environment]::SetEnvironmentVariable($name,([System.Net.NetworkCredential]::new("",$secure)).Password,"Process")
  }
 }
}
if(!$env:TENCENTCLOUD_SECRET_ID -or !$env:TENCENTCLOUD_SECRET_KEY){throw "Tencent CAM credentials missing. Run Configure-Tencent.cmd locally."}
if($Action -eq 'Check'){Write-Host 'Credentials loaded (not authenticated)';exit 0}
if($Action -eq 'Quote'){
 & node quote.mjs
 exit $LASTEXITCODE
}
$tf=Join-Path $PSScriptRoot '../../../work/tfbin/terraform.exe'
if(!(Test-Path $tf)){$tf=(Get-Command terraform).Source}
New-Item -ItemType Directory -Force -Path $base|Out-Null
$ssh=Join-Path $base 'studio_rsa'
$env:CHECKPOINT_DISABLE='1'
if (!(Test-Path .terraform)){
 & $tf init -input=false
 if($LASTEXITCODE){throw 'Terraform init failed'}
}
if ($Action -eq 'Plan'){
 & node quote.mjs
 if($LASTEXITCODE){throw 'Quote failed; plan blocked'}
 & tar.exe -cf release.tar -C .. index.html app.js runtime.js style.css agents.mjs server.mjs Dockerfile .dockerignore compose.yaml compose.hy.yaml engine.mjs queue.mjs errors.mjs quota.mjs template-snapshot.mjs home-ideas.txt infra/drain.mjs check.mjs frame-html.mjs acceptance.mjs project-contract.mjs Dockerfile.verify verify.mjs package.json package-lock.json dist assets src
 if($LASTEXITCODE){throw 'Packaging failed'}
 if(!(Test-Path $ssh)){
  & ssh-keygen.exe -q -t rsa -b 3072 -f $ssh -N '""' -C appstudio
  if($LASTEXITCODE){throw 'Could not create deployment key'}
 }
 if(!$AdminIP){$AdminIP=(curl.exe -4 -fsS --noproxy '*' --max-time 12 'https://checkip.amazonaws.com').Trim()}
 if(!($AdminIP -as [ipaddress]) -or $AdminIP -notmatch '^[0-9.]+$'){throw 'Invalid SSH source IPv4'}
 $env:TF_VAR_admin_cidr="$AdminIP/32"
 $env:TF_VAR_key_path=$ssh.Replace('\','/')
 & $tf plan -input=false '-out=studio.plan'
 if($LASTEXITCODE){throw 'Plan failed'}
 exit 0
}

if($Action -eq 'Apply'){
 if(!(Test-Path studio.plan) -or ((Get-Date)-(Get-Item studio.plan).LastWriteTime).TotalMinutes -gt 10){throw 'Run a fresh Plan first'}
 & node quote.mjs
 if($LASTEXITCODE){throw 'Quote failed; apply blocked'}
 & $tf apply -input=false studio.plan
 if($LASTEXITCODE){throw 'Inspect CVM and timer immediately. Do not recreate an existing instance.'}
}

