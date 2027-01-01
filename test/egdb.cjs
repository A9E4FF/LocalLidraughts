// The endgame panel in a real window. Build first (npm run build, or node build.mjs --frisian with APP=dist/frisian).
//   ELECTRON=path to electron   ENDGAMES=folder with frisian8/, frisian10/ and frisian/   SHOTS=folder for pictures
const { _electron } = require('playwright-core'); const fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '..', 'dist', 'app'), SHOTS = process.env.SHOTS;
let bad = 0; const check = (name, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + more)); if (!ok) bad++; };

(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'lde'));
  fs.writeFileSync(path.join(ud, 'engines.json'), '[]');
  // the program looks for "endgames" beside its own file
  const link = path.join(path.dirname(process.env.ELECTRON), 'endgames');
  fs.rmSync(link, { force: true }); fs.symlinkSync(process.env.ENDGAMES, link);
  const errors = [];
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] });
  const w = await app.firstWindow();
  w.on('pageerror', e => errors.push(e.message));
  w.on('console', m => { if (/START ERROR|install failed|endgame database/.test(m.text())) errors.push(m.text()); });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 820));
  const wait = ms => w.waitForTimeout(ms), shot = async n => { if (SHOTS) await w.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const box = () => w.locator('.explorer-box').innerText();
  // a pasted FEN is read for the board in use: New sets the board first
  const paste = async (variant, fen) => { await w.selectOption('#varsel', variant); await w.click('#tb-new'); await wait(1500); await w.click('#tb-paste'); await w.fill('#modaltext', fen); await w.click('#modalok'); await wait(2000); };
  const open = async () => { if (!(await w.locator('.explorer-box').count())) await w.click('[data-act=explorer]'); await wait(1200); };

  await wait(1500);
  if (await w.locator('#home').count()) { await w.click('#home header >> text=Endgames'); await wait(3000); check('the start page opens the database', await w.locator('.explorer-box .tablebase').count() > 0); await shot('from-start'); }

  await paste('frisian8', 'W:WK29,K31:BK1'); await open();
  let t = await box();
  check('8x8: the result of the position', /White wins in \d+ half moves|Draw/.test(t), t);
  check('8x8: moves with their distance', /DTW \d+/.test(t), t);
  await shot('kings8');

  await paste('frisian8', 'W:WK8,21:BK20,6'); await open(); t = await box();
  check('8x8: winning, drawn or losing groups', /WINNING|DRAWN|LOSING|Winning|Drawn|Losing/.test(t), t);
  await shot('mixed8');
  const fen = await w.evaluate(() => analyse.ctrl.node.fen);
  await w.locator('.explorer-box .tablebase tr').first().click(); await wait(1500);
  check('a click on a move plays it', await w.evaluate(() => analyse.ctrl.node.fen) !== fen);

  await paste('frisian8', 'W:W29,30,31,32,25,26:B1,2,3,4'); await open(); t = await box();
  check('more than five pieces: said so', /up to 5 pieces/.test(t), t);

  await paste('frisian', 'W:WK46,48:BK5,10'); await open(); t = await box();
  check('10x10: results from Scan', /White wins|Black wins|Draw/.test(t) && await w.locator('.explorer-box .tablebase tr').count() > 0, t);
  await shot('scan10');
  await paste('frisian', 'W:WK46,K48:BK5'); await open(); t = await box();
  check('10x10 small ending: with distances', /DTW \d+/.test(t), t);
  await shot('kings10');

  check('no errors on the page', !errors.length, errors.join(' | '));
  await app.close(); fs.rmSync(link, { force: true });
  process.exit(bad ? 1 : 0);
})();
