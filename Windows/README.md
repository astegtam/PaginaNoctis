# Windows x64

1. [Download PaginaNoctis.exe](https://github.com/astegtam/PaginaNoctis/releases/download/windows/PaginaNoctis.exe) for Windows 10 or 11.
2. Check the [release checksum](https://github.com/astegtam/PaginaNoctis/releases/tag/windows), close any running copy and open the file from a permanent folder. The executable is unsigned.
3. Allow the first launch to download and verify Electron. For offline setup, see [Windows first launch](../docs/README.md#windows-first-launch).

## Build from the repository root

Use Go 1.26.12. Run `.\Windows\build.ps1` in PowerShell on Windows or `bash Windows/build.sh` on Linux. Both produce `Windows/dist/PaginaNoctis.exe` from the [shared source](../src/).

[Build and test details](../docs/)
