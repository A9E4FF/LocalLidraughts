// The Live Engine screen in the real app. Needs playwright-core and electron, and these variables:
//   ELECTRON=path to electron   SCAN=path to the Scan program   SOBERANA=path to soberana (optional)   BIG=path to the Frisian 14x14 engine (optional)
//   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), { execSync } = require('child_process');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = [{ id: 'scan', name: 'Scan 3.1', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: { threads: '4' }, enabled: true },
  { id: 'scan2', name: 'Scan two', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true },
  { id: 'broken', name: 'Broken', exe: '/nowhere/engine', variants: { turkish: 'turkish' }, params: {}, enabled: true }];
if (process.env.SOBERANA) ENGINES.push({ id: 'soberana', name: 'Soberana', exe: process.env.SOBERANA, protocol: 'uci', variants: { brazilian: 'brazilian' }, params: {}, enabled: true });
if (process.env.BIG) ENGINES.push({ id: 'big', name: 'Frisian 14x14 NN', exe: process.env.BIG, variants: { frisian14: 'frisian14' }, params: {}, enabled: true });
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
const running = () => { try { return +execSync('pgrep -c "scan_linux|frisian14|soberana"').toString(); } catch { return 0; } };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-live-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 900));
  const errs = []; w.on('pageerror', e => errs.push(e.message)); w.on('console', m => { if (/START ERROR|failed|unreadable/i.test(m.text()) && !/ERR_FILE_NOT_FOUND/.test(m.text())) errs.push(m.text()); });
  const ready = async () => { await w.waitForFunction(() => document.querySelector('#tb-mode') && document.querySelector('#tb-mode').onclick, null, { timeout: 20000 }); await sleep(300); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 15000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const kept = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.live') || 'null'));
  const plies = async () => { const k = await kept(); return k ? k.boards.map(b => b.g.kept.moves.length) : []; };
  const tiles = () => w.evaluate(() => [...document.querySelectorAll('.lv-tile')].map(t => { const r = t.getBoundingClientRect(), b = t.querySelector('cg-board'); return { x: r.left, y: r.top, w: r.width, h: r.height, pieces: b.querySelectorAll('piece:not([class*=ghost])').length, names: [...t.querySelectorAll('.lv-name')].map(x => x.textContent), evals: [...t.querySelectorAll('.lv-eval')].map(x => x.textContent), times: [...t.querySelectorAll('.lv-time')].map(x => x.textContent), foot: t.querySelector('.lv-foot').textContent, over: t.querySelector('.lv-over').hidden ? '' : t.querySelector('.lv-over').textContent }; }));
  const inside = list => w.evaluate(() => [innerWidth, innerHeight]).then(([W, H]) => list.every(t => t.x >= 0 && t.y >= 0 && t.x + t.w <= W + 1 && t.y + t.h <= H + 1) && list.every((a, i) => list.every((b, j) => i === j || a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1)));
  const add = async o => {
    await w.click('#lv-add'); await w.waitForSelector('#lvbox');
    await w.selectOption('#lv-variant', o.variant || 'standard'); await w.selectOption('#lv-count', String(o.count || 1));
    if (o.a) await w.selectOption('#lv-a', o.a); if (o.b) await w.selectOption('#lv-b', o.b);
    await w.selectOption('#lv-opening', o.opening || 'random'); if (o.fen) await w.fill('#lv-fen', o.fen);
    await w.selectOption('#lv-how', o.min !== undefined ? 'clock' : 'move'); if (o.min !== undefined) { await w.selectOption('#lv-min', String(o.min)); await w.selectOption('#lv-inc', String(o.inc || 0)); } else await w.selectOption('#lv-movetime', String(o.movetime || 0.2));
    await w.selectOption('#lv-depth', String(o.depth || 0));
    if (o.shot) await shot(o.shot);
    await w.click('#lv-go'); await sleep(200);
  };
  const clear = async () => { await w.click('#lv-clear'); await w.click('.ldask [data-v=ok]'); await sleep(900); };
  await ready();
  await again(() => w.click('#tb-live'));
  check('an empty screen says what to do', /No games yet/.test(await w.textContent('.lv-grid')) && (await w.isHidden('#tb-live')) && (await w.isHidden('#tb-open')));
  await add({ count: 8, a: 'scan', b: 'scan2', min: 1, inc: 1, depth: 8, shot: 'window' });
  await sleep(9000); await shot('eight');
  let t = await tiles(), p = await plies();
  check('eight boards, side by side without overlap', t.length === 8 && await inside(t), t.map(x => [x.x, x.y, x.w, x.h]));
  check('all eight games go on at the same time', p.length === 8 && p.every(n => n > 8), p);
  check('two engine processes for each board', running() === 16, running());
  check('clocks, names and evaluations', t.every(x => x.times.length === 2 && x.names.sort().join() === 'Scan 3.1,Scan two' && x.evals.some(Boolean)) , t[0]);
  const k = await kept();
  check('openings in pairs with colours changed', [0, 2, 4, 6].every(i => k.boards[i].g.kept.moves.slice(0, 4).join() === k.boards[i + 1].g.kept.moves.slice(0, 4).join() && k.boards[i].g.white === 'a' && k.boards[i + 1].g.white === 'b') && new Set(k.boards.map(b => b.g.kept.moves.slice(0, 4).join())).size === 4, k.boards.map(b => b.g.kept.moves.slice(0, 4).join()));
  const threads = execSync('for p in $(pgrep scan_linux); do grep ^Threads /proc/$p/status; done').toString().trim().split('\n').map(l => +l.split(/\s+/)[1]);
  check('one search thread for each engine, although the list says four', threads.length === 16 && threads.every(n => n <= 2), threads);
  check('no ninth board', await w.isDisabled('#lv-add'));
  // pause
  await w.click('#lv-pause'); await sleep(400); const before = await plies(), times = (await tiles()).map(x => x.times.join()); await sleep(1500);
  check('pause stops moves and clocks', (await plies()).join() === before.join() && (await tiles()).map(x => x.times.join()).join() === times.join(), [before, await plies()]);
  await w.click('#lv-pause'); await sleep(2500); check('and resume goes on', (await plies()).every((n, i) => n > before[i]), await plies());
  // one large
  await w.click('.lv-tile >> nth=2'); await sleep(1500); await shot('focus');
  t = await tiles(); const big = t.reduce((a, b) => a.w > b.w ? a : b);
  check('one board large, the others small beside it', t.length === 8 && big.w > 500 && t.filter(x => x.w < 200).length === 7 && await inside(t), t.map(x => [x.x, x.y, x.w, x.h]));
  check('the list of moves', (await w.$$('.lv-moves button')).length > 8 && /Scan/.test(await w.textContent('.lv-panel h3')));
  await w.keyboard.press('Escape'); await sleep(400); check('Esc: all boards again', (await w.isHidden('.lv-panel')) && (await tiles()).every(x => x.w === t[0].w || x.w > 150));
  await w.click('.lv-tile >> nth=0'); await sleep(400);
  // analysis and back
  const moves0 = (await kept()).boards[0].g.kept.moves.length;
  await again(() => w.click('#lv-analyse'));
  const an = await w.evaluate(() => ({ n: analyse.ctrl.mainline.length - 1, at: analyse.ctrl.node.ply }));
  check('the game opens on the analysis board', an.n >= moves0 && an.at >= moves0, [an, moves0]);
  await sleep(700); check('the engines of the games are stopped there', running() === 0, running());
  const stored = (await plies()).join();
  await again(() => w.click('#tb-live')); await sleep(2500);
  check('back: the games go on where they were', (await tiles()).length === 8 && (await plies()).every((n, i) => n >= +stored.split(',')[i]) && (await plies()).join() !== stored, [stored, await plies()]);
  await w.click('.lv-close >> nth=0'); await sleep(900); check('a board can be removed', (await tiles()).length === 7 && running() === 14 && !(await w.isDisabled('#lv-add')), [(await tiles()).length, running()]);
  await clear(); check('remove all', (await tiles()).length === 0 && running() === 0, running());
  // games that end: results, score, saving, the next game
  await add({ count: 2, a: 'scan', b: 'scan2', opening: 'fen', fen: 'W:W28:B23', movetime: 0.1 });
  await sleep(3000); await shot('ended');
  t = await tiles(); const sc = await w.textContent('.lv-scores');
  check('results are shown and counted', t.every(x => /wins|Draw/.test(x.over)) && /2 finished|Scan two/.test(sc) && /Save PDN \(2\)/.test(await w.textContent('#lv-save')), [t.map(x => x.over), sc, await w.textContent('#lv-save')]);
  check('the Elo line', /Elo/.test(sc), sc);
  await sleep(5500); check('a new game starts after a while', (await kept()).boards.every(b => b.number === 2), (await kept()).boards.map(b => b.number));
  const pdn = (await kept()).finished[0]; check('the PDN of a finished game', /\[White "Scan/.test(pdn) && /\[Result "(1-0|0-1|1\/2-1\/2)"\]/.test(pdn) && /\[FEN "/.test(pdn), pdn);
  const file = path.join(ud, 'games.lstudy');
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, file);
  await w.click('#lv-study'); await sleep(700);
  const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  check('the games are saved as a study', st.format === 'lidraughts-desktop-study' && st.chapters.length >= 2 && /Scan/.test(st.chapters[0].name) && /Elo/.test(st.description), [st.chapters && st.chapters.map(c => c.name), st.description]);
  await clear(); await w.click('#lv-forget');
  // Frisian from the book, with a clock that runs out
  await add({ variant: 'frisian', count: 2, a: 'scan', b: 'scan', opening: 'book', movetime: 0.2 });
  await sleep(4000); t = await tiles(); p = await plies(); check('Frisian from book positions', t.length === 2 && p.every(n => n > 3) && (await kept()).boards.every(b => b.g.kept.setup.fen), [p, t[0]]);
  check('one process when an engine plays itself', running() === 2, running());
  await clear();
  if (process.env.SOBERANA) { await add({ variant: 'brazilian', count: 3, a: 'soberana', b: 'soberana', min: 1, inc: 1, depth: 7 }); await sleep(6000); await shot('brazilian'); p = await plies(); check('Brazilian with a UCI engine', p.length === 3 && p.every(n => n > 6) && (await tiles()).every(x => x.evals.some(Boolean)), [p, await tiles()]); await clear(); }
  if (process.env.BIG) { await add({ variant: 'frisian14', count: 4, movetime: 0.5 }); await sleep(8000); await shot('big'); p = await plies(); t = await tiles(); check('Frisian 14x14', p.length === 4 && p.every(n => n > 6) && t.every(x => x.pieces > 40), [p, t[0]]); await clear(); }
  // an engine that cannot start
  await add({ variant: 'turkish', count: 1 }); await sleep(1500); t = await tiles(); check('an engine that cannot start: the board says so', /Broken/.test(t[0].over) && /Try again/.test(t[0].over), t);
  await clear();
  await w.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  await add({ count: 4, movetime: 0.5 }); await sleep(2500); await shot('four'); t = await tiles(); check('four boards', t.length === 4 && await inside(t));
  await again(() => w.click('#tb-play')).catch(() => {});
  check('no page errors', !errs.length, errs);
  const open = running(); await app.close(); await sleep(1500); check('no engine is left behind when the program closes', open === 8 && running() === 0, [open, running()]);
  console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log(e); process.exit(1); });
