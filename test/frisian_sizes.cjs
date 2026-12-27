// Frisian draughts on 8x8, 12x12 and 14x14 in the real app: board, moves by click and by drag, studies, and with ENGINES also analysis and play.
//   ELECTRON=path to electron   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
//   ENGINES=folder with frisian8, frisian12 and frisian14 (optional)      ONLY=8, 12 or 14 (optional)   PART=board or play (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const sizes = process.env.ONLY ? [+process.env.ONLY] : [8, 12, 14], E = process.env.ENGINES;
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-sizes-'));
  fs.writeFileSync(ud + '/engines.json', JSON.stringify(E ? sizes.map(n => ({ id: 'frisian' + n + '-nn', name: 'Frisian ' + n + 'x' + n + ' NN', exe: path.join(E, 'frisian' + n), variants: { ['frisian' + n]: 'frisian' + n }, params: { threads: '1' }, enabled: true })) : []));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  let n = 10;
  const place = sq => w.evaluate(([sq, n]) => {
    const b = document.querySelector('.main-board cg-board').getBoundingClientRect(), f = document.querySelector('.main-board .cg-wrap').classList.contains('orientation-black'), h = n / 2;
    let y = Math.floor((sq - 1) / h), x = 2 * ((sq - 1) % h) + (y % 2 ? 0 : 1);
    if (f) { x = n - 1 - x; y = n - 1 - y; }
    return [b.left + (x + .5) * b.width / n, b.top + (y + .5) * b.height / n];
  }, [sq, n]);
  const click = async (...sqs) => { for (const s of sqs) { const p = await place(s); await w.mouse.click(p[0], p[1]); await sleep(120); } await sleep(400); };
  const drag = async (a, b) => { const p = await place(a), q = await place(b); await w.mouse.move(p[0], p[1]); await w.mouse.down(); await w.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 4 }); await w.mouse.move(q[0], q[1], { steps: 4 }); await w.mouse.up(); await sleep(400); };
  const node = () => w.evaluate(() => { const n = analyse.ctrl.node; return { fen: n.fen, san: n.san, ply: n.ply, v: analyse.ctrl.data.game.variant.key }; });
  const count = sel => w.evaluate(sel => document.querySelectorAll('.main-board cg-board ' + sel).length, sel);
  const drawn = async (sq, cls) => { const p = await place(sq); return w.evaluate(([x, y, cls]) => [...document.querySelectorAll('.main-board cg-board piece')].some(e => { const r = e.getBoundingClientRect(); return e.matches(cls) && Math.abs(r.left + r.width / 2 - x) < 3 && Math.abs(r.top + r.height / 2 - y) < 3; }), [...p, cls]); };
  const kept = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.play') || 'null'));
  // a game report, and whole games against the engine in which the user's moves are picked without thought
  const play = async (v, T) => {
    const half = n / 2, first = n * half - half * (half - 1) + 1, up = f => f - half + (Math.floor((f - 1) / half) % 2 ? 0 : 1);
    await paste(`[Variant "Frisian ${n}x${n}"]\n[White "Ann"]\n[Black "Ben"]\n\n1. ${first}-${up(first)} *`); await w.evaluate(() => { analyse.ctrl.userJump(analyse.ctrl.tree.root.children[0].id); analyse.ctrl.redraw(); }); await sleep(300); // to the end of the game, then five more moves
    for (let i = 0; i < 5; i++) await click(...await w.evaluate(() => { const d = analyse.ctrl.draughtsground.state.movable.dests, k = Object.keys(d)[1] || Object.keys(d)[0]; return [+k, +d[k][0]]; }));
    await w.evaluate(() => { localStorage.setItem('ld.report', '0'); analyse.ctrl.ceval.maxDepth(8); }); if (!(await w.$('.ldreportbox'))) await w.keyboard.press('r'); await w.click('.ldstart');
    await w.waitForFunction(() => document.querySelector('.ldplayers') && !ldJudge.running(), null, { timeout: 60000 });
    const r = await w.evaluate(() => [...document.querySelectorAll('.ldplayers .acc td')].map(x => x.textContent)); check(T + 'a game report', r.length === 2 && r.every(x => /^\d+%$/.test(x)), r); await shot(v + '-report');
    for (const color of ['b', 'w']) {
      await w.click('#tb-play'); await sleep(400); if (!(await w.$('#playbox'))) { await ready(); if (!(await w.$('#playbox'))) await w.click('#tb-play'); } await w.waitForSelector('#playbox');
      await w.selectOption('#play-variant', v); await w.evaluate(() => { const e = document.querySelector('#play-depth'); e.value = 3; e.dispatchEvent(new Event('input')); }); await w.selectOption('#play-think', 'none'); await w.selectOption('#play-timed', '');
      const s = await w.evaluate(() => [...document.querySelector('#play-engine').options].map(o => o.text)); check(T + 'Play offers the engine', s.length === 1 && s[0].includes(n + 'x' + n + ' NN'), s);
      await again(() => w.click('#playbox [data-c=' + color + ']'));
      const t = Date.now(); let k, i = 0;
      while ((k = await kept()).status === 'started' && Date.now() - t < 75000) {
        const o = await w.evaluate(() => { const d = ldRoundData(); return d.possibleMoves && Object.entries(d.possibleMoves).flatMap(([f, t]) => t.match(/../g).map(x => [+f, +x])); });
        if (!o || !o.length) { await sleep(40); continue; }
        const m = o[(i++ * 7) % o.length]; for (const q of m) { const p = await place(q); await w.mouse.click(p[0], p[1]); await sleep(60); } await sleep(60);
        if (i === 12) await shot(v + '-game-' + color);
      }
      check(`${T}a whole game as ${color} (${k.moves.length} half-moves, ${k.status}, ${k.winner})`, ['mate', 'draw'].includes(k.status) && k.winner !== color, [k.status, k.moves.length, k.moves.slice(-3)]);
      await w.evaluate(() => { localStorage.setItem('ld.mode', 'board'); localStorage.removeItem('ld.play'); }); await again(() => w.reload());
    }
  };
  await ready();
  for (n of sizes) {
    const v = 'frisian' + n, T = n + 'x' + n + ': ', h = n / 2, all = n * h, men = h * (h - 1);
    if (E && process.env.PART !== 'board') await play(v, T);
    if (process.env.PART === 'play') continue;
    if (await w.evaluate(() => document.querySelector('#tb-mode').textContent) !== 'Studies') await again(() => w.click('#tb-mode'));
    await w.selectOption('#varsel', v); await again(() => w.click('#tb-new'));
    let s = await node(); check(T + 'a new board', s.v === v && await count('piece') === 2 * men && await drawn(1, '.man.black') && await drawn(all, '.man.white') && await drawn(men, '.man.black') && !await drawn(men + 1, '.man'), [s, await count('piece')]);
    check(T + 'the numbers of the fields', await w.evaluate(all => { const t = [...document.querySelectorAll('.main-board fieldnumber')].map(e => e.textContent); return t.length === all && t[0] === '1' && t[all - 1] === String(all); }, all));
    check(T + 'pieces are as large as the fields', await w.evaluate(n => { const b = document.querySelector('.main-board cg-board').getBoundingClientRect(), p = document.querySelector('.main-board cg-board piece').getBoundingClientRect(); return Math.abs(p.width - b.width / n) < 1 && Math.abs(b.width - b.height) < 1; }, n));
    await shot(v);
    const a = all - men + 1, up = f => f - h + (Math.floor((f - 1) / h) % 2 ? 0 : 1); // first white man, and the field to its upper right
    await click(a, up(a)); s = await node(); check(T + 'a move by clicks', s.ply === 1 && await drawn(up(a), '.man.white'), s);
    const d = await w.evaluate(() => { const d = analyse.ctrl.draughtsground.state.movable.dests, k = Object.keys(d).pop(); return [+k, +d[k][0]]; });
    const text = await w.evaluate(() => document.querySelector('.pdn textarea, textarea.copyable, .copyables textarea').value); check(T + 'the PDN below the board names the size', text.includes(`"40,W,${n},${n},N2,0"`), text);
    await drag(...d); s = await node(); check(T + 'a move by dragging', s.ply === 2 && s.san === d.join('-'), [s, d]);
    // captures: along a row, up a file, a chain of two, a king from corner to corner
    const c = all / 2 + 2; // second field of the row below the middle (no edge near it)
    await paste(`W:W${c}:B${c + 1},1`); await click(c, c + 2); s = await node(); check(T + 'a capture along the row', s.san === c + 'x' + (c + 2) && await count('piece') === 2, s);
    await paste(`W:W${c}:B${c - n},1`); await drag(c, c - 2 * n > 0 ? c - 2 * n : c); s = await node(); check(T + 'a capture up the file', s.san === c + 'x' + (c - 2 * n), s);
    const on = c + 2 - 2 * n; // two pieces: along the row, then up the file
    await paste(`W:W${c}:B${c + 1},${c + 2 - n},1`); await click(c, on); s = await node(); check(T + 'a capture of two', s.san === c + 'x' + on && await count('piece') === 2 && await count('piece.ghost') === 0, [s, on]);
    await w.keyboard.press('f'); await sleep(400); check(T + 'the turned board', await drawn(on, '.white')); await click(...await w.evaluate(() => { const d = analyse.ctrl.draughtsground.state.movable.dests, k = Object.keys(d)[0]; return [+k, +d[k][0]]; })); check(T + 'a move on the turned board', (await node()).ply === 2, await node()); await w.keyboard.press('f');
    await paste(`W:WK${all - h + 1},${all}:B${h + h},1`); await click(all - h + 1, h); s = await node(); check(T + 'a king over the whole board', /x/.test(s.san || '') && await drawn(+s.san.split('x').pop(), '.king.white'), s); await shot(v + '-king');
    // three moves with one king
    await paste(`W:WK${all},${all - h + 1}:B2,${3 * h + 1}`); const t = all - h;
    for (const m of [[all, t], [3 * h + 1, 4 * h + 1], [t, all], [4 * h + 1, 5 * h + 2], [all, t], [2, h + 3]]) await click(...m);
    s = await w.evaluate(all => [analyse.ctrl.node.ply, Object.keys(analyse.ctrl.draughtsground.state.movable.dests), analyse.ctrl.node.fen], all); check(T + 'after three moves the king has to wait', s[0] === 6 && !s[1].includes(String(t)) && s[1].length === 1, s);
    if (E) { // several lines, arrows; then a game report is made by the same code as elsewhere
      await w.selectOption('#varsel', v); await again(() => w.click('#tb-new'));
      await w.evaluate(() => { analyse.ctrl.ceval.multiPv(3); if (!analyse.ctrl.ceval.enabled()) analyse.ctrl.toggleCeval(); analyse.ctrl.redraw(); });
      const ok = await w.waitForFunction(() => { const c = analyse.ctrl.node.ceval; return c && c.depth >= 8 && c.pvs.length === 3 && c.pvs[0].moves.length > 1; }, null, { timeout: 20000 }).then(() => true, () => false);
      s = await w.evaluate(() => analyse.ctrl.node.ceval && { d: analyse.ctrl.node.ceval.depth, p: analyse.ctrl.node.ceval.pvs.map(p => [p.cp, p.moves.slice(0, 3).join(' ')]) }); check(T + 'three lines of the engine', ok, s); console.log('    ', JSON.stringify(s)); await sleep(300); await shot(v + '-engine');
      await paste(`W:WK${all},${all - h + 1}:BK${h + 1},${h + 2}:K0,0,0,0`); await sleep(1500); check(T + 'the engine follows to another position', await w.evaluate(() => !!analyse.ctrl.node.ceval), await node());
      await paste(`W:W${c}:B${c + 1},${c + 2 - n},${all}`); const cap = await w.waitForFunction(() => analyse.ctrl.node.ceval && analyse.ctrl.node.ceval.pvs[0].moves[0], null, { timeout: 8000 }).then(x => x.jsonValue(), () => ''); check(T + 'a capture of two in the engine\u2019s line', cap === [c, c + 2, on].join('x'), cap);
      await w.evaluate(() => { if (analyse.ctrl.ceval.enabled()) analyse.ctrl.toggleCeval(); });
    }
    // a chapter of a study survives a restart
    await again(() => w.click('#tb-mode'));
    await w.evaluate(v => { const o = document.querySelector('.study__chapters .add, .study__chapters button.add'); if (o) o.click(); return v; }, v); await sleep(500);
    const form = await w.evaluate(v => { const o = document.querySelector(`#chapter-variant option[value=${v}]`); if (!o) return false; o.parentElement.value = v; o.parentElement.dispatchEvent(new Event('change')); return true; }, v); check(T + 'in the window for a new chapter', form);
    if (form) { const q = w.waitForNavigation({ timeout: 3000 }).catch(() => 0); await w.evaluate(() => { const f = document.querySelector('.study__modal form, form.chapter-new, form.form3'); (f.querySelector('button[type=submit]') || f.querySelector('.submit')).click(); }); await q; await sleep(1200); await ready();
      s = await node(); check(T + 'a chapter', s.v === v && await count('piece') === 2 * men, s); await click(a, up(a)); await again(() => w.evaluate(() => location.reload())); await w.evaluate(() => { analyse.ctrl.userJump(analyse.ctrl.tree.root.children.length ? analyse.ctrl.tree.root.children[0].id : ''); analyse.ctrl.redraw(); }); await sleep(400);
      s = await node(); check(T + 'it is there after a restart', s.v === v && s.ply === 1 && await drawn(up(a), '.man.white'), s); await shot(v + '-study'); }
  }
  check('no errors in the page', !errs.length, errs);
  await app.close(); console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
