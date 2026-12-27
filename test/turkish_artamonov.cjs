// Turkish draughts and Artamonov's checkers in the real app: board, captures step by step, studies. No engine is needed.
//   ELECTRON=path to electron   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-full-')); fs.writeFileSync(ud + '/engines.json', '[]');
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  // middle of a square, from the numbering in the rules: Dameo "c3", Altai draughts 1 to 62
  const place = sq => w.evaluate(sq => {
    const b = document.querySelector('.main-board cg-board').getBoundingClientRect(), f = document.querySelector('.main-board .cg-wrap').classList.contains('orientation-black');
    let x, y, W = 7, H = 14;
    if (isNaN(sq)) { W = H = 8; x = sq.charCodeAt(0) - 97; y = 8 - sq[1]; }
    else for (let r = 0, n = 0; r < 14; r++) { const a = r === 3 || r === 10 ? 3 : r < 3 || r > 10 ? 2 : 0, z = 6 - a; if (sq <= n + z - a + 1) { x = a + sq - n - 1; y = r; break; } n += z - a + 1; }
    if (f) { x = W - 1 - x; y = H - 1 - y; }
    return [b.left + (x + .5) * b.width / W, b.top + (y + .5) * b.height / H];
  }, sq);
  const click = async (...sqs) => { for (const s of sqs) { const p = await place(s); await w.mouse.click(p[0], p[1]); await sleep(120); } await sleep(400); };
  const drag = async (a, b) => { const p = await place(a), q = await place(b); await w.mouse.move(p[0], p[1]); await w.mouse.down(); await w.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 4 }); await w.mouse.move(q[0], q[1], { steps: 4 }); await w.mouse.up(); await sleep(400); };
  const node = () => w.evaluate(() => { const n = analyse.ctrl.node; return { fen: n.fen.replace(/:H.*?:F\d+/, ''), san: n.san, ply: n.ply, path: analyse.ctrl.path, v: analyse.ctrl.data.game.variant.key }; });
  const count = sel => w.evaluate(sel => document.querySelectorAll('.main-board cg-board ' + sel).length, sel);
  // is there a piece of this kind drawn in the middle of the square?
  const drawn = async (sq, cls) => { const p = await place(sq); return w.evaluate(([x, y, cls]) => [...document.querySelectorAll('.main-board cg-board piece')].some(e => { const r = e.getBoundingClientRect(); return e.matches(cls) && Math.abs(r.left + r.width / 2 - x) < 3 && Math.abs(r.top + r.height / 2 - y) < 3; }), [...p, cls]); };
  const moves = () => w.evaluate(() => [...document.querySelectorAll('.tview2 move, .tview2 san')].map(e => e.textContent.trim()).filter(Boolean).join(' '));
  const back = () => w.evaluate(() => { analyse.ctrl.userJump(''); analyse.ctrl.redraw(); }).then(() => sleep(300));
  const fresh = async v => { await w.selectOption('#varsel', v); await again(() => w.click('#tb-new')); };
  let s;
  await ready();

  const dests = () => w.evaluate(() => Object.keys(analyse.ctrl.draughtsground.state.movable.dests || {}).length), taken = () => w.evaluate(() => (document.querySelector('#ld-taken') || {}).textContent || '');
  const seen = () => w.evaluate(() => [...document.querySelectorAll('.main-board cg-board piece')].filter(e => getComputedStyle(e).opacity !== '0' && getComputedStyle(e).visibility !== 'hidden').length);

  // ---- Turkish draughts ----
  await fresh('turkish'); s = await node(); check('Turkish: a new board with 32 men', s.v === 'turkish' && await count('piece') === 32 && await drawn('a2', '.man.white') && await drawn('h7', '.man.black') && !await drawn('a1', '.man'), s); await shot('turkish');
  check('Turkish: squares are called a1 to h8', await w.evaluate(() => { const t = [...document.querySelectorAll('fieldnumber')].map(e => e.textContent); return t.length === 64 && t[0] === 'a8' && t[63] === 'h1'; }));
  await click('a3', 'a4'); s = await node(); check('Turkish: straight forward by clicks', s.san === 'a3-a4' && await drawn('a4', '.man.white'), s);
  await drag('b6', 'b5'); s = await node(); check('Turkish: by dragging', s.san === 'b6-b5', s); await click('b3', 'c4'); check('Turkish: never diagonally', (await node()).ply === 2);
  await paste('W:Wc4,h1:Bd4,f4,h5'); await click('c4', 'g4'); s = await node(); check('Turkish: sideways over two men', s.san === 'c4xg4' && await count('piece') === 3 && await count('piece.ghost') === 0, [s, await count('piece')]);
  await paste('W:Wa7,h1:Bb7,h7'); await click('a7', 'a8'); check('Turkish: the capture is compulsory', (await node()).ply === 0); await click('a7', 'c7'); check('Turkish: and made', (await node()).san === 'a7xc7' && await drawn('c7', '.man.white'), await node());
  await paste('W:Wa7:Bh5,h6'); await click('a7', 'a8'); check('Turkish: a man becomes a king', await drawn('a8', '.king.white')); await click('h6', 'g6'); await click('a8', 'a1'); s = await node(); check('Turkish: a king goes far', s.san === 'a8-a1', s); await shot('turkish-king');
  await paste('W:Wa6,h1:Ba7,b8,h7'); await click('a6', 'c8'); s = await node(); check('Turkish: a capture on the last row ends as a king', s.san === 'a6xc8' && await drawn('c8', '.king.white'), s);
  await w.keyboard.press('f'); await sleep(400); await click('h7', 'h6'); check('Turkish: the turned board', (await node()).san === 'h7-h6', await node()); await w.keyboard.press('f');
  await paste('[GameType "30"]\n\n1. a3-a4 b6-b5 2. a4xc6?? *'); s = await node(); check('Turkish: a file by its game type', s.v === 'turkish', s);
  check('Turkish: the list of moves', /a3-a4/.test(await moves()), await moves());

  // ---- Artamonov's checkers ----
  await fresh('artamonov'); s = await node(); check('Artamonov: a new board with 24 men of one colour', s.v === 'artamonov' && await count('piece.white') === 24 && await count('piece.black') === 0, s); check('Artamonov: nothing taken yet', /White 0, Black 0/.test(await taken()), await taken()); await shot('artamonov');
  await click('b2', 'd4'); s = await node(); check('Artamonov: White captures', s.ply === 1 && await count('piece') === 23 && await drawn('d4', '.man.white') && !await drawn('c3', '.man') && /White 1, Black 0/.test(await taken()), [s, await taken()]);
  const reply = await w.evaluate(() => { const o = analyse.ctrl.node.dests; return o; }); s = await dests(); check('Artamonov: Black has moves', s > 0, [reply, s]);
  // Black moves a piece from the upper rows, by the squares the board offers
  const first = await w.evaluate(() => { const d = analyse.ctrl.draughtsground.state.movable.dests, k = Object.keys(d)[0]; return [+k, +d[k][0]]; }), nm = n => 'abcdefgh'[((n - 1) % 4) * 2 + (Math.floor((n - 1) / 4) % 2 ? 0 : 1)] + (8 - Math.floor((n - 1) / 4));
  await drag(nm(first[0]), nm(first[1])); s = await node(); check('Artamonov: Black moves the same pieces, by dragging', s.ply === 2 && /Black 1/.test(await taken()), [s, first, await taken()]); await shot('artamonov-moves');
  await back(); check('Artamonov: back at the start', await count('piece') === 24 && /White 0, Black 0/.test(await taken()), await taken());
  await paste('W:W14,30:B:T10,12,14,0'); check('Artamonov: the piece moved last must stay', await dests() === 1 && /White 10, Black 12/.test(await taken()), [await dests(), await taken()]);
  await click(nm(14), nm(9)); check('Artamonov: a click on it does nothing', (await node()).ply === 0);
  await paste('W:W21,17,10,5,6,32:B:T10,8,0,0'); await click(nm(21), nm(7)); s = await node(); check('Artamonov: a capture of two', s.ply === 1 && await count('piece') === 4 && /White 12, Black 8/.test(await taken()), [s, await taken(), await count('piece')]);
  await paste('W:W9,6,7,20:B:T10,10,0,0'); await click(nm(9), nm(11)); s = await node(); check('Artamonov: it goes on as a king', s.ply === 1 && await w.evaluate(() => document.querySelectorAll('.main-board piece.king').length) === 1 && await count('piece') === 2, s); await shot('artamonov-king');
  await paste('B:W21,32:B:T11,11,0,0'); await click(nm(21), nm(25)); check('Artamonov: Black goes down', (await node()).san === '21-25', await node());
  await paste('W:W1,25:B:T12,10,25,3'); s = await w.evaluate(() => [analyse.ctrl.node.dests, analyse.ctrl.gameOver()]); check('Artamonov: the game is over without a move', !s[0] && s[1] === 'checkmate', s);
  await paste('W:W1,25:B:T11,11,25,3'); s = await w.evaluate(() => analyse.ctrl.gameOver()); check('Artamonov: and a draw with as many pieces taken', s === 'draw', s);
  await fresh('artamonov'); await w.keyboard.press('f'); await sleep(300); await click('d2', 'f4'); s = await node(); check('Artamonov: the turned board', s.ply === 1 && await drawn('f4', '.man'), s); await w.keyboard.press('f');

  // ---- studies ----
  await again(() => w.click('#tb-mode'));
  for (const [v, a, b] of [['turkish', 'e3', 'e4'], ['artamonov', 'f2', 'd4']]) {
    await w.click('.study__chapters .add'); await w.waitForSelector('#chapter-variant'); await w.selectOption('#chapter-variant', v); await w.click('.study__modal form [type=submit]'); await sleep(1200); await ready();
    check('study: a chapter of ' + v, (await node()).v === v, await node()); await click(a, b); check('study: a move in it', (await node()).ply === 1, await node()); await shot('study-' + v);
  }
  await again(() => w.reload()); s = await w.evaluate(() => JSON.parse(localStorage.getItem('ld.study')).chapters.map(c => [c.game.variant, (c.game.tree.children || []).length])); check('study: both chapters are kept', s.some(x => x.join() === 'turkish,1') && s.some(x => x.join() === 'artamonov,1'), s);
  await again(() => w.click('#tb-mode')); await fresh('standard'); check('the line below the board is gone in other games', !await taken() && await count('piece') === 40);
  check('no errors in the page', !errs.length, errs);
  await app.close(); console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('STOPPED', e); process.exit(1); });
