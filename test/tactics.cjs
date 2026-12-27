// The tactics finder in the real app: button and key, the line, the arrow, playing it, studies. Needs playwright-core and electron.
//   ELECTRON=path to electron   SCAN=path to Scan (optional)   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = process.env.SCAN ? [{ id: 'scan', name: 'Scan 3.1', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true }] : [];
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-ta-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  const fen = f => paste('[Variant "Frisian"]\n[GameType "40"]\n[FEN "' + f + '"]\n\n*');
  const box = () => w.evaluate(() => { const b = document.querySelector('.ldtacticsbox'); return b && { line: [...b.querySelectorAll('.ldline.picked a')].map(a => a.textContent), text: b.querySelector('.body > p').textContent, scores: [...b.querySelectorAll('.ldline strong')].map(x => x.textContent), first: [...b.querySelectorAll('.ldline')].map(l => l.querySelector('a').textContent), sort: (b.querySelector('.ldsort') || {}).textContent, at: [...b.querySelectorAll('.ldline.picked a')].findIndex(a => a.classList.contains('active')) }; });
  const arrows = () => w.evaluate(() => analyse.ctrl.draughtsground.state.drawable.autoShapes.filter(s => s.brush === 'yellow').map(s => s.orig + s.dest));
  const sans = () => w.evaluate(() => analyse.ctrl.nodeList.map(n => n.san).filter(Boolean));
  const LINE = ['24-20', '15x24', '41-36', '26x46', '40-34', '46x40', '45x5'], FEN = 'W:W24,32,40,41,45,47,48:B1,2,4,9,15,16,26';
  let s;
  await ready(); check('no button in International', !(await w.$('.fbt.ldtactics'))); await w.keyboard.press('t'); check('and no box by key', !(await box()));
  await fen(FEN); check('Frisian: a button, but no box yet', !!(await w.$('.fbt.ldtactics')) && !(await box()));
  await w.click('.fbt.ldtactics'); await sleep(300); s = await box(); check('the button shows the line', s && LINE.every((m, i) => s.line[i] === m), s); check('it says what it wins', s && /king/.test(s.text), s);
  check('arrow for its first move', (await arrows()).join() === '2420', await arrows()); await shot('line');
  await w.click('.ldline.picked span:nth-child(3) a'); await sleep(700); check('a click plays the line up to there', (await sans()).join() === LINE.slice(0, 3).join(), await sans());
  s = await box(); check('the box keeps the line and marks the move', s && s.line[0] === LINE[0] && s.at === 2, s); check('the arrow is the next move', (await arrows()).join() === '2646', await arrows()); await shot('played');
  await w.keyboard.press('ArrowLeft'); await sleep(200); s = await box(); check('one move back', s && s.at === 1, s);
  await w.click('.ldline.picked span:nth-child(7) a'); await sleep(900); check('the whole line, moves already there are not added twice', (await sans()).join() === LINE.join() && await w.evaluate(() => analyse.ctrl.tree.root.children.length === 1), await sans());
  await w.keyboard.press('a'); await w.keyboard.press('ArrowUp'); await sleep(200); check('no arrow when arrows are off', !(await arrows()).length); await w.keyboard.press('a'); await sleep(200); check('and on again', (await arrows()).length === 1, await arrows());
  await again(() => w.click('#tb-new')); await sleep(300); s = await box(); check('stays open; the start has no combination', s && /No combination/.test(s.text), s);
  await fen('W:W28,32,33:B22,23,10'); await sleep(200); s = await box(); check('a capture is due', s && /has to capture/.test(s.text), s);
  if (process.env.SCAN) { await fen(FEN); await w.evaluate(() => { const c = analyse.ctrl; if (!c.ceval.enabled()) c.toggleCeval(); }); await w.waitForFunction(() => { const e = analyse.ctrl.node.ceval; return e && (e.depth >= 12 || e.win); }, null, { timeout: 15000 }); await sleep(300); s = await box(); check('the engine agrees', s && /engine plays it too/.test(s.text), s); await shot('engine'); await w.evaluate(() => analyse.ctrl.toggleCeval()); }
  else await fen(FEN);
  // ordinary exchanges
  await fen('B:W26,27,32,33,34,35,36,37,38,39,40,42,43,44,45,46,48,49,50:B2,3,4,5,6,7,8,9,10,11,12,13,15,16,17,18,19,20,25'); await sleep(200); s = await box(); check('exchanges are not shown at first', s && /No combination/.test(s.text) && !s.first.length, s);
  await w.click('#ld-exchanges'); await sleep(100); s = await box(); check('with the box ticked they are', s && s.first.length === 3, s);
  if (process.env.SCAN) {
    await w.waitForFunction(() => document.querySelectorAll('.ldline strong').length === 3, null, { timeout: 15000 }); await sleep(100); s = await box(); const v = s.scores.map(x => +x.replace('\u2212', '-'));
    check('scored for White and sorted, the best for Black first', v.every((x, i) => !i || v[i - 1] <= x) && !s.sort, s); check('it names the best move or agrees', /Scan 3.1/.test(s.text), s.text); await shot('exchanges');
    const second = s.first[1]; await w.click('.ldline:nth-child(2) span:nth-child(3) a'); await sleep(600); s = await box(); check('a click plays another line and picks it', (await sans())[0] === second && s.line[0] === second && s.at === 1 && s.first.length === 3, [await sans(), s]); check('the arrow follows that line', (await arrows()).length >= 1, await arrows());
    const kept = s.first.join(); await w.keyboard.press('ArrowRight'); await w.keyboard.press('ArrowUp'); await sleep(150); s = await box(); check('back at the start: same order', s.first.join() === kept, s);
    await again(() => w.reload()); await sleep(1500); s = await box(); check('the choice is kept', s && s.first.join() === kept && s.scores.length === 3, s);
  } else check('without an engine it says so', /no engine/.test(s.sort), s);
  await w.click('#ld-exchanges'); await sleep(150); s = await box(); check('and off again', s && !s.first.length, s); await w.keyboard.press('t'); await sleep(100); check('the key still works after a click on the tick box', !(await box())); await w.keyboard.press('t');
  await fen(FEN);
  await w.evaluate(() => { localStorage.setItem('ld.look', JSON.stringify({ ...JSON.parse(localStorage.getItem('ld.look') || '{}'), theme: 'dark' })); }); await again(() => w.reload()); await shot('dark');
  // a study
  await again(() => w.click('#tb-mode')); check('a study of International has no box', !(await box()));
  await w.evaluate(() => { document.querySelector('#varsel').value = 'frisian'; }); await again(() => w.evaluate(() => document.querySelector('#tb-newstudy').click())); await sleep(300); s = await box(); check('a Frisian study has it', !!s, s);
  await w.keyboard.press('t'); await sleep(150); check('the key closes it', !(await box())); check('and its arrow goes', !(await arrows()).length);
  check('no page errors', !errs.length, errs); await app.close();
  console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('TEST STOPPED', e); process.exit(1); });
