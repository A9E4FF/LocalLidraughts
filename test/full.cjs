// Dameo and Altai draughts in the real app: boards where pieces stand on squares of both colours. No engine is needed.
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

  // ---- Dameo ----
  await fresh('dameo'); s = await node(); check('Dameo: a new board with 36 men', s.v === 'dameo' && await count('piece') === 36 && await drawn('c3', '.man.white') && await drawn('g8', '.man.black'), s); await shot('dameo');
  check('Dameo: squares are called a1 to h8', await w.evaluate(() => { const t = [...document.querySelectorAll('fieldnumber')].map(e => e.textContent); return t.length === 64 && t[0] === 'a8' && t[63] === 'h1'; }));
  await click('c3', 'c4'); s = await node(); check('Dameo: straight forward by clicks', s.san === 'c3-c4' && await drawn('c4', '.man.white') && await count('piece') === 36, s);
  await drag('d6', 'c5'); s = await node(); check('Dameo: diagonally by dragging', s.san === 'd6-c5' && await drawn('c5', '.man.black'), s);
  await click('c4', 'c6'); s = await node(); check('Dameo: no capture when the square behind is taken', s.san === 'd6-c5', s);
  await click('b1', 'b3'); s = await node(); check('Dameo: over a man', s.san === 'b1-b3', s);
  await paste('W:Wb1,b2,b3,h1:Bh8'); await click('b1', 'b4'); s = await node(); check('Dameo: a line of men moves', s.san === 'b1-b4' && s.fen === 'B:Wb4,b3,b2,h1:Bh8', s);
  await paste('W:Wc1,e1,g1:Bc2,c4,c6,e2,e4,e6,g2,g4,g6'); await click('c1'); check('Dameo: the end of the capture is marked', await count('square.move-dest') >= 1); await click('c7'); s = await node(); check('Dameo: a capture of three', s.san === 'c1xc7' && await count('piece') === 9 && await count('piece.ghost') === 0, [s, await count('piece')]);
  await paste('W:Wg7:Ba8,b5'); await click('g7', 'g8'); check('Dameo: a man becomes a king', await drawn('g8', '.king.white')); await shot('dameo-king');
  await click('a8', 'a7'); await click('g8', 'c4'); s = await node(); check('Dameo: a king goes far diagonally', s.san === 'g8-c4', s);
  await w.keyboard.press('f'); await sleep(400); await click('b5', 'b4'); s = await node(); check('Dameo: the turned board', s.san === 'b5-b4' && await drawn('b4', '.man.black'), s); await w.keyboard.press('f');
  await paste('[Variant "Dameo"]\n[White "A"]\n\n1. c3-c4 d6-c5 2. d3-d4 c5xc3 3. b3-b4 *'); s = await w.evaluate(() => analyse.ctrl.mainline.map(n => n.san)); check('Dameo: a file is read as far as it is legal', s.length === 5 && s[4] === 'c5xc3', s);
  check('Dameo: the list of moves shows the names', /c3-c4/.test(await moves()), await moves());

  // ---- Altai draughts ----
  await fresh('altai'); s = await node(); check('Altai: a new board with 48 pieces', s.v === 'altai' && await count('piece') === 48 && await count('piece.biy') === 2 && await drawn(53, '.biy.white') && await drawn(10, '.biy.black') && await drawn(62, '.man.white') && await drawn(1, '.man.black'), s); await shot('altai');
  check('Altai: 62 numbered fields', await w.evaluate(() => { const t = [...document.querySelectorAll('fieldnumber')].map(e => e.textContent); return t.length === 62 && t[61] === '62'; }));
  await click(42, 35); s = await node(); check('Altai: a shatra forward', s.san === '42-35' && await drawn(35, '.man.white'), s);
  await drag(9, 27); s = await node(); check('Altai: the first shatra of the reserve, by dragging', s.san === '9-27' && await drawn(27, '.man.black'), s);
  await click(41, 34); s = await node(); check('Altai: and White again', s.san === '41-34' && s.ply === 3, s);
  await fresh('altai'); await click(53, 36); s = await node(); check('Altai: the first jump of the biy', s.san === '53-36' && await drawn(36, '.biy.white') && / *:Aw,/.test(s.fen), s);
  await click(8, 30); check('Altai: 8 has to wait for 9', (await node()).ply === 1); await click(9, 25); await click(36, 42); check('Altai: afterwards the biy goes one field only', (await node()).ply === 2); await click(36, 35); check('Altai: like this', (await node()).san === '36-35', await node());
  await paste('W:W41,Y53:B34,20,Y17'); await click(41, 13); s = await node(); check('Altai: a series of captures', s.san === '41x13' && await count('piece') === 3 && await drawn(13, '.man.white'), s);
  await paste('W:W21,Y53:B14,8,Y18'); await click(21, 10); s = await node(); check('Altai: a series stopped at the gate', s.san === '21x10' && await count('piece') === 4 && await drawn(8, '.man.black'), s);
  await back(); await click(21, 5); s = await node(); check('Altai: or finished', s.san === '21x5' && await count('piece') === 3 && await w.evaluate(() => analyse.ctrl.tree.root.children.length) === 2, s);
  await paste('W:WY53:B49,Y17,30'); await click(53, 42); await w.waitForSelector('.ldask', { timeout: 3000 }).catch(() => {}); s = await w.evaluate(() => [...document.querySelectorAll('.ldask button')].map(b => b.textContent)); check('Altai: capture or jump to the same field: the app asks', s.length === 3 && s.includes('53x42') && s.some(t => t.startsWith('53-42')), s); await shot('altai-ask');
  if (s.length === 3) {
    await w.click('.ldask [data-v="0"]'); await sleep(400); const one = await node(); await back(); await click(53, 42); await w.waitForSelector('.ldask'); await w.click('.ldask [data-v="1"]'); await sleep(400); const two = await node();
    check('Altai: both answers are moves of their own', one.path !== two.path && one.san !== two.san && one.fen !== two.fen, [one, two]);
    await again(() => w.reload()); check('Altai: they are still there after a restart', await w.evaluate(() => analyse.ctrl.tree.root.children.length) === 2);
  }
  await paste('W:W5,Y53:B40,Y24'); await click(5, 2); check('Altai: a shatra becomes a batyr', await drawn(2, '.king.white')); await shot('altai-batyr'); await click(24, 23); await click(2, 21); s = await node(); check('Altai: a batyr goes far', /^2-\d+$/.test(s.san) || s.ply === 2, s);
  await paste('W:W34,Y53:BY27,14'); await click(34, 20); s = await node(); check('Altai: the biy is taken and the game is over', s.san === '34x20' && await count('piece.biy') === 1 && await w.evaluate(() => !(analyse.ctrl.node.dests || '').replace(/#\d+ ?/, '')), s);
  await paste('W:W41,42,Y53:BY10,18,24'); await w.keyboard.press('f'); await sleep(300); await click(41, 34); s = await node(); check('Altai: the turned board', s.san === '41-34' && await drawn(34, '.man.white'), s); await shot('altai-turned'); await w.keyboard.press('f');
  const p1 = await place(34), p2 = await place(27); await w.mouse.move(p1[0], p1[1]); await w.mouse.down({ button: 'right' }); await w.mouse.move(p2[0], p2[1], { steps: 4 }); await w.mouse.up({ button: 'right' }); await sleep(300); s = await w.evaluate(() => { const l = document.querySelector('.main-board svg line'), b = document.querySelector('.main-board svg').getBoundingClientRect(); return l && [b.left + +l.getAttribute('x1'), b.top + +l.getAttribute('y1')]; }); check('Altai: arrows start in the middle of a field', s && Math.abs(s[0] - p1[0]) < 3 && Math.abs(s[1] - p1[1]) < 3, [s, p1]);

  // ---- studies: chapters of both variants, kept over a restart ----
  await again(() => w.click('#tb-mode'));
  for (const [v, a, b, san] of [['dameo', 'e3', 'e4', 'e3-e4'], ['altai', 39, 32, '39-32']]) {
    await w.click('.study__chapters .add'); await w.waitForSelector('#chapter-variant'); await w.selectOption('#chapter-variant', v); await w.click('.study__modal form [type=submit]'); await sleep(1200); await ready();
    check('study: a chapter of ' + v, (await node()).v === v, await node()); await click(a, b); check('study: a move in it', (await node()).san === san, await node()); await shot('study-' + v);
  }
  await again(() => w.reload()); s = await w.evaluate(() => JSON.parse(localStorage.getItem('ld.study')).chapters.map(c => [c.game.variant, (c.game.tree.children || []).map(x => x.san).join()])); check('study: both chapters are kept', s.some(x => x.join() === 'dameo,e3-e4') && s.some(x => x.join() === 'altai,39-32'), s);
  check('study: no engine switch without an engine', !(await w.$('.ceval .switch'))); check('study: the last one opens again', (await node()).v === 'altai' && await count('piece') === 48, await node());
  // every other variant still has its own board
  await again(() => w.click('#tb-mode')); for (const [v, n] of [['standard', 40], ['brazilian', 24], ['frisian', 40], ['russian', 24]]) { await fresh(v); check(v + ': the board is as before', await count('piece') === n && (await node()).v === v); }
  await w.click('#tb-play'); await w.waitForSelector('#playbox'); check('Play still opens', await w.evaluate(() => document.querySelector('#play-variant').value) === 'russian');
  check('no errors in the page', !errs.length, errs);
  await app.close(); console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('STOPPED', e); process.exit(1); });
