// The Engines window in the real app: a field for every variant, and what is typed there is kept and used. No engine is needed.
//   ELECTRON=path to electron   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const KEYS = ['standard', 'brazilian', 'frisian', 'frisian8', 'frisian12', 'frisian14', 'russian', 'dameo', 'altai', 'turkish', 'artamonov'];
const engine = (id, variants) => ({ id, name: id, exe: 'C:\\engines\\' + id + '.exe', variants, params: { threads: '2' }, enabled: true });
const ENGINES = [engine('scan', { standard: 'normal', frisian: 'frisian' }), engine('dameo-nn', { dameo: 'dameo' }), engine('altai-nn', { altai: 'altai' }), ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map(n => engine(n, { frisian: 'frisian' }))];
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-ew-')), file = ud + '/engines.json'; fs.writeFileSync(file, JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const open = async () => { await w.evaluate(() => window.ldEngineManage()); await w.waitForSelector('#enginelist .erow'); };
  const save = async () => { const nav = w.waitForNavigation({ timeout: 8000 }); await w.click('#eng-save'); await nav; await ready(); };
  const row = i => w.evaluate(i => [...document.querySelectorAll('#enginelist .erow')[i].querySelectorAll('.evar')].map(e => [e.parentElement.textContent.trim(), e.value]), i);
  const field = (i, key) => w.locator('#enginelist .erow').nth(i).locator('.evar').nth(KEYS.indexOf(key));
  await ready(); await open();
  let r = await row(1); check('a field for every variant', r.map(x => x[0]).join() === KEYS.join(), r); check('Dameo NN is shown with its variant', r[KEYS.indexOf('dameo')][1] === 'dameo', r); r = await row(2); check('and Altai NN', r[KEYS.indexOf('altai')][1] === 'altai', r);
  if (process.env.SHOTS) await w.screenshot({ path: path.join(process.env.SHOTS, 'engines-window.png') });
  check('Save and Add can be reached', await w.evaluate(() => ['eng-add', 'eng-save'].every(id => { const b = document.getElementById(id).getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })), await w.evaluate(() => [innerHeight, document.getElementById('eng-save').getBoundingClientRect().bottom]));
  await w.click('#eng-add'); const n = ENGINES.length; await w.locator('#enginelist .erow').nth(n).locator('.ename').fill('Mine'); await w.locator('#enginelist .erow').nth(n).locator('.eexe').fill('C:\\mine.exe');
  await field(n, 'dameo').fill('dameo'); await field(n, 'altai').fill('shatra'); await field(1, 'dameo').fill(''); await save();
  const kept = JSON.parse(fs.readFileSync(file, 'utf8')); check('a new engine is stored for both', JSON.stringify(kept[n].variants) === '{"dameo":"dameo","altai":"shatra"}', kept[n]);
  check('an emptied field takes the engine off the variant', !('dameo' in kept[1].variants), kept[1]); check('the others are unchanged', JSON.stringify(kept[2]) === JSON.stringify(ENGINES[2]) && JSON.stringify(kept[0]) === JSON.stringify(ENGINES[0]), kept);
  await open(); r = await row(n); check('and shown again', r[KEYS.indexOf('dameo')][1] === 'dameo' && r[KEYS.indexOf('altai')][1] === 'shatra', r); await w.click('#eng-cancel');
  await w.click('#tb-play'); await w.waitForSelector('#playbox'); for (const v of ['dameo', 'altai']) { await w.selectOption('#play-variant', v); const names = await w.evaluate(() => [...document.querySelectorAll('#play-engine option')].map(o => o.textContent)); check('Play offers it for ' + v, names.includes('Mine') && names.includes('dameo-nn') === false, names); }
  check('no errors', !errs.length, errs); await app.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
