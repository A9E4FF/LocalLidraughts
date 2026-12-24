// Raw Hub engine processes for the lidraughts analysis UI: the UI's own protocol code
// writes the lines, this module only starts the process and forwards stdin/stdout.
const { ipcMain } = require('electron');
const { spawnEngine } = require('./ucibridge');
const path = require('path');

const fs = require('fs');
let logPath = null, logBytes = 0;
function elog(dir, text) { // engine-log.txt in the app data folder: what the app sent to and got from the engine (capped at 2 MB)
  try {
    if (!logPath) { logPath = path.join(dir, 'engine-log.txt'); fs.writeFileSync(logPath, ''); }
    if (logBytes > 2e6) return; logBytes += text.length + 1; fs.appendFileSync(logPath, text + '\n');
  } catch (e) { /* ignore */ }
}
const procs = new Map(); // worker id -> { proc, buf }

function register(getWindow, findEngine) {
  const emit = (id, line) => { elog(require('electron').app.getPath('userData'), '< ' + id + ' ' + line); const w = getWindow(); if (w && !w.isDestroyed()) w.webContents.send('eng:line', { id, line }); };
  const kill = id => { const p = procs.get(id); if (p) { procs.delete(id); try { p.proc.stdin.end(); p.proc.kill(); } catch (e) { /* ignore */ } } };

  ipcMain.handle('eng:start', (_e, id, engineId, variant) => new Promise(resolve => {
    kill(id);
    const cfg = findEngine(engineId);
    if (!cfg) return resolve({ error: 'Unknown engine ' + engineId });
    let proc;
    try { proc = spawnEngine(cfg, { cwd: cfg.cwd || path.dirname(cfg.exe), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { return resolve({ error: cfg.name + ': ' + e.message }); }
    const rec = { proc, buf: '' };
    procs.set(id, rec);
    let settled = false;
    proc.on('error', e => { if (!settled) { settled = true; resolve({ error: cfg.name + ': ' + e.message }); } procs.delete(id); });
    proc.on('spawn', () => { if (!settled) { settled = true; resolve({ ok: true }); } });
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', d => {
      rec.buf += d;
      let i;
      while ((i = rec.buf.indexOf('\n')) >= 0) {
        const line = rec.buf.slice(0, i).replace(/\r$/, '');
        rec.buf = rec.buf.slice(i + 1);
        if (line.trim()) emit(id, line);
      }
    });
    proc.stderr.on('data', () => {});
    proc.on('exit', () => { if (procs.get(id) === rec) procs.delete(id); });
  }));
  ipcMain.handle('eng:send', (_e, id, line) => { const p = procs.get(id); elog(require('electron').app.getPath('userData'), '> ' + id + ' ' + line); if (p && p.proc.stdin.writable) p.proc.stdin.write(line + '\n'); return true; });
  ipcMain.handle('eng:kill', (_e, id) => { kill(id); return true; });
  return () => { for (const id of [...procs.keys()]) kill(id); };
}

module.exports = { register };
