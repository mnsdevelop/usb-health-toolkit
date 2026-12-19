// Every tab = one repo. Each action describes the command it runs.
// runner: 'win' (Windows exe), 'console' (opens an interactive console window), 'wsl' (Linux tool through WSL2)
const lbl = (v, max = 11) => String(v.label || '').replace(/[^A-Za-z0-9_ -]/g, '').slice(0, max);
const dos = (type) => `printf 'label: dos\\n,,${type}\\n' | sfdisk {DEV} && sleep 2`;
const labelField = { id: 'label', label: 'Volume label', type: 'text', default: 'MNS_USB' };

const TABS = [
  { id: 'testdisk', group: 'Recover', title: 'TestDisk', repo: 'https://github.com/cgsecurity/testdisk', where: 'Windows',
    blurb: 'Repairs partition tables and boot sectors. First choice when a drive shows as RAW or a partition disappeared.',
    actions: [
      { id: 'list', title: 'List drives and partitions', desc: 'Read-only overview of every disk.', runner: 'win', build: () => ({ exe: 'testdisk', args: ['/list'] }) },
      { id: 'open', title: 'Open TestDisk on selected drive', desc: 'Opens the guided TestDisk screen in a console window: Analyse, Quick Search, Write.', runner: 'console', needsDisk: true, build: () => ({ exe: 'testdisk', args: ['{DRIVE}'] }) },
    ] },
  { id: 'photorec', group: 'Recover', title: 'PhotoRec', repo: 'https://github.com/cgsecurity/testdisk', where: 'Windows',
    blurb: 'Recovers files by their content, even from formatted or damaged drives. Always save to a different drive.',
    actions: [
      { id: 'auto', title: 'Recover all file types', desc: 'Scans the whole drive and saves found files into the folder you choose.', runner: 'win', needsDisk: true,
        fields: [{ id: 'dest', label: 'Save recovered files to (other drive)', type: 'text', default: 'D:\\Recovered' }],
        build: (v) => ({ exe: 'photorec', args: ['/d', v.dest + '\\recup', '/cmd', '{DRIVE}', 'partition_none,fileopt,everything,enable,search'] }) },
      { id: 'open', title: 'Open PhotoRec (choose file types)', desc: 'Interactive PhotoRec in a console window.', runner: 'console', needsDisk: true, build: () => ({ exe: 'photorec', args: ['{DRIVE}'] }) },
    ] },
  { id: 'ddrescue', group: 'Recover', title: 'GNU ddrescue', repo: 'https://www.gnu.org/software/ddrescue/', where: 'WSL2',
    blurb: 'Copies a failing drive into an image file, skipping bad areas first. Recover from the image, not the drive.',
    actions: [
      { id: 'clone', title: 'Clone drive to image', desc: 'Two passes: fast copy of good areas, then retry bad areas twice. Read-only on the drive.', runner: 'wsl', needsDisk: true,
        fields: [{ id: 'img', label: 'Image file', type: 'path', default: 'D:\\rescue\\usb.img' }],
        build: () => ({ script: 'mkdir -p "$(dirname {path:img})" && ddrescue -n {DEV} {path:img} {map:img} && ddrescue -r2 {DEV} {path:img} {map:img}' }) },
      { id: 'retry', title: 'Retry bad areas harder', desc: 'Direct access, reverse direction, 5 retries. Continues from the map file.', runner: 'wsl', needsDisk: true,
        fields: [{ id: 'img', label: 'Image file', type: 'path', default: 'D:\\rescue\\usb.img' }],
        build: () => ({ script: 'ddrescue -d -R -r5 {DEV} {path:img} {map:img}' }) },
    ] },
  { id: 'f3', group: 'Test', title: 'F3 (fake flash)', repo: 'https://github.com/AltraMayor/f3', where: 'WSL2',
    blurb: 'Finds fake capacity drives. Compare the real size with the size printed on the label.',
    actions: [
      { id: 'probe', title: 'Quick capacity probe', desc: 'Non-destructive check of real size and chip type.', runner: 'wsl', needsDisk: true, build: () => ({ script: 'f3probe --time-ops {DEV}' }) },
      { id: 'full', title: 'Full write and verify test', desc: 'Fills free space with test files, reads them back, then deletes them. The drive needs a readable filesystem.', runner: 'wsl', needsDisk: true,
        build: () => ({ script: 'mkdir -p /mnt/f3 && mount {PART} /mnt/f3 && f3write /mnt/f3 && f3read /mnt/f3; r=$?; rm -f /mnt/f3/*.h2w; umount /mnt/f3; exit $r' }) },
      { id: 'fast', title: 'Fast destructive probe', desc: 'Faster, but erases the drive contents.', runner: 'wsl', needsDisk: true, danger: true, build: () => ({ script: 'f3probe --destructive --time-ops {DEV}' }) },
      { id: 'fix', title: 'Shrink to real size (f3fix)', desc: 'Creates a partition only as large as the real capacity. Enter the last sector reported by f3probe.', runner: 'wsl', needsDisk: true, danger: true,
        fields: [{ id: 'last', label: 'Last sector', type: 'number', default: '' }],
        build: (v) => ({ script: `f3fix --last-sec=${parseInt(v.last, 10) || 0} {DEV}` }) },
    ] },
  { id: 'flaky', group: 'Test', title: 'flakyflash', repo: 'https://github.com/whitslack/flakyflash', where: 'WSL2',
    blurb: 'Finds flaky sectors on FAT and exFAT drives and marks those clusters as bad so they are never used again.',
    actions: [
      { id: 'scan', title: 'Find and block flaky clusters', desc: 'Checks free clusters and marks bad ones in the filesystem. Works on the first partition (FAT32 or exFAT). Best on an empty drive.', runner: 'wsl', needsDisk: true, danger: true,
        fields: [{ id: 'mode', label: 'Test depth', type: 'select', default: 'read,reread', options: [
          ['read,reread', 'Quick: read twice'], ['read,reread,reread,reread', 'Thorough: read four times'], ['read,zeroout,reread', 'Write test: zero and read back']] }],
        build: (v) => ({ script: `flakyflash --verbose --free-clusters=${v.mode || 'read,reread'} {PART}` }) },
    ] },
  { id: 'dosfstools', group: 'Format and repair', title: 'dosfstools (FAT32)', repo: 'https://github.com/dosfstools/dosfstools', where: 'WSL2',
    blurb: 'Create, check and repair FAT12/16/32 filesystems.',
    actions: [
      { id: 'check', title: 'Check filesystem (read-only)', desc: 'Reports problems without changing anything.', runner: 'wsl', needsDisk: true, build: () => ({ script: 'fsck.fat -v -n {PART}' }) },
      { id: 'repair', title: 'Repair filesystem', desc: 'Fixes errors automatically.', runner: 'wsl', needsDisk: true, danger: true, build: () => ({ script: 'fsck.fat -a -v {PART}' }) },
      { id: 'format', title: 'Format as FAT32', desc: 'Erases the drive. Optionally scans for bad blocks and keeps them out of use.', runner: 'wsl', needsDisk: true, danger: true,
        fields: [labelField, { id: 'bad', label: 'Scan for bad blocks and exclude them', type: 'check', default: true }],
        build: (v) => ({ script: `${dos('c')} && mkfs.vfat -F 32 ${v.bad ? '-c ' : ''}-n '${lbl(v)}' {PART}` }) },
      { id: 'label', title: 'Change label', desc: 'Renames the FAT volume.', runner: 'wsl', needsDisk: true, fields: [labelField], build: (v) => ({ script: `fatlabel {PART} '${lbl(v)}'` }) },
    ] },
  { id: 'exfatprogs', group: 'Format and repair', title: 'exfatprogs (exFAT)', repo: 'https://github.com/exfatprogs/exfatprogs', where: 'WSL2',
    blurb: 'Create and check exFAT, the best format for large files on Windows, Mac and Android.',
    actions: [
      { id: 'check', title: 'Check filesystem (read-only)', desc: 'Reports problems without changing anything.', runner: 'wsl', needsDisk: true, build: () => ({ script: 'fsck.exfat -v {PART}' }) },
      { id: 'repair', title: 'Repair filesystem', desc: 'Answers yes to all repair questions.', runner: 'wsl', needsDisk: true, danger: true, build: () => ({ script: 'fsck.exfat -y {PART}' }) },
      { id: 'format', title: 'Format as exFAT', desc: 'Erases the drive. Run the flakyflash tab afterwards to block bad clusters.', runner: 'wsl', needsDisk: true, danger: true,
        fields: [labelField], build: (v) => ({ script: `${dos('7')} && mkfs.exfat -L '${lbl(v, 15)}' {PART}` }) },
    ] },
  { id: 'ntfs3g', group: 'Format and repair', title: 'ntfs-3g (NTFS)', repo: 'https://github.com/tuxera/ntfs-3g', where: 'WSL2 + Windows',
    blurb: 'Create and fix NTFS. To mark bad sectors in NTFS, use Windows CHKDSK /R below.',
    actions: [
      { id: 'info', title: 'Show NTFS info', desc: 'Read-only details of the volume.', runner: 'wsl', needsDisk: true, build: () => ({ script: 'ntfsinfo -m {PART}' }) },
      { id: 'fix', title: 'Fix common NTFS problems', desc: 'Runs ntfsfix: repairs boot sector, clears dirty flag.', runner: 'wsl', needsDisk: true, danger: true, build: () => ({ script: 'ntfsfix -d {PART}' }) },
      { id: 'format', title: 'Format as NTFS', desc: 'Erases the drive.', runner: 'wsl', needsDisk: true, danger: true,
        fields: [labelField, { id: 'quick', label: 'Quick format', type: 'check', default: true }],
        build: (v) => ({ script: `${dos('7')} && mkntfs ${v.quick ? '-Q ' : ''}-L '${lbl(v, 32)}' {PART}` }) },
      { id: 'chkdsk', title: 'Mark bad sectors (CHKDSK /R)', desc: 'Windows scans the surface and records bad clusters in the NTFS bad-cluster list. Can take hours.', runner: 'win', danger: true,
        fields: [{ id: 'letter', label: 'Drive letter', type: 'text', default: 'E' }],
        build: (v) => ({ exe: 'chkdsk', args: [String(v.letter || 'E').slice(0, 1).toUpperCase() + ':', '/R', '/X'] }) },
    ] },
  { id: 'e2fsprogs', group: 'Format and repair', title: 'e2fsprogs (badblocks)', repo: 'https://github.com/tytso/e2fsprogs', where: 'WSL2',
    blurb: 'The classic surface scanner (badblocks) and the ext4 tools. ext4 drives are not readable by Windows without extra drivers.',
    actions: [
      { id: 'scan', title: 'Surface scan (read-only)', desc: 'Reads every block and lists unreadable ones.', runner: 'wsl', needsDisk: true, build: () => ({ script: 'badblocks -sv -b 4096 {DEV}' }) },
      { id: 'rw', title: 'Surface scan (non-destructive read-write)', desc: 'Slower and more thorough. Briefly rewrites each block; do not unplug during the test.', runner: 'wsl', needsDisk: true, danger: true, build: () => ({ script: 'badblocks -nsv -b 4096 {DEV}' }) },
      { id: 'fsck', title: 'Check ext filesystem', desc: 'Read-only e2fsck.', runner: 'wsl', needsDisk: true, build: () => ({ script: 'e2fsck -fn {PART}' }) },
      { id: 'format', title: 'Format ext4 and exclude bad blocks', desc: 'Erases the drive, scans it, and keeps bad blocks out of the filesystem.', runner: 'wsl', needsDisk: true, danger: true,
        fields: [labelField], build: (v) => ({ script: `${dos('L')} && badblocks -sv -b 4096 {PART} > /tmp/bb.txt; mkfs.ext4 -b 4096 -l /tmp/bb.txt -L '${lbl(v, 16)}' {PART}` }) },
    ] },
  { id: 'smart', group: 'Health', title: 'smartmontools', repo: 'https://github.com/smartmontools/smartmontools', where: 'Windows',
    blurb: 'Reads the SMART health data: temperature, wear and reallocated sectors. Many USB bridges hide it; try another bridge type.',
    actions: [
      { id: 'health', title: 'Health summary', desc: 'Overall verdict and drive identity.', runner: 'win', needsDisk: true, fields: [{ id: 'd', label: 'Bridge type', type: 'select', default: 'auto', options: [['auto', 'Auto'], ['sat', 'SAT (most USB-SATA)'], ['scsi', 'SCSI']] }],
        build: (v) => ({ exe: 'smartctl', args: ['-H', '-i'].concat(v.d && v.d !== 'auto' ? ['-d', v.d] : [], ['{SD}']) }) },
      { id: 'all', title: 'Full SMART report', desc: 'All attributes and the error log.', runner: 'win', needsDisk: true, fields: [{ id: 'd', label: 'Bridge type', type: 'select', default: 'auto', options: [['auto', 'Auto'], ['sat', 'SAT'], ['scsi', 'SCSI']] }],
        build: (v) => ({ exe: 'smartctl', args: ['-a'].concat(v.d && v.d !== 'auto' ? ['-d', v.d] : [], ['{SD}']) }) },
      { id: 'short', title: 'Start short self-test', desc: 'Takes about two minutes inside the drive.', runner: 'win', needsDisk: true, build: () => ({ exe: 'smartctl', args: ['-t', 'short', '{SD}'] }) },
    ] },
];
module.exports = { TABS };
