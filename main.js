const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path'), fs = require('fs'), os = require('os');
const { TABS } = require('./tools');

let win, current = null;
const send = (t) => win && win.webContents.send('tool:out', t);
const clean = (b) => b.toString().replace(/\0/g, '');
const SAFE = /^[A-Za-z0-9 _.\-\\:\/()]*$/;

function ps(script) {
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc],
    { maxBuffer: 1 << 24, windowsHide: true }, (e, out) => res({ ok: !e, out: out || '' })));
}
function toolPath(rel) {
  const c = [path.join(process.resourcesPath || '', 'tools', rel), path.join(__dirname, 'tools', rel), path.join(path.dirname(process.execPath), 'tools', rel)];
  return c.find((p) => fs.existsSync(p));
}
function winExe(name) {
  if (name === 'testdisk') return toolPath('testdisk/testdisk_win.exe') || 'testdisk_win.exe';
  if (name === 'photorec') return toolPath('testdisk/photorec_win.exe') || 'photorec_win.exe';
  if (name === 'smartctl') return ['C:\\Program Files\\smartmontools\\bin\\smartctl.exe'].find(fs.existsSync) || toolPath('smartmontools/bin/smartctl.exe') || 'smartctl.exe';
  return name + '.exe';
}
function runProc(exe, args) {
  return new Promise((res) => {
    const c = spawn(exe, args, { windowsHide: true });
    current = c;
    c.stdout.on('data', (d) => send(clean(d)));
    c.stderr.on('data', (d) => send(clean(d)));
    c.on('error', (e) => { send(`\nCould not start ${exe}: ${e.message}\n`); res({ code: -1 }); });
    c.on('close', (code) => { current = null; res({ code }); });
  });
}
function wslSh(script) {
  return new Promise((res) => {
    let o = '';
    const c = spawn('wsl.exe', ['-u', 'root', '-e', 'sh', '-c', script], { windowsHide: true });
    c.stdout.on('data', (d) => (o += clean(d)));
    c.on('error', () => res({ code: -1, out: o }));
    c.on('close', (code) => res({ code, out: o }));
  });
}
async function runWsl(a, spec, v, n) {
  let dev = null;
  const drive = `\\\\.\\PHYSICALDRIVE${n}`;
  if (a.needsDisk) {
    const before = (await wslSh('lsblk -dno NAME')).out.split(/\s+/);
    const m = await runProc('wsl.exe', ['--mount', drive, '--bare']);
    if (m.code !== 0) return { error: 'Could not attach the drive to WSL2. Run the app as Administrator on Windows 11 with WSL2 installed (see Setup).' };
    await new Promise((r) => setTimeout(r, 1500));
    const after = (await wslSh('lsblk -dno NAME')).out.split(/\s+/);
    const nd = after.find((x) => x && !before.includes(x));
    if (!nd) { await runProc('wsl.exe', ['--unmount', drive]); return { error: 'The attached drive did not appear inside WSL2.' }; }
    dev = '/dev/' + nd;
  }
  try {
    let pre = '';
    for (const f of a.fields || []) if (f.type === 'path') pre += `P_${f.id}=$(wslpath -u '${v[f.id] || ''}'); `;
    let s = spec.script.replace(/\{path:(\w+)\}/g, '"$P_$1"').replace(/\{map:(\w+)\}/g, '"$P_$1.map"')
      .replace(/\{DEV\}/g, dev || '').replace(/\{PART\}/g, dev ? dev + '1' : '');
    send(`$ ${s}\n`);
    return await runProc('wsl.exe', ['-u', 'root', '-e', 'sh', '-c', pre + s]);
  } finally {
    if (a.needsDisk) { await runProc('wsl.exe', ['--unmount', drive]); await ps(`Set-Disk -Number ${n} -IsOffline $false -ErrorAction SilentlyContinue`); }
  }
}

ipcMain.handle('meta', () => TABS.map((t) => ({ ...t, actions: t.actions.map(({ build, ...a }) => a) })));
ipcMain.handle('open', (_e, u) => { if (/^https:\/\//.test(u)) shell.openExternal(u); });
ipcMain.handle('tool:stop', () => { if (current) current.kill(); });
ipcMain.handle('disks:list', async () => {
  const r = await ps(`Get-Disk | Select-Object Number,FriendlyName,SerialNumber,Size,IsSystem,IsBoot,@{n='BusType';e={"$($_.BusType)"}},@{n='PartitionStyle';e={"$($_.PartitionStyle)"}},@{n='HealthStatus';e={"$($_.HealthStatus)"}} | ConvertTo-Json -Compress`);
  try { const j = JSON.parse(r.out); return Array.isArray(j) ? j : [j]; } catch { return []; }
});
ipcMain.handle('smart:get', (_e, n) => new Promise((res) => {
  execFile(winExe('smartctl'), ['-a', '-j', '/dev/sd' + String.fromCharCode(97 + (n | 0))], { maxBuffer: 1 << 24 }, (_e2, out) => {
    try { res(JSON.parse(out)); } catch { res(null); }
  });
}));
ipcMain.handle('env:status', async () => {
  const exists = (p) => !!p && fs.existsSync(p);
  const smart = await new Promise((r) => execFile(winExe('smartctl'), ['--version'], (e) => r(!e)));
  const w = await wslSh('for t in f3probe f3write f3read f3fix flakyflash ddrescue mkfs.vfat fsck.fat mkfs.exfat fsck.exfat mkntfs ntfsfix badblocks mke2fs sfdisk; do command -v $t >/dev/null 2>&1 && echo $t; done');
  return { wsl: w.code === 0, wslTools: w.out.split(/\s+/).filter(Boolean), testdisk: exists(toolPath('testdisk/testdisk_win.exe')), photorec: exists(toolPath('testdisk/photorec_win.exe')), smartctl: smart };
});
ipcMain.handle('tool:run', async (_e, p) => {
  const t = TABS.find((x) => x.id === p.tab); const a = t && t.actions.find((x) => x.id === p.action);
  if (!a) return { error: 'Unknown action.' };
  const v = p.values || {};
  for (const k in v) if (typeof v[k] === 'string' && !SAFE.test(v[k])) return { error: `Field "${k}" contains characters that are not allowed.` };
  const n = Number.isInteger(p.diskNo) ? p.diskNo : null;
  if (a.needsDisk) {
    if (n === null) return { error: 'Choose a target drive first.' };
    const r = await ps(`$d=Get-Disk -Number ${n}; "$($d.IsSystem) $($d.IsBoot)"`);
    if (/True/.test(r.out)) return { error: 'That is a system or boot disk. Refusing to touch it.' };
  }
  const spec = a.build(v);
  const sub = (s) => String(s).replace(/\{DRIVE\}/g, `\\\\.\\PHYSICALDRIVE${n}`).replace(/\{N\}/g, n).replace(/\{SD\}/g, '/dev/sd' + String.fromCharCode(97 + (n | 0)));
  if (a.runner === 'console') {
    const bat = path.join(os.tmpdir(), `usbhealth_${Date.now()}.bat`);
    fs.writeFileSync(bat, `@echo off\r\n"${winExe(spec.exe)}" ${spec.args.map((x) => `"${sub(x)}"`).join(' ')}\r\npause\r\n`);
    await shell.openPath(bat);
    return { code: 0, note: 'Opened in a separate console window.' };
  }
  if (a.runner === 'win') { const args = spec.args.map(sub); send(`> ${spec.exe} ${args.join(' ')}\n`); return runProc(winExe(spec.exe), args); }
  return runWsl(a, spec, v, n);
});

app.whenReady().then(() => {
  win = new BrowserWindow({ width: 1240, height: 800, minWidth: 980, minHeight: 640, backgroundColor: '#0F1720', title: 'USB Health Toolkit',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  win.setMenuBarVisibility(false);
  win.loadFile('renderer/index.html');
});
app.on('window-all-closed', () => app.quit());
