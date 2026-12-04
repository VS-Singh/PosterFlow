# Writes your Supabase URL and keys into .env.local.
# Values are typed at the prompts and never echoed back.
$ErrorActionPreference = 'Stop'
$f = Join-Path $PSScriptRoot '..\.env.local'
if (-not (Test-Path $f)) { Copy-Item (Join-Path $PSScriptRoot '..\.env.example') $f }

$url = (Read-Host 'Supabase Project URL (https://xxxx.supabase.co)').Trim().TrimEnd('/')
if ($url -notmatch '^https://[a-z0-9]+\.supabase\.co$') {
  Write-Host "That does not look like a Supabase project URL (expected https://<ref>.supabase.co). Nothing was saved." -ForegroundColor Red
  return
}
$anon = (Read-Host 'anon / publishable key').Trim()
$sec = Read-Host 'service_role / secret key (hidden)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
try { $svc = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }

if ($anon.Length -lt 20 -or $svc.Length -lt 20) {
  Write-Host 'One of the keys looks too short. Nothing was saved.' -ForegroundColor Red
  return
}
if ($anon -eq $svc) {
  Write-Host 'The anon key and the service_role key are identical - copy each one separately. Nothing was saved.' -ForegroundColor Red
  return
}

$lines = Get-Content $f
$lines = $lines | ForEach-Object {
  if ($_ -like 'NEXT_PUBLIC_SUPABASE_URL=*') { "NEXT_PUBLIC_SUPABASE_URL=$url" }
  elseif ($_ -like 'NEXT_PUBLIC_SUPABASE_ANON_KEY=*') { "NEXT_PUBLIC_SUPABASE_ANON_KEY=$anon" }
  elseif ($_ -like 'SUPABASE_SERVICE_ROLE_KEY=*') { "SUPABASE_SERVICE_ROLE_KEY=$svc" }
  else { $_ }
}
[IO.File]::WriteAllLines((Resolve-Path $f), $lines)
Write-Host "Saved Supabase URL and both keys to $((Resolve-Path $f).Path)" -ForegroundColor Green
