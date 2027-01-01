const { app, BrowserWindow, ipcMain, dialog, Menu, net, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const engines = require('./engines');
const TITLE = fs.existsSync(path.join(__dirname, 'edition.json')) ? 'Lidraughts Frisian' : 'Lidraughts Desktop';
let mainWindow = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, backgroundColor: '#161512', title: TITLE,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  mainWindow = win;
  // the page restarts for a new board, another engine etc.; its engine processes must not live on
  win.webContents.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) { killRaw(); engines.stopPlay(); engines.stopLive(); require('./solve').stop(); } });
  win.webContents.on('render-process-gone', () => { killRaw(); engines.stopPlay(); engines.stopLive(); require('./solve').stop(); });
  win.loadFile(path.join(__dirname, process.argv.includes('--old') ? 'index.html' : 'ui2/index.html'));
}


// ---- lidraughts connection (only https://lidraughts.org) ----
const LD_HOST = 'https://lidraughts.org';
const ldFile = () => require('path').join(app.getPath('userData'), 'lidraughts-token.bin');
function ldToken() {
  try { const b = require('fs').readFileSync(ldFile()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8'); } catch { return ''; }
}
ipcMain.handle('ld:token-set', async (_e, t) => {
  const fs = require('fs');
  if (!t) { try { fs.writeFileSync(ldFile(), ''); } catch {} return true; }
  fs.writeFileSync(ldFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t) : Buffer.from(t, 'utf8')); return true;
});
ipcMain.handle('ld:has-token', async () => !!ldToken());
ipcMain.handle('ld:fetch', async (_e, p, opts) => {
  opts = opts || {};
  if (typeof p !== 'string' || !p.startsWith('/')) return { status: 0, text: 'bad path' };
  const headers = { 'User-Agent': 'LidraughtsDesktop' };
  if (opts.accept) headers.Accept = opts.accept;
  const t = opts.auth ? ldToken() : '';
  if (t) headers.Authorization = 'Bearer ' + t;
  try {
    const r = await net.fetch(LD_HOST + p, { headers });
    return { status: r.status, text: await r.text() };
  } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
});
ipcMain.handle('ld:open-token-page', async () => { shell.openExternal(LD_HOST + '/account/oauth/token/create'); return true; });


// ---- opening explorer data (move-prefix shards) ----
function explorerDirs(variant) {
  const path = require('path');
  return [path.join(path.dirname(process.execPath), 'explorer', variant), path.join(app.getPath('userData'), 'explorer', variant), path.join(__dirname, 'explorer', variant)];
}
ipcMain.handle('explorer:shard', async (_e, variant, name) => {
  const fs = require('fs'), path = require('path');
  if (!/^[a-z]+$/.test(variant) || !/^[\w-]+(x[\w-]+)?(_[\w-]+)?$/.test(name)) return null;
  for (const d of explorerDirs(variant)) {
    try { return fs.readFileSync(path.join(d, name + '.json'), 'utf8'); } catch {}
  }
  return null;
});

ipcMain.handle('explorer:game', async (_e, variant, off, len) => {
  const fs = require('fs'), path = require('path');
  if (!/^[a-z]+$/.test(variant) || !(off >= 0) || !(len > 0 && len < 200000)) return null;
  for (const d of explorerDirs(variant)) {
    let fd; try { fd = fs.openSync(path.join(d, 'games.pdn'), 'r'); const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, off); return b.toString('latin1'); } catch {} finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
  }
  return null;
});
ipcMain.handle('open-pdn', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'PDN or PGN', extensions: ['pdn', 'pgn', 'txt'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('save-pdn', async (_e, name, text) => {
  const r = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: 'PDN', extensions: ['pdn'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, text, 'utf8');
  return r.filePath;
});

// endgame databases: in "endgames" beside the program, or next to its folder
const egdb = require('./egdb');
ipcMain.handle('endgame:probe', (_e, variant, fen, quiet) => {
  const path = require('path'), home = path.dirname(process.execPath);
  return egdb.probe([path.join(home, 'endgames'), path.resolve(home, '..', 'endgames')], variant, String(fen), quiet | 0);
});

// the solver of the "Solve" button, if one is set up
const solver = require('./solve');
solver.register(ipcMain, [path.dirname(process.execPath), path.resolve(path.dirname(process.execPath), '..')]);
app.on('before-quit', solver.stop);
engines.register(() => mainWindow);
const killRaw = require('./rawengine').register(() => mainWindow, engines.findEngine);
app.on('before-quit', killRaw);
ipcMain.handle('open-study', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'Study', extensions: ['lstudy'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
// a study of the list on the start page, opened again
ipcMain.handle('read-study', async (_e, file) => {
  if (typeof file !== 'string' || !/\.lstudy$/i.test(file)) return null;
  try { return { path: file, text: fs.readFileSync(file, 'utf8') }; } catch { return null; }
});
// known path = overwrite without asking (Save); null = ask (Save as)
ipcMain.handle('save-study', async (_e, name, text, knownPath) => {
  let file = knownPath;
  if (!file) {
    const r = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: 'Study', extensions: ['lstudy'] }] });
    if (r.canceled || !r.filePath) return null;
    file = r.filePath;
  }
  fs.writeFileSync(file, text, 'utf8');
  return file;
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
