// A study with far more chapters than lidraughts allows. Needs ELECTRON and GAMES (a PDN file with more than 100 games).
const { _electron } = require('playwright-core'); const fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const pdn = fs.readFileSync(process.env.GAMES, 'utf8').replace(/\r/g, ''), N = pdn.split(/\n(?=\[Event )/).length;
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-many-'));
fs.writeFileSync(ud + '/engines.json', '[]');
async function start() {
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message)); w.on('console', m => { if (/START ERROR|failed/i.test(m.text()) && !/ERR_FILE_NOT_FOUND/.test(m.text())) errs.push(m.text()); });
  const ready = () => w.waitForFunction(() => window.analyse && analyse.ctrl && document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 60000 }); await ready();
  const again = async f => { const nav = w.waitForNavigation({ timeout: 30000 }), t = Date.now(); await f(); await nav; await ready(); await sleep(150); return Date.now() - t; };
  const chapters = () => w.evaluate(() => analyse.ctrl.study ? analyse.ctrl.study.chapters.list().length : 0);
  const stored = async () => JSON.parse(await w.evaluate(() => localStorage.getItem('ld.study')));
  return { app, w, errs, again, chapters, stored };
}
(async () => {
  let a = await start(), { w } = a;
  await a.again(() => w.click('#tb-mode'));
  // many games through the form for a new chapter
  const form = async () => { await w.evaluate(() => { const s = analyse.ctrl.study; if (!s.chapters.newForm.vm.open) s.chapters.toggleNewForm(); analyse.ctrl.redraw(); }); await sleep(300); };
  await form(); await w.evaluate(() => { analyse.ctrl.study.chapters.newForm.vm.tab('pdn'); analyse.ctrl.redraw(); }); await sleep(200);
  let t = Date.now(); await w.evaluate(p => { document.querySelector('#chapter-pdn').value = p; }, pdn); await w.click('.study__modal button[type=submit], .modal-content button[type=submit], #modal-wrap button[type=submit]');
  await w.waitForFunction(n => analyse.ctrl.study.chapters.list().length === n, N + 1, { timeout: 60000 }).catch(() => {}); check('all ' + N + ' games became chapters', await a.chapters() === N + 1, await a.chapters()); console.log('     import', Date.now() - t, 'ms');
  await sleep(2500); check('all of them are kept', (await a.stored()).chapters.length === N + 1); console.log('     size', await w.evaluate(() => (localStorage.getItem('ld.study').length / 1e6).toFixed(1)), 'million characters');
  // one more with the form itself
  await form(); check('the form opens beyond 64 chapters', await w.evaluate(() => !!document.querySelector('#chapter-pdn, #chapter-name')));
  await w.evaluate(() => { analyse.ctrl.study.chapters.newForm.vm.tab('init'); analyse.ctrl.redraw(); }); await sleep(200); await w.click('.study__modal button[type=submit], .modal-content button[type=submit], #modal-wrap button[type=submit]'); await sleep(1500);
  check('one more blank chapter', await a.chapters() === N + 2, await a.chapters());
  t = Date.now(); await w.evaluate(() => analyse.ctrl.playUci('3127')); console.log('     a move', Date.now() - t, 'ms'); await sleep(1000);
  console.log('     restart of the page', await a.again(() => w.reload()), 'ms');
  await a.app.close(); a = await start(); w = a.w; await sleep(500);
  const last = (await a.stored()).chapters[N + 1]; check('after closing: everything is there, with the last move', await a.chapters() === N + 2 && last.game.tree.children[0].san === '31-27', last);
  // to a file and back
  const file = path.join(ud, 'big.lstudy'); await a.app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  await w.click('#tb-savestudy'); await sleep(1500); check('saved file has all chapters', JSON.parse(fs.readFileSync(file, 'utf8')).chapters.length === N + 2);
  await a.again(() => w.click('#tb-newstudy')); check('new study', await a.chapters() === 1, await a.chapters());
  await a.again(() => w.click('#tb-openstudy')); check('opened again with all chapters', await a.chapters() === N + 2, await a.chapters()); await w.screenshot({ path: path.join(ud, 'many.png') });
  // a large study from lidraughts, into the open study and as a new one
  const part = pdn.split(/\n(?=\[Event )/).slice(0, 90).join('\n\n'); await a.app.evaluate(({ ipcMain }, p) => { ipcMain.removeHandler('ld:fetch'); ipcMain.handle('ld:fetch', async () => ({ status: 200, text: p })); }, part);
  const fetchIt = async () => { await w.click('#tb-lidraughts'); await w.fill('#ld-url', 'https://lidraughts.org/study/abcdefgh'); await w.click('#ld-go'); };
  await a.again(() => w.click('#tb-newstudy')); await fetchIt(); await sleep(2500); check('90 chapters from lidraughts into the open study', await a.chapters() === 91, await a.chapters());
  await a.again(() => w.click('#tb-mode')); await w.click('#tb-lidraughts'); await w.fill('#ld-url', 'https://lidraughts.org/study/abcdefgh'); await w.click('#ld-go'); await sleep(800); await a.again(() => w.click('.ldask [data-v=discard]'));
  check('90 chapters from lidraughts as a new study', await a.chapters() === 90, await a.chapters());
  check('no page errors', !a.errs.length, a.errs); await a.app.close();
  console.log(failed ? failed + ' FAILED' : 'all passed', ud); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
