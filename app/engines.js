// Engine management in the Electron main process: configuration, process lifecycle and IPC.
const { app, ipcMain, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { HubEngine } = require('./hub');

const instances = new Map(); // `${engineId}|${variant}` -> Promise<HubEngine>
let configPath;

// Engines are kept in the folder "engines" beside the program. Their paths are written from the folder of the program,
// so that the whole folder can be moved; engines elsewhere keep their full path.
const HOME = path.dirname(process.execPath);
const EXE = process.platform === 'win32' ? '.exe' : '';
const inEngines = (dir, file) => path.join('engines', dir, file + EXE);
const fullPath = exe => (exe ? path.resolve(HOME, exe) : exe);
function shortPath(exe) {
  if (!exe) return exe;
  const rel = path.relative(HOME, fullPath(exe));
  return rel && !path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..' ? rel : exe;
}
const BUNDLED = [
  { id: 'scan', name: 'Scan 3.1', exe: inEngines('scan', 'scan'), variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true },
  { id: 'run-gen2', name: 'rún_gen2', exe: inEngines('run_gen2', 'engine'), variants: { frisian: 'frisian' }, params: {}, enabled: true },
  { id: 'fryske', name: 'Frisian NN', exe: inEngines('fryske', 'fryske'), variants: { frisian: 'frisian' }, params: {}, enabled: true },
  { id: 'frisian8-nn', name: 'Frisian 8x8 NN', exe: inEngines('frisian8', 'frisian8'), variants: { frisian8: 'frisian8' }, params: {}, enabled: true },
  { id: 'frisian12-nn', name: 'Frisian 12x12 NN', exe: inEngines('frisian12', 'frisian12'), variants: { frisian12: 'frisian12' }, params: {}, enabled: true },
  { id: 'frisian14-nn', name: 'Frisian 14x14 NN', exe: inEngines('frisian14', 'frisian14'), variants: { frisian14: 'frisian14' }, params: {}, enabled: true },
  { id: 'run-brazilian', name: 'rún_brazilian', exe: inEngines('run_brazilian', 'scan'), variants: { brazilian: 'brazilian' }, params: {}, enabled: true },
  { id: 'soberana', name: 'Soberana', exe: inEngines('soberana', 'soberana'), protocol: 'uci', variants: { brazilian: 'brazilian' }, params: {}, enabled: true },
  { id: 'shashki', name: 'shashki', exe: inEngines('shashki', 'shashki'), protocol: 'uci', variants: { russian: 'russian' }, params: {}, enabled: true },
  { id: 'dameo-nn', name: 'Dameo NN', exe: inEngines('dameo', 'dameo'), variants: { dameo: 'dameo' }, params: {}, enabled: true },
  { id: 'altai-nn', name: 'Altai NN', exe: inEngines('altai', 'altai'), variants: { altai: 'altai' }, params: {}, enabled: true },
  { id: 'turkish-nn', name: 'Turkish NN', exe: inEngines('turkish', 'turkish'), variants: { turkish: 'turkish' }, params: {}, enabled: true },
  { id: 'artamonov-nn', name: 'Artamonov NN', exe: inEngines('artamonov', 'artamonov'), variants: { artamonov: 'artamonov' }, params: {}, enabled: true },
];
// Lidraughts Frisian (the file edition.json, see build.mjs) has the engines of the Frisian boards only.
const FRISIAN_ONLY = fs.existsSync(path.join(__dirname, 'edition.json'));
const frisianPart = e => Object.assign({}, e, { variants: Object.fromEntries(Object.entries(e.variants).filter(([v]) => v.startsWith('frisian'))) });
const OFFERED = FRISIAN_ONLY ? BUNDLED.map(frisianPart).filter(e => Object.keys(e.variants).length) : BUNDLED;
// Where an engine of the list above is: beside the program, or in a folder "engines" next to the program's folder. Undefined if it is not there.
const found = e => [e.exe, path.resolve(HOME, '..', e.exe)].find(x => fs.existsSync(fullPath(x)));

// The list of engines belongs to the engines folder beside the program. Without such a folder, or when it cannot be written, it is in the app data folder.
function configFile() {
  const dir = path.join(HOME, 'engines');
  try { fs.closeSync(fs.openSync(path.join(dir, 'engines-added.json'), 'a')); return path.join(dir, 'engines.json'); }
  catch (e) { return path.join(app.getPath('userData'), 'engines.json'); }
}

// Scan itself uses one thread unless told otherwise. Half of the logical processors, at most 4, until the user picks a number.
const defaultThreads = () => Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));

function loadConfig() {
  let list;
  try { list = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) { list = []; }
  // engines that came with a later version of the app are added once to a list saved before
  const seenPath = configPath.replace(/\.json$/, '-added.json');
  let seen = [];
  try { seen = JSON.parse(fs.readFileSync(seenPath, 'utf8')); } catch (e) { /* none yet */ }
  const fresh = OFFERED.filter(b => !seen.includes(b.id)).map(b => Object.assign({}, b, { exe: found(b) })).filter(b => b.exe);
  if (fresh.length) {
    const added = fresh.filter(b => !list.some(e => e.id === b.id || String(fullPath(e.exe)).toLowerCase() === fullPath(b.exe).toLowerCase()));
    list = list.concat(added);
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      if (added.length) fs.writeFileSync(configPath, JSON.stringify(list, null, 2));
      fs.writeFileSync(seenPath, JSON.stringify(seen.concat(fresh.map(b => b.id))));
    } catch (e) { /* tried again next time */ }
  }
  for (const e of list) if (['scan', 'soberana', 'run-gen2', 'run-brazilian', 'shashki', 'fryske', 'frisian8-nn', 'frisian12-nn', 'frisian14-nn', 'dameo-nn', 'altai-nn', 'turkish-nn', 'artamonov-nn'].includes(e.id) && !(e.params && e.params.threads)) e.params = Object.assign({}, e.params, { threads: String(defaultThreads()) });
  return list;
}
/** the engine as it is started: with its full path */
function findEngine(id) { const e = loadConfig().find(c => c.id === id); return e && Object.assign({}, e, { exe: fullPath(e.exe) }); }

async function getInstance(cfg, variant) {
  const key = cfg.id + '|' + variant;
  if (instances.has(key)) {
    const e = await instances.get(key).catch(() => null);
    if (e && e.alive) return e;
    instances.delete(key);
  }
  const value = (cfg.variants || {})[variant];
  if (!value) throw new Error(cfg.name + ' is not set up for ' + variant);
  const params = Object.assign({}, cfg.params || {}, { variant: value });
  const engine = new HubEngine({ exe: cfg.exe, cwd: cfg.cwd || undefined, protocol: cfg.protocol, args: cfg.args, net: cfg.net, params });
  const p = engine.start().then(() => engine);
  instances.set(key, p);
  try { return await p; } catch (e) { instances.delete(key); try { engine.quit(); } catch (x) { /* ignore */ } throw new Error(cfg.name + ': ' + e.message + (engine.log.length ? ' [' + engine.log.slice(-3).join(' | ') + ']' : '')); }
}

// the engine of the game in Play: a process of its own, so that an analysis never disturbs the game
let playing = null; // { key, promise of the engine }
function stopPlay() { const p = playing; playing = null; if (p) p.engine.then(e => e.quit()).catch(() => {}); }
function playEngine(engineId, variant) {
  const key = engineId + '|' + variant;
  if (playing && playing.key === key && !playing.failed) return playing.engine;
  stopPlay();
  const cfg = findEngine(engineId), value = cfg && (cfg.variants || {})[variant];
  if (!value) return Promise.reject(new Error(cfg ? cfg.name + ' is not set up for ' + variant : 'This engine is no longer in the list of engines'));
  const engine = new HubEngine({ exe: cfg.exe, cwd: cfg.cwd || undefined, protocol: cfg.protocol, args: cfg.args, net: cfg.net, params: Object.assign({}, cfg.params || {}, { variant: value }) });
  const mine = { key, engine: engine.start().then(() => { engine.proc.on('exit', () => { mine.failed = true; }); return engine; }, e => { mine.failed = true; try { engine.quit(); } catch (x) { /* ignore */ } throw new Error(cfg.name + ': ' + e.message); }) };
  playing = mine;
  return mine.engine;
}

// Live Engine: every board has its own processes, so that games run at the same time and never wait for each other. With many of them
// each one gets one thread and smaller tables than in analysis.
const live = new Map(); // seat = `${board}|${engineId}|${variant}` -> { promise of the engine, engine, info }
const running = new Set();
const SMALL = { 'tt-size': 22, 'bb-size': 5 };
function closeSeat(seat) { const s = live.get(seat); live.delete(seat); if (s) try { s.engine.quit(); } catch (e) { /* it has ended */ } }
function stopLive(board) { for (const seat of [...live.keys()]) if (board === undefined || seat.split('|')[0] === String(board)) closeSeat(seat); }
function liveSeat(board, engineId, variant) {
  const seat = board + '|' + engineId + '|' + variant, have = live.get(seat);
  if (have && !have.failed) return have;
  closeSeat(seat);
  const cfg = findEngine(engineId), value = cfg && (cfg.variants || {})[variant];
  if (!value) throw new Error(cfg ? cfg.name + ' is not set up for ' + variant : 'This engine is no longer in the list of engines');
  const params = Object.assign({}, cfg.params || {}, { variant: value, threads: '1' });
  const engine = new HubEngine({ exe: cfg.exe, cwd: cfg.cwd || undefined, protocol: cfg.protocol, args: cfg.args, net: cfg.net, params, most: SMALL });
  const mine = { engine };
  const started = engine.start();
  const proc = engine.proc; // there at once, before the engine has answered
  if (proc) { running.add(proc); proc.on('exit', () => running.delete(proc)); }
  mine.promise = started.then(() => { engine.proc.on('exit', () => { mine.failed = true; }); return engine; }, e => { mine.failed = true; try { engine.quit(); } catch (x) { /* ignore */ } throw new Error(cfg.name + ': ' + e.message); });
  mine.promise.catch(() => {});
  live.set(seat, mine);
  return mine;
}

function stopAll() {
  stopPlay();
  stopLive();
  for (const p of instances.values()) p.then(e => e.quit()).catch(() => {});
  instances.clear();
}

function register(getWindow) {
  configPath = configFile();
  ipcMain.handle('engines:get', () => loadConfig());
  ipcMain.handle('engines:save', (_e, list) => {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(list.map(e => Object.assign({}, e, { exe: shortPath(e.exe) })), null, 2));
    stopAll(); // settings may have changed; engines restart on the next search
    return true;
  });
  ipcMain.handle('engines:pick-exe', async () => {
    const r = await dialog.showOpenDialog({ filters: [{ name: 'Engine', extensions: ['exe'] }, { name: 'All files', extensions: ['*'] }], properties: ['openFile'] });
    return r.canceled ? null : shortPath(r.filePaths[0]);
  });
  ipcMain.handle('engine:multipv', async (_e, engineId, variant) => { // can this engine report several best moves itself?
    const cfg = findEngine(engineId);
    try { return !!cfg && (await getInstance(cfg, variant)).hasMultiPv; } catch (e) { return false; } // the search reports the error
  });
  // req: { sid, engineId, variant, pos, moves, depth, infinite, multipv }
  ipcMain.handle('engine:search', async (_e, req) => {
    const cfg = findEngine(req.engineId);
    if (!cfg) return { error: 'Unknown engine' };
    try {
      const engine = await getInstance(cfg, req.variant);
      const win = getWindow();
      const res = await engine.search({ pos: req.pos, moves: req.moves, depth: req.depth, infinite: req.infinite, multipv: req.multipv }, info => {
        if (win && !win.isDestroyed()) win.webContents.send('engine:info', { sid: req.sid, info });
      });
      if (win && !win.isDestroyed()) win.webContents.send('engine:info', { sid: req.sid, end: true }); // the reply below can overtake the last info
      return { move: res.move };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('engine:stop', async (_e, engineId) => {
    for (const [key, p] of instances) if (key.startsWith(engineId + '|')) { const e = await p.catch(() => null); if (e) await e.stop(); }
    return true;
  });
  ipcMain.handle('play:start', async (_e, engineId, variant) => { try { (await playEngine(engineId, variant)).newGame(); return {}; } catch (e) { return { error: e.message }; } });
  // req: { engineId, variant, pos, moves, depth, movetime (seconds) }
  ipcMain.handle('play:move', async (_e, req) => {
    try { return { move: (await (await playEngine(req.engineId, req.variant)).search({ pos: req.pos, moves: req.moves, depth: req.depth, movetime: req.movetime, think: true })).move }; }
    catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('play:stop', async () => { if (playing) { const e = await playing.engine.catch(() => null); if (e) await e.stop(); } return true; });
  // a new game: the engine of this seat is started and ready before its clock runs
  ipcMain.handle('live:start', async (_e, board, engineId, variant) => { try { (await liveSeat(board, engineId, variant).promise).newGame(); return {}; } catch (e) { return { error: e.message }; } });
  // req: { board, engineId, variant, pos, moves, depth (0 = none), movetime (seconds) }
  ipcMain.handle('live:move', async (_e, req) => {
    try {
      const engine = await liveSeat(req.board, req.engineId, req.variant).promise;
      let info = {};
      const res = await engine.search({ pos: req.pos, moves: req.moves, depth: req.depth || undefined, movetime: req.movetime, think: true }, i => {
        if (i.score !== undefined && !(i.rank > 1)) info = { score: i.score, depth: i.depth };
      });
      return Object.assign({ move: res.move }, info);
    } catch (e) { return { error: e.message }; }
  });
  // the search of a board is no longer wanted; its engines stay
  ipcMain.handle('live:halt', async (_e, board) => { for (const [seat, s] of live) if (seat.split('|')[0] === String(board)) { const e = await s.promise.catch(() => null); if (e) await e.stop(); } return true; });
  ipcMain.handle('live:close', (_e, board) => { stopLive(board); return true; });
  app.on('before-quit', stopAll);
  // the program ends before an engine that is busy would be stopped by its timer
  app.on('will-quit', () => { for (const p of running) try { p.kill(); } catch (e) { /* ignore */ } });
}

module.exports = { register, stopPlay, stopLive, findEngine };
