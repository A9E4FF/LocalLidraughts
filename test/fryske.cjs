// Frisian draughts with Fryske in the real app: choice of engine, analysis, report and play. Needs playwright-core and electron.
//   ELECTRON=path to electron   SCAN=path to Scan   FRYSKE=path to fryske   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = [{ id: 'scan', name: 'Scan 3.1', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true }, { id: 'fryske', name: 'Fryske', exe: process.env.FRYSKE, variants: { frisian: 'frisian' }, params: {}, enabled: true }];
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-fy-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  const fen = f => paste('[Variant "Frisian"]\n[GameType "40"]\n[FEN "' + f + '"]\n\n*');
  const evaluation = () => w.evaluate(() => { const c = analyse.ctrl.node.ceval; return c && { cp: c.cp, win: c.win, d: c.depth, m: c.pvs.map(p => p.moves[0]) }; });
  const analysis = async (depth = 10) => { await w.evaluate(() => { const c = analyse.ctrl; if (!c.ceval.enabled()) c.toggleCeval(); }); await w.waitForFunction(d => { const e = analyse.ctrl.node.ceval; return e && (e.depth >= d || e.win); }, depth, { timeout: 9000 }).catch(() => {}); await sleep(200); return evaluation(); };
  let s;
  await ready(); await w.selectOption('#varsel', 'frisian'); await again(() => w.click('#tb-new'));
  s = await w.evaluate(() => [ldEngineList('frisian').map(e => e.id), ldEngine('frisian').id, ldEngineList('standard').map(e => e.id)]); check('Frisian has both engines, Scan stays the default, International has only Scan', JSON.stringify(s) === '[["scan","fryske"],"scan",["scan"]]', s);
  await again(() => w.evaluate(() => ldEngineSelect('fryske'))); s = await analysis(); check('analysis of the start', s && s.d >= 10 && Math.abs(s.cp) < 60, s);
  check('it is Fryske that answers', /Fryske/.test(await w.evaluate(() => document.querySelector('.ceval, .analyse__tools').innerText + ldEngine('frisian').name)) && fs.readFileSync(ud + '/engine-log.txt', 'utf8').includes('id name=Fryske'));
  await w.evaluate(() => analyse.ctrl.ceval.multiPv(3)); await again(() => w.click('#tb-new')); await analysis(); await sleep(1500); s = await evaluation(); check('three lines', s && s.m.length === 3 && new Set(s.m).size === 3, s); await shot('analysis'); await w.evaluate(() => analyse.ctrl.ceval.multiPv(1));
  await fen('W:W28,38,47:B22,19,9,1'); s = await analysis(); check('a capture in its line has every square', s && s.m[0] && s.m[0].length >= 4, s); await shot('capture');
  await fen('W:WK50,K49,28:B3'); s = await analysis(); check('a win is shown for White', s && s.win > 0, s);
  await fen('B:W3,28:BK50,K49'); s = await analysis(); check('and for Black', s && (s.win < 0 || s.cp < -200), s);
  await fen('W:WK46,31,36:BK5,20,15'); s = await analysis(); check('kings', !!s, s);
  // the game report
  await paste('[Variant "Frisian"]\n[GameType "40"]\n[White "Ann"]\n[Black "Ben"]\n\n1. 32-28 19-23 2. 28x19 14x23 3. 37-32 10-14 4. 41-37 14-19 *');
  await w.evaluate(() => { localStorage.setItem('ld.report', '0'); analyse.ctrl.ceval.maxDepth(8); }); if (!(await w.$('.ldreportbox'))) await w.keyboard.press('r'); await w.click('.ldstart');
  await w.waitForFunction(() => document.querySelector('.ldplayers') && !ldJudge.running(), null, { timeout: 60000 }); s = await w.evaluate(() => [...document.querySelectorAll('.ldplayers .acc td')].map(x => x.textContent)); check('game report', s.length === 2 && s.every(x => /^\d+%$/.test(x)), s); await shot('report');
  // a whole game
  const kept = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.play') || 'null'));
  await w.click('#tb-play'); await sleep(300); if (!(await w.$('#playbox'))) { await ready(); await w.click('#tb-play'); } await w.waitForSelector('#playbox'); await w.selectOption('#play-variant', 'frisian');
  s = await w.evaluate(() => [[...document.querySelector('#play-engine').options].map(o => o.text), document.querySelector('#play-engine').value]); check('Play offers it, Scan stays the default', s[0].includes('Fryske') && s[1] === 'scan', s); await shot('play');
  await w.selectOption('#play-engine', 'fryske'); await w.evaluate(() => { const e = document.querySelector('#play-depth'); e.value = 3; e.dispatchEvent(new Event('input')); }); await w.selectOption('#play-think', 'none'); await w.selectOption('#play-timed', '');
  await again(() => w.click('#playbox [data-c=b]')); const t = Date.now(); let k, i = 0;
  while ((k = await kept()).status === 'started' && Date.now() - t < 100000) {
    const o = await w.evaluate(() => { const d = ldRoundData(); return d.possibleMoves && Object.entries(d.possibleMoves).flatMap(([f, t]) => t.match(/../g).map(x => [+f, +x])); });
    if (!o || !o.length) { await sleep(40); continue; }
    const m = o[(i++ * 7) % o.length], half = await w.$('cg-board piece.ghost');
    for (const sq of half ? [m[1]] : m) { const p = await w.evaluate(sq => { const b = document.querySelector('cg-board').getBoundingClientRect(), s = b.width / 10, r = Math.floor((sq - 1) / 5), c = 2 * ((sq - 1) % 5) + (r % 2 ? 0 : 1); return [b.left + (9 - c + .5) * s, b.top + (9 - r + .5) * s]; }, sq); await w.mouse.click(p[0], p[1]); await sleep(60); }
    await sleep(80);
  }
  check(`a whole game against it (${k.moves.length} half-moves, ${k.status})`, ['mate', 'draw'].includes(k.status), [k.status, k.moves.length]); await shot('game');
  check('no page errors', !errs.length, errs); await app.close();
  console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('TEST STOPPED', e); process.exit(1); });
