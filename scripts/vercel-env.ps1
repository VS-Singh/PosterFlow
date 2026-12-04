# Copies the production environment variables from .env.local to the linked
# Vercel project WITHOUT printing any value.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\vercel-env.ps1 -AppUrl https://your-project.vercel.app
#
# - NEXT_PUBLIC_APP_URL is set to -AppUrl (the production URL), not the localhost value.
# - Server secrets are stored as Vercel "sensitive" variables (cannot be read back in the dashboard).
# - DEMO_PASSWORD is never uploaded.
# - TOKEN_ENCRYPTION_KEY is copied unchanged so production can decrypt the Google Drive
#   connection already stored in Supabase (no need to reconnect Drive).
param(
  [Parameter(Mandatory = $true)][string]$AppUrl
)
$ErrorActionPreference = 'Stop'
$node = Join-Path $env:ProgramFiles 'nodejs'
if (Test-Path $node) { $env:Path = "$node;$env:Path" }
Set-Location (Join-Path $PSScriptRoot '..')

if (-not (Test-Path '.vercel\project.json')) { throw 'This folder is not linked to a Vercel project yet. Run: npx vercel link' }
$AppUrl = $AppUrl.TrimEnd('/')
if ($AppUrl -notmatch '^https://[a-z0-9.-]+$') { throw "AppUrl must look like https://name.vercel.app (got $AppUrl)" }

$vars = @{}
foreach ($line in Get-Content '.env.local') {
  if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') { $vars[$Matches[1]] = $Matches[2].Trim() }
}
$vars['NEXT_PUBLIC_APP_URL'] = $AppUrl

$public = @('NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'APP_TIMEZONE', 'DAILY_UPLOAD_LIMIT', 'VIDEO_MAX_MB', 'VIDEO_DAILY_UPLOAD_LIMIT')
$secret = @('SUPABASE_SERVICE_ROLE_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'TOKEN_ENCRYPTION_KEY')
$required = @('NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'TOKEN_ENCRYPTION_KEY')
foreach ($r in $required) { if (-not $vars[$r]) { throw "$r is missing in .env.local" } }

$tmp = [IO.Path]::GetTempFileName()
try {
  foreach ($name in ($public + $secret)) {
    if (-not $vars.ContainsKey($name) -or -not $vars[$name]) { continue }
    # Value goes through a temp file (no trailing newline) – never on the command line or screen.
    [IO.File]::WriteAllText($tmp, $vars[$name])
    $flags = if ($secret -contains $name) { '--sensitive' } else { '' }
    cmd /c "npx --yes vercel@latest env add $name production --force $flags < `"$tmp`" >nul 2>&1"
    if ($LASTEXITCODE -ne 0) { Write-Host "FAILED  $name" -ForegroundColor Red; $failed = $true } else { Write-Host "set     $name" -ForegroundColor Green }
  }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}
if ($failed) { Write-Host 'Some variables failed. Check you are logged in (npx vercel whoami) and try again.' -ForegroundColor Yellow; exit 1 }
Write-Host "Done. NEXT_PUBLIC_APP_URL = $AppUrl" -ForegroundColor Green
