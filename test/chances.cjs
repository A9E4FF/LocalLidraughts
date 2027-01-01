// The chances below the board in Frisian draughts, in the real app.
//   ELECTRON=path to electron   SCAN=path to the Scan program   APP=built app folder (default dist/app)   SHOTS=folder (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-chances-'));
  fs.writeFileSync(ud + '/engines.json', JSON.stringify([{ id: 'scan', name: 'Scan', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true }]));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => window.analyse && analyse.ctrl && document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const paste = async t => { const nav = w.waitForNavigation({ timeout: 8000 }); await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); await nav; await ready(); };
  const line = () => w.evaluate(() => { const b = document.querySelector('#ld-chances'); return b && b.textContent; });
  const engine = () => w.evaluate(() => { const c = analyse.ctrl; c.ceval.maxDepth(12); if (!c.ceval.enabled()) c.toggleCeval(); c.redraw(); });
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const until = async re => { for (let i = 0; i < 60 && !re.test(await line() || ''); i++) await sleep(200); return line(); };
  await ready();
  await paste('[Variant "Frisian"]\n[GameType "40"]\n\n*'); await engine();
  let t = await until(/Endgame/); check('opening: which endgame is coming', /^Endgame: White better \d+%  ·  Equal \d+%  ·  Black better \d+%$/.test(t), t); check('the three add up', (t.match(/\d+/g) || []).reduce((a, b) => a + +b, 0) === 100, t); await shot('chances-opening');
  const fits = await w.evaluate(() => { const b = document.querySelector('#ld-chances').getBoundingClientRect(), u = document.querySelector('.analyse__controls').getBoundingClientRect(), board = document.querySelector('.main-board cg-board').getBoundingClientRect();
    return { below: b.top >= board.bottom, clear: b.bottom <= u.top || b.right <= u.left || b.left >= u.right, inside: b.bottom <= innerHeight, b: [b.top, b.bottom], u: [u.top, u.left], h: innerHeight }; });
  check('the line is below the board and clear of the buttons', fits.below && fits.clear && fits.inside, fits);
  await paste('[Variant "Frisian"]\n[GameType "40"]\n[FEN "W:W31,37,38,42,43:B8,9,12,13,19"]\n\n*'); await engine();
  t = await until(/Draw/); check('endgame: win, draw and loss', /^White wins \d+%  ·  Draw \d+%  ·  Black wins \d+%$/.test(t), t); await shot('chances-endgame');
  check('percentages add up', (t.match(/\d+/g) || []).reduce((a, b) => a + +b, 0) === 100, t);
  await w.evaluate(() => { ldChances.toggle(); analyse.ctrl.redraw(); }); await sleep(200); check('switched off', await line() === null, await line());
  await w.evaluate(() => { ldChances.toggle(); analyse.ctrl.redraw(); }); await sleep(200); check('switched on', !!(await line()));
  await w.evaluate(() => { analyse.ctrl.actionMenu.open = true; analyse.ctrl.redraw(); }); await sleep(300); check('menu has the setting', !!(await w.$('#abset-ldchances')));
  await paste('[GameType "20"]\n\n1. 32-28 19-23 *'); await engine(); await sleep(1500); check('nothing for International draughts', await line() === null, await line());
  check('no errors on the page', !errs.length, errs);
  await app.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
