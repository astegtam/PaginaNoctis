$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Join-Path $PSScriptRoot '../src')
$names = 'GOTOOLCHAIN','GOPROXY','GOWORK','GOENV','CGO_ENABLED','GOOS','GOARCH','GOAMD64','GOFLAGS','GOEXPERIMENT'
$old = @{}
foreach ($name in $names) { $old[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
    $env:GOTOOLCHAIN = 'local'
    $env:GOPROXY = 'off'
    $env:GOWORK = 'off'
    $env:GOENV = 'off'
    $env:CGO_ENABLED = '0'
    $env:GOOS = 'windows'
    $env:GOARCH = 'amd64'
    $env:GOAMD64 = 'v1'
    $env:GOFLAGS = ''
    $env:GOEXPERIMENT = ''
    New-Item -ItemType Directory -Force -Path ../Windows/dist | Out-Null
    go tool goversioninfo -64 -o resource_windows_amd64.syso versioninfo.json
    if ($LASTEXITCODE -ne 0) { throw 'Resource generation failed.' }
    go build -mod=vendor -trimpath -buildvcs=false '-ldflags=-s -w -H=windowsgui -buildid=' -o ../Windows/dist/PaginaNoctis.exe .
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    Get-FileHash -Algorithm SHA256 ../Windows/dist/PaginaNoctis.exe
} finally {
    Remove-Item -LiteralPath resource_windows_amd64.syso -Force -ErrorAction SilentlyContinue
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $old[$name], 'Process') }
    Pop-Location
}
