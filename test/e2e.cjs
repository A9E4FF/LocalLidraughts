// Tests in the real app (Electron window, real engine). Needs playwright-core and electron, and these variables:
//   ELECTRON=path to electron   SCAN=path to the Scan program   APP=built app folder (default dist/app)
const { _electron } = require('playwright-core'); const fs = require('fs'), os = require('os'), path = require('path'), { execSync } = require('child_process');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = [{ id: 'scan', name: 'Scan', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true }];
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
const engines = () => { try { return execSync('ps -C ' + path.basename(process.env.SCAN) + ' -o pid --no-headers').toString().trim().split('\n').length; } catch { return 0; } };
async function start(ud) {
  fs.mkdirSync(ud, { recursive: true }); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }); const w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message)); w.on('console', m => { if (/START ERROR|failed/i.test(m.text()) && !/ERR_FILE_NOT_FOUND/.test(m.text())) errs.push(m.text()); });
  const ready = () => w.waitForFunction(() => window.analyse && analyse.ctrl && document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 });
  await ready();
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); await sleep(150); };
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  const st = () => w.evaluate(() => { const c = analyse.ctrl; return { v: c.data.game.variant.key, n: c.mainline.length - 1, ply: c.node.ply, side: c.bottomColor(), toast: (document.querySelector('.ldtoast') || {}).textContent }; });
  const end = () => w.evaluate(() => { const c = analyse.ctrl; let p = '', n = c.tree.root; while (n.children[0]) { n = n.children[0]; p += n.id; } c.userJump(p); c.redraw(); });
  return { app, w, errs, ready, again, paste, st, end };
}
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-e2e-')); let a = await start(ud), { w } = a;
  const G = '[GameType "20"]\n\n1. 32-28! 19-23 2. 28x19 14x23 3. 37-32 *';
  // board kept
  await a.paste(G); check('pasted game with attached symbols is complete', (await a.st()).n === 5, await a.st());
  await a.end(); await w.evaluate(() => analyse.ctrl.flip()); await a.again(() => w.evaluate(() => { ldEngineSelect('scan'); }));
  let s = await a.st(); check('engine change keeps game, move and board side', s.n === 5 && s.ply === 5 && s.side === 'black', s);
  await a.again(() => w.click('#tb-mode')); await a.again(() => w.click('#tb-mode')); s = await a.st(); check('Studies and back keeps the board', s.n === 5 && s.ply === 5, s);
  await a.paste('[Variant "Frisian"]\n[GameType "40"]\n\n1. 32-28 19-23 *'); await a.again(() => w.evaluate(() => { ldEngineSelect('scan'); })); s = await a.st(); check('Frisian game stays Frisian', s.v === 'frisian' && s.n === 2, s);
  await a.paste('[GameType "20"]\n\n1. 32-28 (1. 1-50) 19-23 *'); s = await a.st(); check('unreadable variation is reported', s.n === 2 && /1-50/.test(s.toast || ''), s);
  await w.evaluate(() => { analyse.ctrl.userJump(''); analyse.ctrl.redraw(); analyse.ctrl.playUci('3127'); }); await sleep(400);
  await a.app.close(); a = await start(ud); w = a.w; check('board is back after closing the app', await w.evaluate(() => analyse.ctrl.tree.root.children.length) === 2 && (await a.st()).n === 2, await a.st());
  await a.again(() => w.click('#tb-new')); s = await a.st(); check('New board is empty', s.n === 0, s);
  // engines
  await a.paste(G); await a.end(); await w.evaluate(() => { const c = analyse.ctrl; if (!c.ceval.enabled()) c.toggleCeval(); c.ceval.infinite(true); }); await sleep(700); check('one engine runs', engines() === 1, engines());
  for (let i = 0; i < 4; i++) { await a.paste(G); await a.end(); await sleep(1300); } check('still one engine after four restarts of the page', engines() === 1, engines());
  const cev = () => w.evaluate(() => { const e = analyse.ctrl.node.ceval; return e && { cp: e.cp, win: e.win, d: e.depth, pv: e.pvs.map(p => p.win || p.cp) }; });
  check('engine answers after a restart', !!(await cev()), await cev()); await w.evaluate(() => analyse.ctrl.ceval.infinite(false));
  const level = async (fen, lines) => { await w.evaluate(m => analyse.ctrl.ceval.multiPv(m), lines); await a.paste('[GameType "20"]\n[FEN "' + fen + '"]\n\n*'); await sleep(1300); return cev(); };
  for (const [fen, sign] of [['W:W28,29:B23', 1], ['B:W23:B18,19', -1]]) { const one = await level(fen, 1), two = await level(fen, 2); check('immediate win ' + fen, one && two && one.win === sign && two.win === sign, { one, two }); }
  const sides = await w.evaluate(async () => { const c = analyse.ctrl; const m = c.node.dests.split(' ')[1]; return [c.node.ply, c.turnColor()]; }); check('Black to move first: ply and side', sides[0] === 1 && sides[1] === 'black', sides);
  let one = await level('W:WK50,K49,28:B3', 1), two = await level('W:WK50,K49,28:B3', 2); check('king endgame: both show a win of the same length', one.win > 0 && one.win === two.win, { one, two });
  // keyboard and game report
  await a.paste('[GameType "26"]\n\n1. c3-d4 f6-g5 2. b2-c3 g7-f6 *'); s = await a.st(); check('a1-h8 notation is read', s.v === 'brazilian' && s.n === 4, s);
  await a.paste('[GameType "20"]\n[White "Ann"]\n[Black "Ben"]\n\n1. 32-28 19-23 2. 28x19 14x23 3. 37-32 10-14 4. 32-28 23x32 *'); await w.keyboard.press('ArrowRight'); await w.keyboard.press('ArrowRight'); await sleep(200); check('arrow keys step through the game', (await a.st()).ply === 2, await a.st());
  await w.evaluate(() => { localStorage.setItem('ld.report', '0'); analyse.ctrl.ceval.multiPv(2); analyse.ctrl.ceval.maxDepth(8); }); if (!(await w.$('.ldreportbox'))) await w.keyboard.press('r'); await w.click('.ldstart');
  await w.waitForFunction(() => document.querySelector('.ldplayers') && !ldJudge.running(), null, { timeout: 90000 });
  const rep = () => w.evaluate(() => ({ names: [...document.querySelectorAll('.ldplayers .head td')].map(x => x.textContent), acc: [...document.querySelectorAll('.ldplayers .acc td')].map(x => x.textContent), left: !!document.querySelector('.ldstart') }));
  let rp = await rep(); check('report: names, accuracy, nothing left to analyse', rp.names.join() === 'Ann,Ben' && rp.acc.every(x => /^\d+%$/.test(x)) && !rp.left, rp); await w.screenshot({ path: path.join(ud, 'report.png') });
  await a.again(() => w.evaluate(() => { ldEngineSelect('scan'); })); rp = await rep(); check('report is still there after a restart of the page', rp.acc.length === 2 && !rp.left, rp);
  // a finished report stays as it is until a new analysis is asked for
  const same = () => w.evaluate(() => { analyse.ctrl.redraw(); return [document.querySelector('.ldplayers').innerText, document.querySelector('.ldgraph polygon').getAttribute('points'), analyse.ctrl.mainline.map(n => (n.glyphs || []).map(g => g.symbol).join('')).join(), !!document.querySelector('.ldstart'), document.querySelector('.ldagain span').textContent].join('|'); });
  const before = await same(), steps = async () => { for (const p of [0, 1, 3, 4]) { await w.evaluate(k => { const c = analyse.ctrl; c.userJump(c.mainline.slice(1, k + 1).map(n => n.id).join('')); c.redraw(); }, p); await sleep(450); } };
  for (const [what, f] of [['more depth', () => analyse.ctrl.cevalSetMaxDepth(11)], ['one line', () => analyse.ctrl.cevalSetMultiPv(1)], ['three lines', () => analyse.ctrl.cevalSetMultiPv(3)], ['less depth', () => analyse.ctrl.cevalSetMaxDepth(7)]]) {
    await w.evaluate(f); await sleep(300); const a = await same(); await steps(); const b = await same(); check('report stays: ' + what + ', then walking through the game', a === before && b === before, { before, a, b }); }
  // lidraughts starts the engine at most once in 0.8 s, so after quick moves the lines come a little later
  const live = await w.waitForFunction(() => { const e = analyse.ctrl.node.ceval; return document.querySelectorAll('.pv_box .pv strong').length === 3 && e && e.pvs.length === 3 && !analyse.ctrl.ceval.isComputing(); }, null, { timeout: 8000 }).then(() => true, () => false);
  check('the live panel follows the setting', live, await w.evaluate(() => { const e = analyse.ctrl.node.ceval; return { rows: document.querySelectorAll('.pv_box .pv strong').length, depth: e && e.depth, lines: e && e.pvs.length }; }));
  await a.again(() => w.evaluate(() => { ldEngineSelect('scan'); })); check('report stays after a restart too', (await same()) === before, [before, await same()]);
  await w.evaluate(() => { analyse.ctrl.cevalSetMultiPv(1); analyse.ctrl.cevalSetMaxDepth(9); analyse.ctrl.userJump(''); analyse.ctrl.redraw(); }); await w.click('.ldredo'); await sleep(250); check('during a new analysis the old report is still shown', await w.evaluate(() => ldJudge.running() && !!document.querySelector('.ldplayers')));
  await w.waitForFunction(() => !ldJudge.running(), null, { timeout: 60000 }); await sleep(200); check('"Analyse again" uses the new depth and leaves the number of lines alone', await w.evaluate(() => /depth (9|\d\d)$/.test(document.querySelector('.ldagain span').textContent) && +analyse.ctrl.ceval.multiPv() === 1 && analyse.ctrl.tree.root.rep.pvs.length > 1), await same());
  // endgames: deeper than the setting, and the setting stays
  await w.evaluate(() => { analyse.ctrl.ceval.multiPv(2); analyse.ctrl.ceval.maxDepth(8); }); await a.paste('[GameType "20"]\n[FEN "W:W33,38,42:B13,K3"]\n\n1. 33-29 13-18 *'); if (!(await w.$('.ldreportbox'))) await w.keyboard.press('r'); await w.click('.ldstart');
  await w.waitForFunction(() => document.querySelector('.ldagain') && !ldJudge.running(), null, { timeout: 90000 });
  const deep = await w.evaluate(() => analyse.ctrl.mainline.map(n => (n.rep ? [n.rep.depth, n.rep.pvs[0].win || 0] : [0, 0]))); check('endgame positions are searched deeper or until a win', deep.every(([d, win]) => d > 14 || win) && await w.evaluate(() => +analyse.ctrl.ceval.maxDepth() === 8 && ldSearchDepth() === 0), deep);
  // links that leave the page
  await w.evaluate(() => { analyse.ctrl.actionMenu.open = true; analyse.ctrl.redraw(); }); await sleep(200);
  const leaving = () => w.evaluate(() => [...document.querySelectorAll('a[href], form[action]')].filter(x => x.offsetParent && !/^#/.test(x.getAttribute('href') || '#x')).map(x => x.outerHTML.slice(0, 120)).concat([...document.querySelectorAll('form[action]')].filter(x => x.offsetParent).map(x => x.outerHTML.slice(0, 160))));
  check('no menu entry leads out of the app (board)', !(await leaving()).length, await leaving()); await w.screenshot({ path: path.join(ud, 'menu.png') });
  // studies
  const study = () => w.evaluate(() => { const j = JSON.parse(localStorage.getItem('ld.study')); return { name: j.name, moves: JSON.stringify(j).split('"san"').length - 1 }; }), dlg = () => w.evaluate(() => !!document.querySelector('.ldask'));
  await a.again(() => w.click('#tb-mode')); await a.again(() => w.click('#tb-newstudy')); check('blank study is replaced without a question', !(await dlg()));
  await w.evaluate(() => analyse.ctrl.playUci('3228')); await sleep(150); await w.click('#tb-newstudy'); await sleep(300); check('changed study: question appears', await dlg());
  await w.screenshot({ path: path.join(ud, 'ask.png') }); await w.click('.ldask [data-v=cancel]'); await sleep(500); check('Cancel keeps it', (await study()).moves === 1, await study());
  const file = path.join(ud, 's.lstudy'); await a.app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  await w.click('#tb-newstudy'); await a.again(() => w.click('.ldask [data-v=save]')); check('Save writes the file, then opens the new study', fs.readFileSync(file, 'utf8').includes('32-28') && (await study()).moves === 0, await study());
  await a.again(() => w.click('#tb-openstudy')); check('Open study', (await study()).moves === 1, await study()); await a.again(() => w.click('#tb-newstudy')); check('saved study is replaced without a question', (await study()).moves === 0, await study());
  await w.evaluate(() => analyse.ctrl.playUci('3228')); await sleep(150); await w.click('#tb-newstudy'); await a.again(() => w.click('.ldask [data-v=discard]')); check('Don\'t save opens the new study', (await study()).moves === 0, await study());
  await w.evaluate(() => analyse.ctrl.playUci('3228')); await a.app.close(); a = await start(ud); w = a.w; check('last study move survives closing at once', (await study()).moves === 1, await study());
  check('no page errors', !a.errs.length, a.errs); await a.app.close(); await sleep(400); check('no engine left after closing', engines() === 0, engines());
  console.log(failed ? failed + ' FAILED' : 'all passed', ud); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
