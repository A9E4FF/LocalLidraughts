// The solver behind the "Solve" button (core/solve.ts): the program solve10 with its databases of few pieces. Neither is
// part of this program. Where they are and how much they may use stands in solver\solver.json beside the program or next
// to its folder: { "exe": "...solve10.exe", "db": "...folder", "pieces": 5, "memoryMB": 512, "threads": 12, "seconds": 60,
// "roomBits": 23, "walkBits": 23, "shortest": "...shortest.exe", "line": "...solve10-line.exe", "shortestMB": 4000 }
// The time a search may take is set in the box on the board; "seconds" holds when it is not.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

function settings(homes) {
  for (const home of homes) {
    const dir = path.join(home, 'solver');
    let c; try { c = JSON.parse(fs.readFileSync(path.join(dir, 'solver.json'), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (e.code === 'ENOENT') continue; return { error: 'solver.json cannot be read: ' + e.message }; }
    const at = (p, d) => path.resolve(dir, String(p || d));
    const exe = at(c.exe, process.platform === 'win32' ? 'solve10.exe' : 'solve10'), db = at(c.db, 'db');
    if (!fs.existsSync(exe)) return { error: 'The solver is not at ' + exe + '.' };
    if (!fs.existsSync(db)) return { error: 'The solver\u2019s databases are not at ' + db + '.' };
    const whole = (v, d) => Number.isInteger(v) && v > 0 ? v : d;
    return { exe, db, pieces: whole(c.pieces, 5), memoryMB: whole(c.memoryMB, 512), threads: whole(c.threads, Math.max(1, os.cpus().length - 1)), seconds: whole(c.seconds, 60), roomBits: whole(c.roomBits, 23), walkBits: whole(c.walkBits, 23),
      shortest: at(c.shortest, 'shortest.exe'), line: at(c.line, 'solve10-line.exe'), shortestMB: whole(c.shortestMB, 4000) };
  }
  return { error: 'The solver is not set up (no solver\\solver.json).' };
}

let running = null;
function stop() { if (running) { running.kill(); running = null; } }

/**
 * One run of a program. kind "run": can the attacker (0 White, 1 Black) win? "line": the same, and a line of the proof.
 * "shortest": the shortest win. `told` gets every line as it is printed. Gives back all that was printed.
 */
function run(s, kind, attacker, fen, told) {
  stop();
  const exe = kind === 'run' ? s.exe : s[kind];
  if (kind !== 'run' && !fs.existsSync(exe)) return Promise.resolve({ missing: true });
  const mib = kind === 'shortest' ? s.shortestMB : s.memoryMB;
  return new Promise(resolve => {
    let out = '', rest = '', child;
    const env = { ...process.env, ROOMBITS: String(s.roomBits), WALKBITS: String(s.walkBits), ...(kind === 'line' ? { LINE: '1' } : {}) };
    try { child = spawn(exe, [s.db, String(s.pieces), String(attacker), String(mib), String(s.threads), String(s.seconds), fen], { cwd: path.dirname(exe), windowsHide: true, env }); }
    catch (e) { return resolve({ error: 'The solver could not be started: ' + e.message }); }
    running = child;
    // the limit given to the program holds for each of its two stages (search and check, or length and line)
    const guard = setTimeout(() => child.kill(), 2 * s.seconds * 1000);
    child.stdout.on('data', d => {
      if (out.length < 1e6) out += d;
      const lines = (rest + d).split(/\r?\n/); rest = lines.pop();
      if (told && running === child) lines.forEach(told);
    });
    child.stderr.resume();
    child.on('error', e => { clearTimeout(guard); resolve({ error: 'The solver could not be started: ' + e.message }); });
    child.on('close', code => {
      clearTimeout(guard); if (running === child) running = null;
      // exit code 2: it did not take its arguments, or had no memory
      resolve(code === 2 ? { error: 'The solver did not start on the position. It may not have got its memory.' } : { out });
    });
  });
}

function register(ipcMain, homes) {
  ipcMain.handle('solve:run', (e, kind, attacker, fen, seconds) => {
    const s = settings(homes);
    if (s.error) return { error: s.error };
    if (['run', 'line', 'shortest'].indexOf(kind) < 0 || (attacker !== 0 && attacker !== 1) || typeof fen !== 'string' || !/^[WB]:W[\dK,]+:B[\dK,]+$/.test(fen)) return { error: 'This position cannot be solved.' };
    if (Number.isInteger(seconds) && seconds >= 10 && seconds <= 3600) s.seconds = seconds;
    return run(s, kind, attacker, fen, kind === 'run' ? null : line => { if (!e.sender.isDestroyed()) e.sender.send('solve:line', line); });
  });
  ipcMain.handle('solve:stop', () => { stop(); });
}

module.exports = { register, stop, settings };
