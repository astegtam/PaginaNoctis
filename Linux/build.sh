#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../src"
export GOTOOLCHAIN=local GOPROXY=off GOWORK=off GOENV=off CGO_ENABLED=0
unset GOFLAGS GOEXPERIMENT
export GOOS=linux GOARCH=amd64 GOAMD64=v1
mkdir -p ../Linux/dist
stage=$(mktemp -d)
trap 'rm -r -- "$stage"' EXIT
pkg="$stage/PaginaNoctis"
mkdir -p "$pkg"
go build -mod=vendor -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o "$pkg/pagina-noctis" .
cp ../docs/linux-package/{LINUX.md,README.md,THIRD_PARTY.md,ASSETS.md} ../LICENSE "$pkg/"
cp desktop/icon.png "$pkg/"
cp web/assets/{notices.txt,Noto-LICENSE.txt,franc-license.txt} "$pkg/"
mkdir "$pkg/licenses"
cp --parents desktop/ort/{LICENSE,ThirdPartyNotices.txt} web/vendor/{cmaps,djvu}/LICENSE web/vendor/standard_fonts/LICENSE_* web/vendor/ocr/*LICENSE.txt vendor/github.com/*/*/LICENSE* vendor/golang.org/x/*/LICENSE "$pkg/licenses/"
find "$pkg/licenses" -type d -exec chmod 755 {} +
find "$pkg/licenses" -type f -exec chmod 644 {} +
chmod 755 "$pkg" "$pkg/pagina-noctis"
chmod 644 "$pkg"/*.md "$pkg"/*.txt "$pkg/LICENSE" "$pkg/icon.png"
tar --sort=name --format=gnu --owner=0 --group=0 --numeric-owner --mtime=@0 -C "$stage" -cf - PaginaNoctis | gzip -n -6 >../Linux/dist/PaginaNoctis-linux-x64.tar.gz
sha256sum ../Linux/dist/PaginaNoctis-linux-x64.tar.gz
