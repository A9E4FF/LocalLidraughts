// The "Solve" button in a real window, with a real solver. Build first: node build.mjs --frisian
//   ELECTRON=path to electron   SOLVER=a solver.json (see app/solve.js)   SHOTS=folder for pictures
// solver.json is copied into "solver" next to Electron's folder, where the app looks for it, and removed again.
const { _electron } = require('playwright-core'); const fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '..', 'dist', 'frisian'), SHOTS = process.env.SHOTS;
const HOME = path.resolve(path.dirname(process.env.ELECTRON), '..', 'solver');
let bad = 0; const check = (name, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + more)); if (!ok) bad++; };

(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'lds')), errors = [];
  fs.writeFileSync(path.join(ud, 'engines.json'), '[]');
  fs.rmSync(HOME, { recursive: true, force: true });
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] });
  const w = await app.firstWindow();
  w.on('pageerror', e => errors.push(e.message));
  w.on('console', m => { if (/START ERROR|install failed|solve failed/.test(m.text())) errors.push(m.text()); });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 820));
  const wait = ms => w.waitForTimeout(ms), shot = async n => { if (SHOTS) await w.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const text = () => w.locator('.ldsolvebox .body').innerText();
  const load = async fen => { await w.click('#tb-paste'); await w.fill('#modaltext', fen); await w.click('#modalok'); await wait(1500); };
  const solved = async () => { await w.waitForFunction(() => { const b = document.querySelector('.ldsolvebox .body'); return b && (b.querySelector('.ldverdict') || /not set up|could not/.test(b.innerText)) && !b.querySelector('.ldwork'); }, null, { timeout: 900000 }); return (await text()).replace(/\n+/g, ' | '); };
  const arrows = () => w.evaluate(() => analyse.ctrl.draughtsground.state.drawable.autoShapes.filter(s => s.brush === 'yellow').map(s => s.orig + '-' + s.dest).join());

  await w.waitForSelector('#home'); await wait(1000);
  await w.click('#home .hbtn >> text=Analysis board'); await w.waitForSelector('#tbar #nav-home:visible'); await wait(1500);
  check('the button is on the analysis board', await w.locator('[data-act=solve]').first().isVisible());
  await w.click('[data-act=solve]');
  check('the start position has too many pieces', /at most 4 pieces/.test(await text()), await text());

  // pasting a position starts the page again, so the button is pressed anew; it opens the box and starts
  const go = async () => { await w.click('[data-act=solve]'); };
  await load('W:W38,40,42,43:B2,8,12,14'); await go(); await wait(800);
  check('without a solver it says so', /not set up/.test(await text()), await text());
  fs.mkdirSync(HOME); fs.copyFileSync(process.env.SOLVER, path.join(HOME, 'solver.json'));

  await w.click('.ldsolvego'); await wait(1500);
  check('it says what is being asked', /Can White win\? \d+ s/.test(await text()), await text());
  await shot('solving');
  let t = await solved(); console.log('     ' + t, await arrows());
  check('a draw', /^Draw \| \S+ holds the draw/.test(t), t);
  check('the drawing move has an arrow', !!await arrows());
  await shot('draw');

  const first = (await arrows()).replace('-', ''); await w.evaluate(u => analyse.ctrl.playUci(u), first); await wait(1500);
  check('another position waits for the button', /Solve this position/.test(await text()) && !await arrows(), await text());
  await w.keyboard.press('ArrowLeft'); await wait(500);
  check('an answer is kept', /^Draw/.test(await text()) && !!await arrows(), await text());

  await load('W:W37,42,43,49:B9,10,13,14'); await go(); t = await solved(); console.log('     ' + t, await arrows());
  check('White wins, with the move', /^White wins \| \S+ wins\./.test(t), t);
  check('the winning move has an arrow', !!await arrows());
  await shot('white');

  check('the shortest line is shown', /Shortest win: \d+ half-moves/.test(t), t);
  const n = +t.match(/Shortest win: (\d+)/)[1];
  check('with as many moves', await w.locator('.ldpv a').count() === n);
  await w.locator('.ldpv a').nth(2).click(); await wait(2500);
  check('the box keeps the line while the board follows it', await w.locator('.ldpv a.active').count() === 1 && await w.locator('.ldpv a').nth(2).getAttribute('class') === 'active', await text());
  check('with an arrow for the next move', !!await arrows());
  await shot('line');
  await w.selectOption('.ldtime select', '900');
  check('the time limit is kept', await w.evaluate(() => localStorage.getItem('ld.solveTime')) === '900');
  await w.selectOption('.ldtime select', '300');

  await load('W:W44,45,49,50:B7,9,10,13'); await go(); t = await solved(); console.log('     ' + t);
  check('Black wins against the side to move', /^Black wins \| Every move of White loses/.test(t), t);
  check('with a line, and its first move marked', /(Shortest win:|not proven shortest)/.test(t) && !!await arrows(), t);

  fs.writeFileSync(path.join(HOME, 'solver.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(process.env.SOLVER)), shortest: 'none.exe' }));
  await load('W:W37,42,43,49:B9,10,13,14'); await go(); t = await solved(); console.log('     ' + t);
  check('without the shortest search, a line that says so', /winning line of \d+ half-moves \(not proven shortest\)/.test(t), t);

  await load('W:W47,48,49,50:B1,2,3,4'); await go(); await wait(2000); await w.click('.ldsolvego >> text=Stop'); await wait(500);
  check('Stop gives the button back', /Solve this position/.test(await text()), await text());

  check('no errors', !errors.length, errors.join('; '));
  await app.close(); fs.rmSync(HOME, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true });
  console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); fs.rmSync(HOME, { recursive: true, force: true }); process.exit(1); });
