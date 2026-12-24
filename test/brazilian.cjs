// Brazilian engines in the real app: Soberana (UCI, through app/ucibridge.js) and rún (Hub). Needs playwright-core and electron.
//   ELECTRON=path to electron   SOBERANA=path to soberana   RUN=path to the Brazilian rún program   APP=built app folder (default dist/app)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const V = { brazilian: 'brazilian' };
const ENGINES = [{ id: 'soberana', name: 'Soberana', exe: process.env.SOBERANA, protocol: 'uci', variants: V, params: { threads: '2' }, enabled: true }];
if (process.env.RUN) ENGINES.push({ id: 'run-brazilian', name: 'rún', exe: process.env.RUN, cwd: process.env.RUN_DIR, variants: V, params: { threads: '1' }, enabled: true });
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-br-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = () => w.waitForFunction(() => window.analyse && analyse.ctrl && document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 });
  await ready();
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); await sleep(150); };
  const fen = f => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', '[Variant "Brazilian"]\n[GameType "26"]\n[FEN "' + f + '"]\n\n*'); await w.click('#modalok'); });
  const on = () => w.evaluate(() => { const c = analyse.ctrl; if (!c.ceval.enabled()) c.toggleCeval(); });
  const cev = () => w.evaluate(() => { const e = analyse.ctrl.node.ceval; return e && { cp: e.cp, win: e.win, d: e.depth, pvs: e.pvs.map(p => ({ cp: p.cp, win: p.win, m: p.moves.slice(0, 3) })) }; });
  const START = 'W:W21,22,23,24,25,26,27,28,29,30,31,32:B1,2,3,4,5,6,7,8,9,10,11,12';
  for (const e of ENGINES) {
    const n = e.name + ': ';
    await fen(START); await again(() => w.evaluate(id => { ldEngineSelect(id); }, e.id)); await on();
    await w.evaluate(() => analyse.ctrl.ceval.multiPv(1)); await fen(START); await sleep(1500);
    let c = await cev(); check(n + 'start position is about level', c && c.d >= 8 && Math.abs(c.cp) < 60, c);
    await w.evaluate(() => analyse.ctrl.ceval.multiPv(3)); await fen(START); await sleep(2500);
    c = await cev(); check(n + 'three lines, best first', c && c.pvs.length === 3 && c.pvs[0].cp >= c.pvs[1].cp && c.pvs[1].cp >= c.pvs[2].cp, c);
    if (e.id === 'soberana') await w.screenshot({ path: path.join(ud, 'lines.png') });
    await w.evaluate(() => analyse.ctrl.ceval.multiPv(1));
    await fen('B:W18,19,28,32:B1,2,14,K4'); await sleep(1200); const b = await cev(); check(n + 'score is from White\'s side', b && (b.win < 0 || b.cp < -100), b);
    // white man 22 takes 18, 11 and 4... : a capture of several pieces must keep all landing squares
    await fen('W:W22,29,32:B18,11,1,5'); await sleep(1200);
    c = await cev(); const uci = c && c.pvs[0].m[0]; check(n + 'capture of two pieces has every square', uci === '22x15x8', c);
    const shown = await w.evaluate(() => [...document.querySelectorAll('.pv_box .pv span')].map(x => x.textContent).join(' ')); check(n + 'and is shown in the line', /22x8|22x15/.test(shown), shown);
    await w.evaluate(u => analyse.ctrl.playUci(u.split('x').map(x => x.padStart(2, '0')).join('')), uci); await sleep(800);
    check(n + 'and can be played', await w.evaluate(() => analyse.ctrl.node.ply) === 1 && !!(await cev()), await cev());
  }
  // second panel
  await fen(START); await w.click('#tb-second'); await w.selectOption('#c2eng', 'soberana'); await w.fill('#c2depth', '12'); await w.evaluate(() => { document.querySelector('#c2lines').value = 3; document.querySelector('#c2lines').onchange(); document.querySelector('#c2depth').onchange(); });
  await sleep(2500); const two = await w.evaluate(() => document.querySelector('#c2out').innerText); check('second panel shows three lines', (two.match(/^[+-]?\d+\.\d\d/gm) || []).length === 3 && /depth 12/.test(two), two);
  await w.screenshot({ path: path.join(ud, 'second.png') }); await w.click('#c2close');
  // engine in a Brazilian study
  await again(() => w.click('#tb-mode'));
  const file = path.join(ud, 's.lstudy'), j = JSON.parse(await w.evaluate(() => localStorage.getItem('ld.study')));
  j.chapters[0].game = { variant: 'brazilian', headers: {}, tree: { fen: START } }; fs.writeFileSync(file, JSON.stringify(j));
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file); await again(() => w.click('#tb-openstudy'));
  await on(); await sleep(1500); const sv = await w.evaluate(() => analyse.ctrl.data.game.variant.key), sc = await cev(); check('engine works in a Brazilian study', sv === 'brazilian' && sc && sc.d >= 8, { sv, sc, ch: await w.evaluate(() => localStorage.getItem('ld.study').slice(0, 400)) });
  // the Engines window
  await w.evaluate(() => ldEngineManage()); await sleep(300); await w.screenshot({ path: path.join(ud, 'engines.png') });
  check('no page errors', !errs.length, errs); await app.close();
  console.log(failed ? failed + ' FAILED' : 'all passed', ud); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
