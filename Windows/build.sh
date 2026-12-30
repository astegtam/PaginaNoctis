#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../src"
export GOTOOLCHAIN=local GOPROXY=off GOWORK=off GOENV=off CGO_ENABLED=0
unset GOOS GOARCH GOFLAGS GOEXPERIMENT
export GOAMD64=v1
mkdir -p ../Windows/dist
trap 'rm -f resource_windows_amd64.syso' EXIT
go tool goversioninfo -64 -o resource_windows_amd64.syso versioninfo.json
GOOS=windows GOARCH=amd64 go build -mod=vendor -trimpath -buildvcs=false -ldflags="-s -w -H=windowsgui -buildid=" -o ../Windows/dist/PaginaNoctis.exe .
sha256sum ../Windows/dist/PaginaNoctis.exe
