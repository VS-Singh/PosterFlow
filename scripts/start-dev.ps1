# Starts the PosterFlow dev server on http://localhost:3000.
# Makes sure Node.js is on PATH even in shells opened before Node was installed.
$node = Join-Path $env:ProgramFiles 'nodejs'
if (Test-Path $node) { $env:Path = "$node;$env:Path" }
Set-Location (Join-Path $PSScriptRoot '..')
npm run dev
