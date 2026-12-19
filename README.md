# USB Health Toolkit (Windows 11 desktop)

Electron app: dashboard plus one tab per tool. Drive health score, SMART data, guided recovery order, safe confirmations.

Tabs: TestDisk, PhotoRec, ddrescue, F3, flakyflash, dosfstools, exfatprogs, ntfs-3g, e2fsprogs (badblocks), smartmontools, plus a Recovery Wizard.
libaums and libaums-ng are Android libraries and are not part of the desktop app.

## How it works
- Windows tools (TestDisk, PhotoRec, smartmontools, CHKDSK) run directly.
- Linux tools run in WSL2. The selected USB disk is attached with `wsl --mount ... --bare` only while a tool runs, then released.
- System and boot disks are blocked. Every action that changes data asks you to type ERASE.

## Build the .exe
Push this folder to a GitHub repo; the Actions workflow builds an installer and a portable .exe (artifact: USBHealthToolkit-windows).
Or locally: `npm install` then `npm run dist`. Run `npm start` to try it without packaging.

## First run
Run `scripts\setup.ps1` in an Administrator PowerShell (installs WSL2 tools, downloads TestDisk). Start the app as Administrator.

## Notes
- Not yet tested on real hardware. Command lines are written from each tool's documentation and may need small adjustments.
- Bad sectors: flakyflash blocks bad clusters on FAT32/exFAT, mkfs.fat -c does it for FAT32 format, Windows CHKDSK /R does it for NTFS.
- Licence: GPL-3.0-or-later (the tools it launches are GPL or similar).
