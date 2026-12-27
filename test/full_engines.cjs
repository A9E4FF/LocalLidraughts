// Dameo, Altai draughts, Turkish draughts and Artamonov's checkers with their engines in the real app: analysis, report and play. Needs playwright-core and electron.
//   ELECTRON=path to electron   DAMEO=path to dameo   ALTAI=path to altai   TURKISH=...   ARTAMONOV=...   APP=built app folder (default dist/app)   ONLY=dameo|altai|turkish|artamonov   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = [{ id: 'dameo-nn', name: 'Dameo NN', exe: process.env.DAMEO, variants: { dameo: 'dameo' }, params: {}, enabled: true }, { id: 'altai-nn', name: 'Altai NN', exe: process.env.ALTAI, variants: { altai: 'altai' }, params: {}, enabled: true },
  { id: 'turkish-nn', name: 'Turkish NN', exe: process.env.TURKISH, variants: { turkish: 'turkish' }, params: {}, enabled: true }, { id: 'artamonov-nn', name: 'Artamonov NN', exe: process.env.ARTAMONOV, variants: { artamonov: 'artamonov' }, params: {}, enabled: true }].filter(e => e.exe);
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-fe-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  const evaluation = () => w.evaluate(() => { const c = analyse.ctrl.node.ceval; return c && { cp: c.cp, win: c.win, d: c.depth, m: c.pvs.map(p => p.moves[0]) }; });
  const analysis = async (depth = 10) => { await w.evaluate(() => { const c = analyse.ctrl; if (!c.ceval.enabled()) c.toggleCeval(); }); await w.waitForFunction(d => { const e = analyse.ctrl.node.ceval; return e && (e.depth >= d || e.win); }, depth, { timeout: 9000 }).catch(() => {}); await sleep(200); return evaluation(); };
  const place = (sq, v, black) => w.evaluate(([sq, v, black]) => {
    const b = document.querySelector('cg-board').getBoundingClientRect(); let x, y, W = 7, H = 14;
    if (v === 'artamonov') { W = H = 8; y = Math.floor((sq - 1) / 4); x = (sq - 1) % 4 * 2 + 1 - y % 2; }
    else if (v !== 'altai') { W = H = 8; x = (sq - 1) % 8; y = Math.floor((sq - 1) / 8); }
    else for (let r = 0, n = 0; r < 14; r++) { const a = r === 3 || r === 10 ? 3 : r < 3 || r > 10 ? 2 : 0, z = 6 - a; if (sq <= n + z - a + 1) { x = a + sq - n - 1; y = r; break; } n += z - a + 1; }
    if (black) { x = W - 1 - x; y = H - 1 - y; }
    return [b.left + (x + .5) * b.width / W, b.top + (y + .5) * b.height / H];
  }, [sq, v, black]);
  const kept = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.play') || 'null'));
  const lines = () => w.evaluate(() => [...document.querySelectorAll('.pv_box .pv, .pv_box div')].map(e => e.textContent).join(' | '));
  const log = () => fs.readFileSync(ud + '/engine-log.txt', 'utf8');
  let s; await ready();
  const setup = async (v, color, fen) => {
    await w.click('#tb-play'); await sleep(400); if (!(await w.$('#playbox'))) { await ready(); if (!(await w.$('#playbox'))) await w.click('#tb-play'); } await w.waitForSelector('#playbox');
    await w.selectOption('#play-variant', v); if (fen) { await w.selectOption('#play-from', 'fen'); await w.fill('#play-fen', fen); }
    await w.evaluate(() => { const e = document.querySelector('#play-depth'); e.value = 3; e.dispatchEvent(new Event('input')); }); await w.selectOption('#play-think', 'none'); await w.selectOption('#play-timed', '');
    s = await w.evaluate(() => [...document.querySelector('#play-engine').options].map(o => o.text));
    await again(async () => { await w.click('#playbox [data-c=' + color + ']'); await sleep(300); const b = await w.$('.ldask button:last-child').catch(() => null); if (b) await b.click().catch(() => {}); }); // a game may still be running
  };
  const step = async (v, black, ...sqs) => { for (const q of sqs) { const p = await place(q, v, black); await w.mouse.click(p[0], p[1]); await sleep(90); } };

  for (const [v, name, letters] of [['dameo', 'Dameo NN', /[a-h][1-8]-[a-h][1-8]/], ['altai', 'Altai NN', /\d+-\d+/], ['turkish', 'Turkish NN', /[a-h][1-8]-[a-h][1-8]/], ['artamonov', 'Artamonov NN', /\d+[x-]\d+/]]) {
    if (process.env.ONLY && process.env.ONLY !== v) continue;
    await w.selectOption('#varsel', v); await again(() => w.click('#tb-new'));
    s = await analysis(); check(v + ': analysis of the start', s && s.d >= 10 && Math.abs(s.cp) < (v === 'artamonov' ? 200 : 80), s);
    check(v + ': its engine answers', log().includes(name) && (await w.evaluate(v => ldEngine(v).name, v)) === name);
    await w.evaluate(() => analyse.ctrl.ceval.multiPv(3)); await again(() => w.click('#tb-new')); await analysis(); await sleep(1500); s = await evaluation(); check(v + ': three lines', s && s.m.length === 3 && new Set(s.m).size === 3, s);
    s = await lines(); check(v + ': the lines show moves of this board', letters.test(s), s); await shot(v + '-analysis'); await w.evaluate(() => analyse.ctrl.ceval.multiPv(1));
    if (v === 'dameo') {
      await paste('W:Wc1,e1,g1:Bc2,c4,c6,e2,e4,e6,g2,g4,g6,a8'); s = await analysis(8); check('dameo: a capture has every square', s && s.m[0].split('x').length === 4, s); await shot('dameo-capture');
      await paste('W:WKd1,Kh1,c5:Bh8'); s = await analysis(); check('dameo: a win is shown', s && (s.win > 0 || s.cp > 300), s);
    } else if (v === 'turkish') {
      await paste('W:Wc4,h1:Bd4,f4,h5'); s = await analysis(8); check('turkish: a capture has every square', s && s.m[0].split('x').length === 3, s); await shot('turkish-capture');
      await paste('W:WKd1,Kh1,c5:Bh8'); s = await analysis(); check('turkish: a win is shown', s && (s.win > 0 || s.cp > 300), s);
      await paste('W:WKa1:Bh8,b1'); s = await analysis(6); check('turkish: a capture that leaves one piece each', s, s);
    } else if (v === 'artamonov') {
      await paste('W:W9,6,7,20:B:T10,10,0,0'); s = await analysis(8); check('artamonov: a man that is crowned on its way', s && (s.win > 0 || s.cp > 100), s); await shot('artamonov-capture');
      await paste('W:W21,17,10,5,6,32:B:T10,8,0,0'); s = await analysis(8); check('artamonov: a capture has every square', s && s.m[0].split('x').length >= 3, s);
      await paste('W:W30,1,25:B:T8,13,25,3'); s = await analysis(8); check('artamonov: the side that is far behind has lost', s && (s.win < 0 || s.cp < -300), s);
    } else {
      await paste('W:W41,Y53:B34,20,Y17'); s = await analysis(8); check('altai: a capture has every square', s && s.m[0] && s.m[0].split('x').length === 3, s); await shot('altai-capture');
      await paste('W:W30,Y53:B1,2,3,4,Y23'); s = await analysis(8); check('altai: it takes the biy and wins', s && s.win === 1, s);
      // a move and a capture between the same squares: the engine must get the move that was played
      await paste('W:W41,Y53:B49,Y10\n'); await w.evaluate(() => { const c = analyse.ctrl; c.userJump(''); }); const n = log().length; await analysis(8);
      check('altai: no complaint from the engine', !/error/.test(log().slice(n)), log().slice(n).match(/.*error.*/g));
    }
    // the report
    await paste(v === 'turkish' ? '[Variant "Turkish"]\n[White "Ann"]\n[Black "Ben"]\n\n1. a3-a4 d6-d5 2. e3-e4 h6-h5 *' : v === 'artamonov' ? '[Variant "Artamonov"]\n[White "Ann"]\n[Black "Ben"]\n\n1. 25x18 5x14 *' : v === 'dameo' ? '[Variant "Dameo"]\n[White "Ann"]\n[Black "Ben"]\n\n1. c3-c4 d6-c5 2. b2-b3 e6-e5 3. e3-e4 c7-c6 *' : '[Variant "Altai draughts"]\n[White "Ann"]\n[Black "Ben"]\n\n1. 42-35 20-27 2. 41-34 27x29 *');
    s = await w.evaluate(() => analyse.ctrl.mainline.length);
    await w.evaluate(() => { localStorage.setItem('ld.report', '0'); analyse.ctrl.ceval.maxDepth(8); }); if (!(await w.$('.ldreportbox'))) await w.keyboard.press('r'); await w.click('.ldstart');
    await w.waitForFunction(() => document.querySelector('.ldplayers') && !ldJudge.running(), null, { timeout: 60000 }); const r = await w.evaluate(() => [...document.querySelectorAll('.ldplayers .acc td')].map(x => x.textContent)); check(`${v}: game report (${s} positions)`, r.length === 2 && r.every(x => /^\d+%$/.test(x)), r); await shot(v + '-report');
    if (v === 'altai') { // a capture through the gate may be stopped there; Black has a batyr far away, so the game goes on
      for (const [button, end] of [['Stop at the gate', 10], ['Go on capturing', 5]]) {
        await setup('altai', 'w', 'W:W21,Y53:B14,8,Y18'); await step(v, false, 21, 10); await w.waitForSelector('.ldask'); if (end === 10) await shot('altai-gate');
        await w.evaluate(t => [...document.querySelectorAll('.ldask button')].find(b => b.textContent === t).click(), button); await sleep(300);
        if (end === 5) { await sleep(200); if (!(await kept()).moves.length) await step(v, false, 10, 5); await sleep(300); }
        const k = await kept(); check('altai: play, ' + button, k.moves[0] === (end === 10 ? '2110x' : '211005x'), k.moves); await w.evaluate(() => localStorage.removeItem('ld.play')); await w.evaluate(() => { localStorage.setItem('ld.mode', 'board'); }); await again(() => w.reload());
        await w.selectOption('#varsel', v); await again(() => w.click('#tb-new'));
      }
    }
    // a whole game, the user's moves are picked without thought
    for (const color of ['b', 'w']) {
      await setup(v, color); check(v + ': Play offers the engine', s.includes(name), s); await shot(v + '-play');
      let line = 0; // the pieces taken, beside the board
      const t = Date.now(); let k, i = 0;
      while ((k = await kept()).status === 'started' && Date.now() - t < 70000) {
        const button = await w.$('.ldask button:last-child'); if (button) { await button.click(); await sleep(150); continue; }
        const o = await w.evaluate(() => { const d = ldRoundData(); return d.possibleMoves && Object.entries(d.possibleMoves).flatMap(([f, t]) => t.match(/../g).map(x => [+f, +x])); });
        if (v === 'artamonov' && !line && k.moves.length > 7) { line = 1; await shot('artamonov-game-' + color); }
        if (!o || !o.length) { await sleep(40); continue; }
        const m = o[(i++ * 7) % o.length]; await step(v, color === 'b', ...(await w.$('cg-board piece.ghost') ? [m[1]] : m)); await sleep(80);
      }
      check(`${v}: a whole game as ${color} (${k.moves.length} half-moves, ${k.status}, ${k.winner})`, ['mate', 'draw'].includes(k.status) && k.winner !== color, [k.status, k.moves.length]); await shot(v + '-game');
      await w.evaluate(() => { localStorage.setItem('ld.mode', 'board'); localStorage.removeItem('ld.play'); }); await again(() => w.reload());
    }
  }
  check('no engine error', !/error message/.test(log()), (log().match(/.*error message.*/g) || []).slice(0, 5));
  check('no page errors', !errs.length, errs); await app.close();
  console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('TEST STOPPED', e); process.exit(1); });
