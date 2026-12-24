// Tests the Appearance panel in the real app: every board, piece set, theme and coordinate choice.
// Variables: ELECTRON=path to electron   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'); const fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-look-')); fs.writeFileSync(ud + '/engines.json', '[]');
  let app, w; const errs = [];
  const ready = async () => { await w.waitForFunction(() => window.analyse && document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick); await sleep(250); };
  const start = async () => {
    app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }); w = await app.firstWindow();
    w.on('pageerror', e => errs.push(e.message)); await ready(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 860)); await sleep(200);
  };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  const pick = v => w.click(`#lookbox [data-v="${v}"]`), look = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.look') || 'null'));
  // what the board really shows: the image of the board and of the four kinds of piece, and whether they load
  const seen = () => w.evaluate(async () => {
    const url = e => getComputedStyle(e).backgroundImage, u = [url(document.querySelector('cg-board'))];
    for (const c of ['man white', 'king white', 'man black', 'king black']) u.push(url(document.querySelector('.main-board piece.' + c.replace(' ', '.'))));
    const ok = await Promise.all(u.map(x => new Promise(r => { const m = x.match(/^url\("(.*)"\)$/); if (!m) return r(false); const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = m[1]; })));
    return { u, ok: ok.every(Boolean), bg: getComputedStyle(document.body).backgroundColor, box: getComputedStyle(document.querySelector('.analyse__tools')).backgroundColor };
  });
  const POS = { 'International': '[GameType "20"]\n[FEN "W:W28,K49:B3,K6"]\n\n*', 'Brazilian': '[GameType "26"]\n[FEN "W:W22,K29:B3,K8"]\n\n*' };
  await start(); const std = {};
  for (const v in POS) { await paste(POS[v]); std[v] = await seen(); check(v + ': the usual look without any choice', /maple_(100|64)\.jpg/.test(std[v].u[0]) && std[v].ok && (await look()) === null, std[v]); }
  for (const v in POS) {
    await paste(POS[v]); await w.click('#tb-look');
    for (const key of ['board', 'pieces']) {
      const names = await w.evaluate(k => [...document.querySelectorAll('#lookbox .lgrid.' + k + ' [data-v]')].map(x => x.dataset.v), key), got = new Set(), bad = [];
      for (const n of names) { await w.click(`#lookbox .lgrid.${key} [data-v="${n}"]`); const s = await seen(); if (!s.ok || (await look())[key] !== n) bad.push(n); got.add((key === 'board' ? s.u.slice(0, 1) : s.u.slice(1)).join()); }
      check(`${v}: ${names.length} choices for ${key}, all different, all shown`, !bad.length && got.size === names.length && names.length > 20, { bad, different: got.size, names: names.length });
    }
    await w.click('#lookbox .lfoot button:first-child'); const s = await seen(); check(v + ': "Standard look" brings the usual board and pieces back', s.u.join() === std[v].u.join(), s);
    await w.click('#lookbox .lclose');
  }
  // themes
  await w.click('#tb-look'); await pick('dark'); await w.waitForFunction(() => document.querySelectorAll('link[data-themed]').length === 4 && [...document.querySelectorAll('link[href^="css/site"]')].length === 1); let s = await seen();
  const lum = c => { const m = c.match(/[\d.]+/g).map(Number); return (m[0] + m[1] + m[2]) / 3; }; check('dark theme: page and panels are dark', lum(s.box) < 60, s);
  await app.close(); await start(); s = await seen(); check('dark theme is kept after closing the app', lum(s.box) < 60 && await w.evaluate(() => document.body.className.includes('dark') && !document.querySelector('link[href="css/site.css"]')), s);
  await w.click('#tb-look'); await pick('system'); await w.emulateMedia({ colorScheme: 'dark' }); await sleep(400); const d = lum((await seen()).box); await w.emulateMedia({ colorScheme: 'light' }); await sleep(400); const l = lum((await seen()).box); check('"Same as Windows" follows', d < 60 && l > 200, { d, l });
  await pick('light');
  // own colours
  const color = (label, v) => w.evaluate(([t, v]) => { const i = [...document.querySelectorAll('#lookbox .lcolors label')].find(x => x.textContent.trim() === t).querySelector('input'); i.value = v; i.dispatchEvent(new Event('input')); }, [label, v]);
  await color('dark squares', '#123456'); await color('Black', '#abcdef'); s = await seen(); check('own colours are used', s.u[0].includes('123456') && s.u[3].includes('abcdef') && s.ok, s.u);
  // coordinates
  const G = '[GameType "26"]\n\n1. 22-18 11-15 (1... 10-14) 2. 18x11 8x15 *';
  await w.click('#lookbox .lclose'); await paste(G); const text = () => w.evaluate(() => ({ moves: [...document.querySelectorAll('.tview2 move')].map(x => x.textContent).join(' '), field: document.querySelectorAll('fieldnumber').length, first: (document.querySelector('fieldnumber') || {}).textContent, edge: [...document.querySelectorAll('.main-board coords coord')].map(x => x.textContent).join(''), fen: document.querySelector('.analyse__underboard__fen').value, n: analyse.ctrl.mainline.length - 1 }));
  let t = await text(); check('numbers: moves and squares', /22-18/.test(t.moves) && t.field === 32 && t.first === '1', t);
  await w.click('#tb-look'); await pick('alg'); await again(() => w.click('#lookbox .lclose')); t = await text(); check('a1-h8: moves (variation too), squares, FEN; game kept', /c3-d4/.test(t.moves) && /d6-c5/.test(t.moves) && !/\d\d?-\d/.test(t.moves.replace(/[a-h]\d/g, '')) && t.field === 32 && t.first === 'b8' && /a1/.test(t.fen) && t.n === 4, t); await shot('alg');
  const fen = t.fen; await paste(fen); t = await text(); check('a FEN with a1-h8 squares can be pasted', t.fen === fen, [fen, t.fen]);
  await again(() => w.evaluate(() => { const i = document.querySelector('.analyse__underboard__fen'); i.value = 'W:Wc3,Ka1:Bf8'; i.dispatchEvent(new Event('change')); })); t = await text(); check('typing in the FEN field opens the position', /^W:Wc3,Ka1:Bf8/.test(t.fen), t);
  await paste(G); await w.click('#tb-look'); await pick('2'); await again(() => w.click('#lookbox .lclose')); t = await text(); check('along the edge', t.field === 0 && t.edge === '87654321abcdefgh', t); await shot('edge8');
  await w.click('#tb-look'); await pick('num'); await again(() => w.keyboard.press('Escape')); t = await text(); check('along the edge with numbers, closed with Esc', t.field === 0 && /^4/.test(t.edge), t); await shot('edge8n');
  await paste('[GameType "20"]\n\n1. 32-28 *'); t = await text(); check('edge on 10x10', /^515253545/.test(t.edge), t); await shot('edge10');
  await w.click('#tb-look'); await pick('alg'); await pick('0'); await again(() => w.click('#lookbox .lclose')); t = await text(); check('none; International keeps its numbers', t.field === 0 && !t.edge && /32-28/.test(t.moves), t);
  await again(() => w.click('#tb-mode')); check('study opens with the chosen look', (await seen().catch(() => null)) !== undefined && await w.evaluate(() => /123456/.test(getComputedStyle(document.querySelector('cg-board')).backgroundImage)));
  check('toolbar fits on one line in the usual window', await w.evaluate(() => document.querySelector('#tbar').offsetHeight < 50 && document.querySelector('#tb-look').getBoundingClientRect().right <= innerWidth));
  check('no page errors', !errs.length, errs);
  await app.close(); console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('TEST STOPPED', e); process.exit(1); });
