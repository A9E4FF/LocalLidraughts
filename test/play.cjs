// Tests playing against an engine in the real app. Needs playwright-core and electron, and these variables:
//   ELECTRON=path to electron   SCAN=path to the Scan program   SOBERANA=path to soberana (optional)   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), { execSync } = require('child_process');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = [{ id: 'scan', name: 'Scan 3.1', exe: process.env.SCAN, variants: { standard: 'normal', frisian: 'frisian' }, params: {}, enabled: true }, { id: 'broken', name: 'Broken', exe: '/nowhere/engine', variants: { standard: 'normal' }, params: {}, enabled: true }];
if (process.env.SOBERANA) ENGINES.push({ id: 'soberana', name: 'Soberana', exe: process.env.SOBERANA, protocol: 'uci', variants: { brazilian: 'brazilian' }, params: { threads: '1' }, enabled: true });
const ONLY = process.env.ONLY; // one group of tests: rules, clock, full
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-play-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  let app, w; const errs = [];
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(150); };
  const start = async () => {
    app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }); w = await app.firstWindow();
    w.on('pageerror', e => errs.push(e.message)); w.on('console', m => { if (/START ERROR|failed/i.test(m.text()) && !/ERR_FILE_NOT_FOUND/.test(m.text())) errs.push(m.text()); }); await ready();
  };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const kept = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.play') || 'null'));
  const slide = (id, v) => w.evaluate(([id, v]) => { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('input')); }, [id, v]);
  // o: variant, fen, engine, depth, think, timed, min, inc (positions of the sliders), color
  const fresh = async o => {
    await w.click('#tb-play'); await w.waitForSelector('#playbox');
    await w.selectOption('#play-variant', o.variant || 'standard'); await w.selectOption('#play-from', o.fen ? 'fen' : ''); if (o.fen) await w.fill('#play-fen', o.fen);
    if (o.engine) await w.selectOption('#play-engine', o.engine);
    await slide('#play-depth', o.depth || 4); await w.selectOption('#play-think', o.think || 'none'); await w.selectOption('#play-timed', o.min !== undefined ? '1' : '');
    if (o.min !== undefined) { await slide('#play-min', o.min); await slide('#play-inc', o.inc || 0); }
  };
  const go = async o => { await fresh(o); const nav = w.waitForNavigation({ timeout: 8000 }); await w.click(`#playbox [data-c=${o.color || 'w'}]`); await sleep(200); if (await w.$(".ldask")) { const a = await w.evaluate(() => document.querySelector(".ldask").innerText).catch(() => ""); if (/running game/.test(a)) await w.click(".ldask [data-v=new]"); else if (!o.nowait) console.log("     asked:", a); }; await nav; if (!o.nowait) await ready(); const g = (await kept()).setup; if (g.variant !== (o.variant || 'standard') || g.depth !== +(o.depth || 4)) check('the new game has the chosen settings', false, g); };
  const click = async sq => { // a click on a square, whichever side is below
    const p = await w.evaluate(sq => { const b = document.querySelector('cg-board').getBoundingClientRect(), n = document.querySelector('.round__app').classList.contains('is64') ? 8 : 10, r = Math.floor((sq - 1) / (n / 2)), c = 2 * ((sq - 1) % (n / 2)) + (r % 2 ? 0 : 1), f = document.querySelector('.cg-wrap').classList.contains('orientation-black'), s = b.width / n; return [b.left + ((f ? n - 1 - c : c) + .5) * s, b.top + ((f ? n - 1 - r : r) + .5) * s]; }, sq);
    await w.mouse.click(p[0], p[1]);
  };
  const play = async (...sq) => { for (const s of sq) { await click(s); await sleep(60); } };
  const plies = (n, ms = 8000) => w.waitForFunction(n => JSON.parse(localStorage.getItem('ld.play')).moves.length >= n, n, { timeout: ms }).then(() => sleep(120));
  const screen = () => w.evaluate(() => ({ moves: [...document.querySelectorAll('.rmoves m2')].map(x => x.textContent), result: (document.querySelector('.result-wrap') || {}).textContent, clocks: [...document.querySelectorAll('.rclock .time')].map(x => x.textContent), names: [...document.querySelectorAll('.ruser')].map(x => x.textContent), buttons: [...document.querySelectorAll('.rcontrols button, .rcontrols a')].map(x => x.title || x.textContent), pieces: document.querySelectorAll('cg-board piece').length, ghosts: document.querySelectorAll('cg-board piece[class*=ghost]').length, black: document.querySelector('.cg-wrap').classList.contains('orientation-black') }));
  const btn = async t => { await w.click(`.rcontrols [title="${t}"]`); await sleep(200); };
  let k, s;
  await start();
  if (!ONLY || ONLY === 'rules') {
    // the window
    await fresh({ min: 8, inc: 3 }); await shot('setup'); check('window: engines of the variant', (await w.evaluate(() => [...document.querySelectorAll('#play-engine option')].map(x => x.value).join())) === 'scan,broken');
    await slide('#play-min', 0); await slide('#play-inc', 0); check('0 + 0 cannot be started', await w.evaluate(() => document.querySelector('.pcolors button').disabled));
    await w.selectOption('#play-from', 'fen'); await slide('#play-min', 3); await w.fill('#play-fen', 'W:W31:B'); check('a position without Black cannot be started', await w.evaluate(() => document.querySelector('.pcolors button').disabled && /piece/.test(document.querySelector('#play-error').textContent)));
    await w.keyboard.press('Escape'); check('Esc closes the window', !(await w.$('#playbox')));
    // a game as White
    await go({ depth: 5 }); s = await screen(); check('game screen: names, buttons', /Scan 3\.1, depth 5/.test(s.names.join()) && /You/.test(s.names.join()) && s.buttons.includes('Abort game') && s.pieces === 40, s);
    await play(32, 28); await plies(2); s = await screen(); check('the engine answers', s.moves.length === 2 && s.moves[0] === '32-28', s); await shot('game');
    await btn('Take back your last move'); k = await kept(); check('takeback', k.moves.length === 0 && (await screen()).moves.filter(x => x !== '…').length === 0, k.moves);
    await play(32, 28); await plies(2); const moves = (await kept()).moves.join(); await again(() => w.reload()); check('the game is still there after a restart of the page', (await kept()).moves.join() === moves && (await screen()).moves.length === 2);
    await again(() => w.click('#tb-mode')); check('the analysis board is as before', await w.evaluate(() => !!window.analyse && analyse.ctrl.mainline.length === 1)); await again(() => w.click('#tb-play')); check('Play goes back to the running game', (await kept()).moves.join() === moves && (await screen()).moves.length === 2);
    await btn('Resign'); await btn('Resign'); s = await screen(); k = await kept(); check('resign', k.status === 'resign' && k.winner === 'b' && /White resigned.*Black is victorious/.test(s.result), [k, s]); await shot('end');
    await again(() => w.click('.rcontrols .rematch')); await plies(1); s = await screen(); k = await kept(); check('rematch: colours change, the engine begins', k.setup.color === 'b' && k.moves.length === 1 && s.black, [k, s.black]);
    await btn('Abort game'); check('abort', (await kept()).status === 'aborted' && /aborted/.test((await screen()).result), await kept());
    // captures of several pieces, user and engine
    await go({ fen: 'W:W32,48:B28,18,1' }); await play(32, 23); await sleep(200); s = await screen(); check('first half of a capture: the piece taken stays as a shadow', s.ghosts === 1 && (await kept()).moves.length === 0, s); await play(12); await plies(2); s = await screen(); check('capture of two pieces', (await kept()).moves[0] === '322312' && s.ghosts === 0 && /32x12/.test(s.moves[0]), [await kept(), s]);
    await go({ fen: 'B:W28,38,50:B22,1', color: 'w' }); await plies(1); await sleep(500); await shot('capture'); s = await screen(); k = await kept(); check('the engine\'s capture', /^22/.test(k.moves[0]) && s.ghosts === 0 && s.moves.length >= 1, [k.moves, s]);
    // premove
    await go({ think: 'normal', fen: 'W:W32,37,38,42,43,48:B9,13,14,18,19,20' }); await play(38, 33); await sleep(250); await play(43, 38); const early = (await kept()).moves.length; await plies(3, 25000); k = await kept(); check('a move entered while the engine thinks is played at once', early === 1 && k.moves[2] === '4338', [early, k.moves]);
    // end of the game, analysis
    await go({ fen: 'W:W28:B23' }); await play(28, 19); await sleep(300); s = await screen(); check('the last piece taken: White wins', (await kept()).status === 'mate' && /1-0.*White is victorious/.test(s.result), s);
    await again(() => w.click('.rcontrols .follow-up a.fbt')); check('Analysis: the game is on the analysis board', await w.evaluate(() => analyse.ctrl.mainline.length === 2 && analyse.ctrl.node.ply === 1)); check('names for the report', (await w.evaluate(() => ldPlayers().join())) === 'You,Scan 3.1 (depth 4)', await w.evaluate(() => ldPlayers()));
    // the same into a study: an empty one first, then behind the chapters that are there
    const study = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.study') || 'null')), toStudy = () => w.click('.rcontrols .to-study'), label = () => w.evaluate(() => document.querySelector('.rcontrols .to-study').textContent);
    await go({ fen: 'W:W28:B23' }); check('no study button during the game', !(await w.$('.to-study'))); await play(28, 19); await sleep(300); await shot('to-study');
    await again(toStudy); await w.waitForSelector('.study__chapters'); s = await study(); check('Add to study: a new study with the game', s.name === 'Games against the computer' && s.chapters.length === 1 && s.chapters[0].name === 'You – Scan 3.1 (depth 4), 1-0' && s.chapters[0].game.tree.children.length === 1 && s.chapters[0].game.headers.Result === '1-0', s);
    check('and it is open at once', await w.evaluate(() => localStorage.getItem('ld.mode') === 'study' && analyse.ctrl.study.data.chapter.name === 'You – Scan 3.1 (depth 4), 1-0' && /Added to/.test((document.querySelector('.ldtoast') || {}).textContent)));
    await go({ fen: 'B:W28:B23', color: 'b' }); await play(23, 32); await sleep(300); check('a new game can be added again', (await label()) === 'Add to study'); await again(toStudy); await w.waitForSelector('.study__chapters'); await sleep(300); s = await study(); check('the second game is the second chapter, seen from Black', s.chapters.length === 2 && s.chapters[1].orientation === 'black' && s.chapters[0].game.tree.children.length === 1, s);
    check('the study opens at the new game', await w.evaluate(() => analyse.ctrl.study.data.chapter.name.startsWith('Scan 3.1 (depth 4) – You, 0-1') && analyse.ctrl.mainline.length === 2 && analyse.ctrl.study.chapters.list().length === 2)); await shot('in-study');
    await w.evaluate(() => window.addEventListener('beforeunload', () => localStorage.setItem('ld.mode', 'play'))); await again(() => w.reload()); check('back at the game: it is not added twice', (await label()) === 'Open in study'); await again(toStudy); await w.waitForSelector('.study__chapters'); check('Open in study', (await study()).chapters.length === 2 && await w.evaluate(() => analyse.ctrl.study.data.chapter.name.startsWith('Scan 3.1')));
    // Frisian from a random book position
    await fresh({}); check('no book for International', await w.evaluate(() => document.querySelector('#play-from').options[2].disabled && document.querySelector('#play-balance').hidden)); await w.keyboard.press('Escape');
    const all = fs.readFileSync(APP + '/ui2/js/book_frisian.js', 'utf8').split('`')[1].split('\n').map(l => l.split(' ')), men = f => f.replace(/(\d+)-(\d+)/g, (_m, a, b) => Array.from({ length: b - a + 1 }, (_x, i) => +a + i).join()), score = Object.fromEntries(all.map(([f, s]) => [men(f), +s])), seen = [];
    const book = async (balance, color) => {
      await fresh({ variant: 'frisian', depth: 2 }); await w.selectOption('#play-from', 'book'); await w.selectOption('#play-balance', balance); await w.waitForFunction(() => /position/.test(document.querySelector('#play-book-hint').textContent)); await sleep(150); if (balance === 'me') await shot('book');
      const nav = w.waitForNavigation({ timeout: 8000 }); await w.click(`#playbox [data-c=${color}]`); await sleep(200); if (await w.$('.ldask')) await w.click('.ldask [data-v=new]'); await nav; await ready(); return bookGame(color);
    };
    const bookGame = async color => { const g = (await kept()).setup, s = score[g.fen.replace(/:K0.*|:H.*/, '')]; seen.push(g.fen); return s === undefined ? 'not in the book: ' + g.fen : g.color !== color ? 'colour' : (color === 'w' ? s : -s); };
    for (const c of ['w', 'b']) { const me = await book('me', c), eng = await book('engine', c), eq = await book('equal', c); check('book positions suit the choice, user has ' + c, me >= 40 && eng <= -40 && Math.abs(eq) <= 20, [me, eng, eq]); }
    s = await book('me', 'w'); await btn('Abort game'); await again(() => w.click('.rcontrols .rematch')); s = await bookGame('b'); check('rematch: another position, favourable again with Black', s >= 40, s);
    const count = async b => { await fresh({ variant: 'frisian' }); await w.selectOption('#play-from', 'book'); await w.selectOption('#play-balance', b); await w.waitForFunction(() => /positions/.test(document.querySelector('#play-book-hint').textContent)); await sleep(200); const t = await w.evaluate(() => document.querySelector('#play-book-hint').textContent); await w.keyboard.press('Escape'); return t.replace(/,(?=\d)/g, '').match(/\d+/g).join(); }, n = f => all.filter(([, s]) => Math.abs(s) <= 70 && f(+s)).length;
    s = [await count('any'), await count('me'), await count('engine')]; check('nothing beyond 0.70 can be drawn', s.join(' ') === [n(() => 1), n(x => x >= 40) + ',' + n(x => x <= -40), n(x => x <= -40) + ',' + n(x => x >= 40)].join(' ') && n(() => 1) < all.length, s); console.log('     positions:', s.join(' | '), 'of', all.length);
    check('always another position', new Set(seen).size === seen.length, seen);
    await fresh({ variant: 'frisian' }); await w.keyboard.press('Escape');
    // Frisian, and an engine that does not start
    await go({ variant: 'frisian', depth: 6 }); await play(32, 28); await plies(2); check('Frisian', (await kept()).moves.length === 2);
    await go({ fen: 'W:W31,32:B1,2', engine: 'broken', nowait: true }); await w.waitForSelector('.ldask'); check('an engine that does not start is reported', /Broken/.test(await w.evaluate(() => document.querySelector('.ldask').textContent))); await w.click('.ldask [data-v=stop]'); await ready(); check('and the game ends', (await kept()).status === 'aborted');
    if (process.env.SOBERANA) { await go({ variant: 'brazilian', depth: 6, color: 'b' }); await plies(1); s = await screen(); check('Brazilian against Soberana', s.black && s.pieces === 24 && s.moves.length >= 1, s); await shot('brazilian'); }
    await w.click('#tb-look'); await w.click('#lookbox [data-v=dark]'); await sleep(600); await w.click('#lookbox .lclose'); await shot('dark'); check('dark theme', await w.evaluate(() => !!document.querySelector('link[href="css/round.dark.css"]')));
  }
  if (!ONLY || ONLY === 'clock') {
    // 1 = a quarter of a minute
    await go({ min: 1, inc: 0, think: 'none', depth: 30 }); await play(32, 28); await plies(2); await sleep(1200); s = await screen(); check('clocks are shown and only yours runs', s.clocks.length === 2 && s.clocks.some(x => /00:15/.test(x)) && s.clocks.some(x => /00:1[34]/.test(x)), s.clocks); await shot('clock');
    k = (await kept()).times.slice(-1)[0]; await w.click('.moretime'); await sleep(200); check('more time for the engine', (await kept()).times.slice(-1)[0].b === k.b + 15000, [k, (await kept()).times.slice(-1)]);
    await w.waitForFunction(() => JSON.parse(localStorage.getItem('ld.play')).status !== 'started', null, { timeout: 20000 }); s = await screen(); k = await kept(); check('time runs out: lost', k.status === 'outoftime' && k.winner === 'b' && /Time out/.test(s.result), [k.status, s]);
    // the pretended thinking is as long as it should be, and shows
    await go({ min: 4, inc: 5, think: 'long' }); await play(32, 28); let t0 = Date.now(); await plies(2, 20000); const wait = Date.now() - t0; check('long thinking time waits', wait > 400, wait);
    await go({ min: 4, inc: 5, think: 'none' }); await play(32, 28); t0 = Date.now(); await plies(2, 20000); check('without thinking time it moves at once', Date.now() - t0 < 1500, Date.now() - t0); console.log('     waited', wait, 'ms');
  }
  if (!ONLY || ONLY === 'full') {
    // whole games, the user's side played at random: every variant to its end
    for (const [variant, engine] of [['standard', 'scan'], ['frisian', 'scan'], ['brazilian', 'soberana']]) {
      if (!ENGINES.some(e => e.id === engine)) continue;
      await go({ variant, engine, depth: 3, color: 'w', min: 5, inc: 2 });
      const t = Date.now(); let i = 0, problem = '';
      while ((k = await kept()).status === 'started' && Date.now() - t < 90000) {
        const o = await w.evaluate(() => { const d = ldRoundData(); return d.possibleMoves && Object.entries(d.possibleMoves).flatMap(([f, t]) => t.match(/../g).map(x => [+f, +x])); });
        if (!o || !o.length) { await sleep(40); continue; }
        const m = o[(i++ * 7) % o.length], n = k.moves.length, g = (await screen()).ghosts;
        if (g) await play(m[1]); else await play(m[0], m[1]);
        await sleep(60); if ((await kept()).moves.length === n && !(await screen()).ghosts) await sleep(300);
      }
      s = await screen(); const shown = s.moves.filter(x => x !== '…').length; check(`${variant}: a whole game (${k.moves.length} half-moves, ${k.status})`, k.status === 'mate' || k.status === 'draw', [k.status, k.moves.length, s]); check('every move is in the list', shown === k.moves.length, [shown, k.moves.length]); await shot('full-' + variant);
    }
  }
  check('no page errors', !errs.length, errs); await app.close(); await sleep(700);
  const left = (() => { try { return execSync('pgrep -P 1 -f "' + process.env.SCAN + '"').toString().trim(); } catch { return ''; } })(); check('no engine left after closing', !left, left);
  console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('TEST STOPPED', e); process.exit(1); });
