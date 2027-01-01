// Lidraughts Frisian in a real window: the start page and what it opens. Build first: node build.mjs --frisian
//   ELECTRON=path to electron   SCAN=Scan (Frisian 10x10)   SIZES=folder with frisian8, frisian12, frisian14 (optional)   SHOTS=folder for pictures
const { _electron } = require('playwright-core'); const fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '..', 'dist', 'frisian'), SHOTS = process.env.SHOTS;
let bad = 0; const check = (name, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + more)); if (!ok) bad++; };

(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ldf'));
  const engines = [];
  if (process.env.SCAN) engines.push({ id: 'scan', name: 'Scan 3.1', exe: process.env.SCAN, variants: { frisian: 'frisian' }, params: {}, enabled: true });
  if (process.env.SIZES) for (const n of [8, 12, 14]) engines.push({ id: 'frisian' + n + '-nn', name: 'Frisian ' + n + 'x' + n + ' NN', exe: path.join(process.env.SIZES, 'frisian' + n), variants: { ['frisian' + n]: 'frisian' + n }, params: {}, enabled: true });
  fs.writeFileSync(path.join(ud, 'engines.json'), JSON.stringify(engines));
  const errors = [];
  const start = async () => {
    const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] });
    const w = await app.firstWindow();
    w.on('pageerror', e => errors.push(e.message));
    w.on('console', m => { if (/START ERROR|install failed/.test(m.text())) errors.push(m.text()); });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 820));
    return { app, w };
  };
  let { app, w } = await start();
  const wait = ms => w.waitForTimeout(ms), shot = async n => { if (SHOTS) await w.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const count = s => w.locator(s).count(), text = s => w.locator(s).first().innerText();
  const home = async () => { await w.click('#nav-home'); await w.waitForSelector('#home'); await wait(500); };

  await w.waitForSelector('#home'); await wait(1200);
  check('starts on the start page', await count('#home .hsize') === 4);
  check('the title is Lidraughts Frisian', await w.title() === 'Lidraughts Frisian');
  check('10x10 is chosen at first', (await text('#home .hsize.on b')) === '10\u00d710');
  check('a tactic of the day is shown', await count('#home .hsolve .hboard i') > 4);
  await shot('home');

  await w.click('#home header >> text=Play'); await w.waitForSelector('#playbox');
  const variants = await w.locator('#play-variant option').allInnerTexts();
  check('Play offers the Frisian boards only', variants.length === 4 && variants.every(v => v.startsWith('Frisian')), variants.join());
  await w.keyboard.press('Escape');

  await w.click('#home .hsize >> text=12\u00d712');
  check('a size can be chosen', (await text('#home .hsize.on b')) === '12\u00d712');
  await w.click('#home .hbtn >> text=Analysis board'); await w.waitForSelector('#tbar #nav-home:visible'); await wait(1500);
  check('Analysis board opens the chosen size', await count('.analyse cg-board') === 1 && await w.evaluate(() => analyse.ctrl.data.game.variant.key) === 'frisian12');
  const sizes = await w.locator('#varsel option').allInnerTexts();
  check('the board list has Frisian only', sizes.length === 4, sizes.join());
  check('no explorer button where there is no endgame database (12x12)', !(await w.locator('[data-act=explorer]').first().isVisible().catch(() => false)));
  await shot('board12');

  await home(); await w.click('#home .hsize >> text=10\u00d710'); await w.click('#home .hsolve'); await wait(2000);
  check('the tactic opens on the board', await w.evaluate(() => analyse.ctrl.data.game.variant.key) === 'frisian');
  await shot('tactic');
  // a game pasted onto the board is listed on the start page
  await w.click('#tb-paste'); await w.fill('#modaltext', '1. 31-26 20-25 *'); await w.click('#modalok'); await wait(2000);
  await w.click('#tb-paste'); await w.fill('#modaltext', '[Variant "Brazilian"]\n\n1. c3-d4 *'); await w.click('#modalok'); await wait(800);
  check('a game of another kind is refused', /only plays Frisian/.test(await w.locator('.ldtoast').allInnerTexts().then(t => t.join())) && await w.evaluate(() => analyse.ctrl.data.game.variant.key) === 'frisian');
  const inside = () => w.evaluate(() => Array.from(document.querySelectorAll('#tbar > *')).filter(e => e.offsetParent).every(e => e.getBoundingClientRect().right <= innerWidth + 1));
  check('the top bar fits the window', await inside());
  await home();
  check('Continue lists the analysis', await count('#home .hrow >> text=Analysis:') === 1);

  await w.click('#home header >> text=Studies'); await wait(1500);
  check('Studies opens', await count('body.study-mode') === 1);
  await shot('study');
  check('the top bar of a study fits too', await inside());
  await w.click('#nav-board'); await wait(1500);
  check('Analysis in the top bar leaves the study', await count('body.study-mode') === 0 && await count('.analyse cg-board') === 1);
  await w.click('#tb-live'); await wait(1500);
  check('Live Engine opens', await count('#live') === 1);
  await shot('live');
  await home();

  // the board editor
  await w.click('#home .hsize >> text=10\u00d710'); await w.click('#home .hbtn >> text=Board editor'); await w.waitForSelector('#editor'); await wait(800);
  const fenNow = () => w.inputValue('#ed-fen'), pieces = () => count('.ed-board i');
  check('the editor opens with the starting position', await pieces() === 40);
  check('the top bar fits in the editor', await inside());
  await shot('editor');
  check('the editor fits the window without scrolling', await w.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1));
  await w.click('#ed-clear');
  check('the board can be cleared', await pieces() === 0 && await w.locator('#ed-analyse').isDisabled());
  const at = async sq => { const b = await w.locator('.ed-board').boundingBox(), r = Math.floor((sq - 1) / 5), c = 2 * ((sq - 1) % 5) + (r % 2 ? 0 : 1); return { x: b.x + (c + .5) * b.width / 10, y: b.y + (r + .5) * b.height / 10 }; };
  const click = async (sq, button) => { const p = await at(sq); await w.mouse.click(p.x, p.y, { button }); };
  const dragTo = async (p, q) => { await w.mouse.move(p.x, p.y); await w.mouse.down(); await w.mouse.move(q.x, q.y, { steps: 6 }); await w.mouse.up(); };
  const mid = async s => { const b = await w.locator(s).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  await w.click('.ed-tool[data-tool=W]'); await click(46);
  await w.click('.ed-tool[data-tool=b]'); await click(5 + 5); await click(19);
  check('pieces are placed by clicking', await fenNow() === 'W:WK46:B10,19', await fenNow());
  await click(19); check('clicking a piece again takes it away', await fenNow() === 'W:WK46:B10', await fenNow());
  await dragTo(await mid('.ed-tool[data-tool=w]'), await at(32));
  check('a spare piece can be dragged onto the board', await fenNow() === 'W:W32,K46:B10', await fenNow());
  await w.click('.ed-tool[data-tool=move]'); await dragTo(await at(32), await at(28));
  check('pieces can be moved', await fenNow() === 'W:W28,K46:B10', await fenNow());
  await dragTo(await at(28), { x: 5, y: 400 }); check('and dragged off the board', await fenNow() === 'W:WK46:B10', await fenNow());
  await click(10, 'right'); check('the right button removes', await fenNow() === 'W:WK46:B', await fenNow());
  await w.fill('#ed-fen', 'B:W31,32:B1,K7'); await w.locator('#ed-turn').focus();
  check('a FEN can be typed', await pieces() === 4 && await w.inputValue('#ed-turn') === 'b');
  await w.fill('#ed-fen', 'W:W3:B20'); await w.locator('#ed-turn').focus();
  check('a man on the last row is refused', await w.locator('#ed-analyse').isDisabled());
  await w.fill('#ed-fen', 'W:W28:B23'); await w.selectOption('#ed-turn', 'w');
  await w.click('#ed-flip'); await shot('editor-flipped'); await w.click('#ed-flip');
  await w.click('#ed-analyse'); await w.waitForSelector('.analyse cg-board'); await wait(1500);
  const board = () => w.evaluate(() => analyse.ctrl.node.fen);
  check('the position opens on the analysis board', (await board()).startsWith('W:W28:B23'), await board());
  await w.click('#nav-editor'); await w.waitForSelector('#editor'); await wait(500);
  check('the editor takes the position of the analysis board', await fenNow() === 'W:W28:B23', await fenNow());
  await w.click('#ed-play'); await w.waitForSelector('#playbox');
  check('Play starts from this position', await w.inputValue('#play-from') === 'fen' && await w.inputValue('#play-fen') === 'W:W28:B23', await w.inputValue('#play-fen'));
  await shot('editor-play'); await w.keyboard.press('Escape');
  await w.click('#ed-study'); await wait(2000);
  check('the position becomes a chapter of the study', await count('body.study-mode') === 1 && (await board()).startsWith('W:W28:B23'), await board());
  // moves on the board survive a visit to the editor that changes nothing
  await w.click('#nav-board'); await wait(1500); await w.click('#tb-paste'); await w.fill('#modaltext', '1. 31-26 20-25 *'); await w.click('#modalok'); await wait(2000);
  await w.click('#nav-editor'); await w.waitForSelector('#editor'); await w.click('#tb-look'); await w.click('#lookbox .lfoot .primary'); await wait(1500);
  await w.click('#ed-analyse'); await w.waitForSelector('.analyse cg-board'); await wait(1500);
  check('an unchanged position keeps the moves', await w.evaluate(() => analyse.ctrl.tree.root.children.length) === 1);
  await w.click('#nav-editor'); await w.waitForSelector('#editor');
  for (const [v, n] of [['frisian8', 24], ['frisian12', 60], ['frisian14', 84]]) {
    await w.selectOption('#ed-size', v); await w.selectOption('#ed-positions', 'start');
    check('board size ' + v, await pieces() === n, String(await pieces()));
  }
  await shot('editor14');
  // coordinates along the edge, as on lidraughts
  await w.click('#tb-look'); await w.click('#lookbox >> text=Along the edge'); await w.click('#lookbox .lfoot .primary'); await wait(2000);
  await w.selectOption('#ed-size', 'frisian'); await w.selectOption('#ed-positions', 'start');
  check('coordinates along the edge', (await w.locator('.ed-ranks b').allInnerTexts()).join() === '5,15,25,35,45' && (await w.locator('.ed-files b').allInnerTexts()).join() === '46,47,48,49,50');
  await shot('editor-edge');
  await w.selectOption('#ed-size', 'frisian14');
  await w.click('#ed-analyse'); await w.waitForSelector('.analyse cg-board'); await wait(1500);
  check('a 14x14 position opens on the analysis board', await w.evaluate(() => analyse.ctrl.data.game.variant.key) === 'frisian14');
  await home();
  await w.click('#home .hlink >> text=Rules'); check('the rules can be read', await count('.hrules p') > 4); await w.keyboard.press('Escape');
  await w.click('#home header >> text=Engines'); await w.waitForSelector('#enginebox', { state: 'visible' });
  const heads = await w.locator('#enginelist').innerText();
  check('the engine window names no other variants', !/standard|brazilian|dameo|international/i.test(heads), heads.slice(0, 200));
  await w.click('#eng-cancel');
  await w.click('#home header >> text=Appearance'); await w.waitForSelector('#lookbox'); await w.click('#lookbox >> text=Dark'); await wait(1500);
  await shot('home-dark-appearance');
  await w.click('#lookbox .lfoot .primary'); await wait(1500);
  await shot('home-dark');

  if (process.env.SCAN) {
    await w.click('#home .hbtn >> text=Play the computer'); await w.waitForSelector('#playbox');
    await w.click('.pcolors button[data-c=w]'); await w.waitForSelector('main.round cg-board'); await wait(2500);
    check('a game against the engine starts', await count('body.play-mode') === 1);
    await shot('play');
    await app.close(); ({ app, w } = await start()); await w.waitForSelector('#home'); await wait(800);
    check('a new start shows the start page again, with the game to continue', await count('#home .hrow >> text=Game against') === 1);
    await w.click('#home .hrow >> text=Game against'); await w.waitForSelector('main.round cg-board');
    check('Continue resumes the game', await count('body.play-mode') === 1);
  }
  check('no errors in the page', !errors.length, errors.join(' | '));
  await app.close();
  console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
