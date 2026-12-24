// Russian draughts in the real app: board, captures, files, studies, analysis and play with shashki. Needs playwright-core and electron.
//   ELECTRON=path to electron   SHASHKI=path to shashki   APP=built app folder (default dist/app)   SHOTS=folder for pictures (optional)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path');
const APP = process.env.APP || path.join(__dirname, '../dist/app'), sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINES = [{ id: 'shashki', name: 'shashki', exe: process.env.SHASHKI, variants: { russian: 'russian' }, params: { threads: '1' }, enabled: true }];
let failed = 0; const check = (name, ok, info) => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(info)); };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-ru-')); fs.writeFileSync(ud + '/engines.json', JSON.stringify(ENGINES));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON, args: ['--no-sandbox', '--user-data-dir=' + ud, APP] }), w = await app.firstWindow();
  const errs = []; w.on('pageerror', e => errs.push(e.message));
  const ready = async () => { await w.waitForFunction(() => document.querySelector('cg-board') && document.querySelector('#tb-mode').onclick, null, { timeout: 15000 }); await sleep(200); };
  const again = async f => { const nav = w.waitForNavigation({ timeout: 8000 }); await f(); await nav; await ready(); };
  const shot = n => process.env.SHOTS && w.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  const paste = t => again(async () => { await w.click('#tb-paste'); await w.fill('#modaltext', t); await w.click('#modalok'); });
  const fen = f => paste('[GameType "25"]\n[FEN "' + f + '"]\n\n*');
  const click = async (...sqs) => { for (const sq of sqs) {
    const p = await w.evaluate(sq => { const b = document.querySelector('cg-board').getBoundingClientRect(), s = b.width / 8, r = Math.floor((sq - 1) / 4), c = 2 * ((sq - 1) % 4) + (r % 2 ? 0 : 1), f = document.querySelector('.cg-wrap').classList.contains('orientation-black'); return [b.left + ((f ? 7 - c : c) + .5) * s, b.top + ((f ? 7 - r : r) + .5) * s]; }, sq);
    await w.mouse.click(p[0], p[1]); await sleep(120);
  } };
  const node = () => w.evaluate(() => { const n = analyse.ctrl.node; return { fen: n.fen.replace(/:H.*/, ''), san: n.san, ply: n.ply, path: analyse.ctrl.path, v: analyse.ctrl.data.game.variant.key, ce: n.ceval && { cp: n.ceval.cp, win: n.ceval.win, d: n.ceval.depth, m: n.ceval.pvs.map(p => p.moves[0]) } }; });
  const pieces = () => w.evaluate(() => ({ n: document.querySelectorAll('.main-board piece:not(.ghost), .round__app piece:not(.ghost)').length, ghosts: document.querySelectorAll('cg-board piece.ghost').length, kings: document.querySelectorAll('piece.king').length, selected: document.querySelectorAll('square.selected').length }));
  let s;
  await ready(); await w.selectOption('#varsel', 'russian'); await again(() => w.click('#tb-new')); s = await node(); check('a new Russian board', s.v === 'russian' && (await pieces()).n === 24, s);
  await click(22, 18); await sleep(300); s = await node(); check('a move on the board', s.san === '22-18' && s.ply === 1, s); await shot('board');
  // choice of captures: the short one, by clicks
  await fen('W:Wc3,h4,a1:Bd4,d6,g5,a7'); await click(20, 11); await sleep(300); s = await node(); check('the shorter capture can be played', /20x11/.test(s.san) && s.ply === 1, s); check('and nothing stays selected', (await pieces()).selected === 0, await pieces());
  await w.evaluate(() => { analyse.ctrl.userJump(''); analyse.ctrl.redraw(); }); await click(22, 6); await sleep(300); s = await node(); check('or the longer one', /22x6/.test(s.san) && !/10|18/.test(s.fen.split(':B')[1]), s);
  // king in the middle of a capture
  await fen('W:Wf6,h2:Be7,b6,h8'); s = await w.evaluate(() => analyse.ctrl.node.destsUci); check('man takes, becomes a king and takes on', s && s.length > 0 && s.every(u => u.length === 6), s);
  await click(11, +s[0].slice(-2)); await sleep(500); s = await node(); check('it ends as a king', /:WK\d+,28:B4$|:W28,K\d+:B4$/.test(s.fen), s); check('and is drawn as one', (await pieces()).kings === 1 && (await pieces()).n === 3, await pieces());
  // two ways between the same squares
  await fen('W:WK11:B5,6,7,13,14,20,21,25'); await click(11, 29); await w.waitForSelector('.ldask'); await shot('which'); s = await w.evaluate(() => [...document.querySelectorAll('.ldask button')].map(b => b.textContent)); check('the app asks which capture is meant', s.length === 3 && s[0] === 'Cancel', s);
  await w.click('.ldask [data-v="1"]'); await sleep(400); const one = await node(); await w.evaluate(() => { analyse.ctrl.userJump(''); analyse.ctrl.redraw(); }); await sleep(200); await click(11, 29); await w.waitForSelector('.ldask'); await w.click('.ldask [data-v="0"]'); await sleep(400); const two = await node();
  check('both can be played and are two moves', one.fen !== two.fen && one.path !== two.path && await w.evaluate(() => analyse.ctrl.tree.root.children.length) === 2, [one, two]);
  await w.evaluate(() => { analyse.ctrl.userJump(''); analyse.ctrl.redraw(); }); await sleep(200); await click(11, 29); await w.waitForSelector('.ldask'); await sleep(4000); await w.click('.ldask [data-v=""]'); await sleep(300); check('Cancel puts the piece back', (await node()).path === '' && (await pieces()).n === 9 && !(await w.$('.ldask')), await pieces());
  await again(() => w.reload()); check('both are still there after a restart', await w.evaluate(() => analyse.ctrl.tree.root.children.length) === 2);
  // a game in a1-h8 notation, with colons
  await paste('[GameType "25"]\n[White "A"]\n\n1. c3-d4 d6-c5 2. b2-c3 f6-g5 3. c3-b4 *'); s = await w.evaluate(() => [analyse.ctrl.data.game.variant.key, analyse.ctrl.mainline.length]); check('a Russian game in a1-h8 notation', s[0] === 'russian' && s[1] === 6, s);
  // analysis
  const ce = async (t = 8000) => { await w.evaluate(() => { const c = analyse.ctrl; if (!c.ceval.enabled()) c.toggleCeval(); }); await w.waitForFunction(() => { const e = analyse.ctrl.node.ceval; return e && (e.depth >= 8 || e.win); }, null, { timeout: t }).catch(() => {}); await sleep(200); return (await node()).ce; };
  await again(() => w.click('#tb-new')); s = await ce(); check('analysis: the start is about level', s && s.d >= 8 && Math.abs(s.cp) < 60, s);
  await w.evaluate(() => analyse.ctrl.ceval.multiPv(3)); await again(() => w.click('#tb-new')); await ce(); await sleep(2500); s = (await node()).ce; check('three lines', s && s.m.length === 3 && new Set(s.m).size === 3, s); await shot('analysis'); await w.evaluate(() => analyse.ctrl.ceval.multiPv(1));
  await fen('W:Wc3,h4,g1,e1:Bd4,d6,g5'); s = await ce(); check('a capture in the engine\'s line has every square', s && /^(22x15x6|20x11)$/.test(s.m[0]), s);
  await fen('W:Wf6,h2:Be7,b6,h8'); s = await ce(); check('the engine\'s capture with a promotion in it', s && /^11x4x\d+$/.test(s.m[0]) || s && /^11x2x\d+$/.test(s.m[0]), s);
  await fen('W:WK29,K30:BK1'); s = await ce(); check('and it does not hang on kings', !!s, s);
  await fen('W:Wc3:Bd4'); s = await ce(); check('a win is shown as a win for White', s && s.win > 0, s);
  // study with a Russian chapter
  await again(() => w.click('#tb-mode')); await w.click('#tb-newstudy').catch(() => {}); await sleep(600); if (await w.$('.ldask')) await w.click('.ldask [data-v=discard]'); await ready();
  await w.click('.study__chapters .add'); await w.waitForSelector('#chapter-variant'); await w.selectOption('#chapter-variant', 'russian'); await w.click('.study__modal form [type=submit]'); await sleep(1200); await ready();
  s = await w.evaluate(() => [analyse.ctrl.data.game.variant.key, localStorage.getItem('ld.mode')]); check('a Russian chapter in a study', s[0] === 'russian' && s[1] === 'study', s);
  await click(22, 18); await sleep(500); s = await w.evaluate(() => JSON.parse(localStorage.getItem('ld.study')).chapters.map(c => [c.game.variant, c.game.tree.children && c.game.tree.children.length])); check('its move is kept', s.some(x => x[0] === 'russian' && x[1] === 1), s); check('the engine works there', !!(await ce())); await shot('study');
  // play
  const kept = () => w.evaluate(() => JSON.parse(localStorage.getItem('ld.play') || 'null'));
  const slide = (id, v) => w.evaluate(([id, v]) => { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('input')); }, [id, v]);
  const play = async (f, color, depth = 3) => { await w.click('#tb-play'); await sleep(300); if (!(await w.$('#playbox'))) { await ready(); await w.click('#tb-play'); } await w.waitForSelector('#playbox'); await w.selectOption('#play-variant', 'russian'); await w.selectOption('#play-from', f ? 'fen' : ''); if (f) await w.fill('#play-fen', f); await slide('#play-depth', depth); await w.selectOption('#play-think', 'none'); await w.selectOption('#play-timed', ''); const nav = w.waitForNavigation({ timeout: 8000 }); await w.click(`#playbox [data-c=${color}]`); await sleep(200); if (await w.$('.ldask')) await w.click('.ldask [data-v=new]'); await nav; await ready(); };
  const plies = n => w.waitForFunction(n => JSON.parse(localStorage.getItem('ld.play')).moves.length >= n, n, { timeout: 9000 }).then(() => sleep(200));
  const ended = async () => (await kept()).status;
  await play('W:Wf6,h2:Be7,b6,h8', 'w'); await click(11, 2); await sleep(200); s = await pieces(); check('play: a king in the middle of the capture, the piece taken as a shadow', s.kings === 1 && s.ghosts === 1 && s.selected === 1 && !(await kept()).moves.length, s); await shot('halfway');
  s = await w.evaluate(() => ldRoundData().possibleMoves); const to = +Object.values(s)[0].slice(0, 2); await click(to); await plies(1); s = await pieces(); check('play: the capture is complete', s.ghosts === 0 && (await kept()).moves[0].length === 6, [s, await kept()]);
  await play('W:Wc3,h4,a1:Bd4,d6,g5,a7,h8', 'w'); await click(20, 11); await plies(1); await sleep(300); s = await pieces(); check('play: the shorter capture ends the turn', (await kept()).moves[0] === '2011' && s.ghosts === 0 && !s.selected, [await kept(), s]);
  await play('B:Wb6,a1,h2:Bc7,e5,h8,g7', 'w'); await plies(1); await sleep(700); s = await pieces(); check('play: the engine captures', s.ghosts === 0, [s, await kept()]);
  for (const color of ['w', 'b']) {
    await play('', color, 2); const t = Date.now(); let k, i = 0;
    while ((k = await kept()).status === 'started' && Date.now() - t < 100000) {
      const o = await w.evaluate(() => { const d = ldRoundData(); return d.possibleMoves && Object.entries(d.possibleMoves).flatMap(([f, t]) => t.match(/../g).map(x => [+f, +x])); });
      if (!o || !o.length) { await sleep(40); continue; }
      const m = o[(i++ * 7) % o.length]; if ((await pieces()).ghosts) await click(m[1]); else await click(m[0], m[1]);
    }
    const shown = await w.evaluate(() => [...document.querySelectorAll('.rmoves m2')].filter(x => x.textContent !== '…').length); check(`a whole game as ${color} (${k.moves.length} half-moves, ${k.status})`, ['mate', 'draw'].includes(k.status) && shown === k.moves.length, [k.status, k.moves.length, shown]); await shot('game-' + color);
  }
  await again(() => w.click('.rcontrols .follow-up a.fbt')); s = await w.evaluate(() => [analyse.ctrl.data.game.variant.key, analyse.ctrl.mainline.length]); check('the game goes to the analysis board', s[0] === 'russian' && s[1] === (await kept()).moves.length + 1, [s, (await kept()).moves.length]);
  await w.evaluate(() => ldEngineManage()); await sleep(200); await shot('engines');
  check('no page errors', !errs.length, errs); await app.close();
  console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log('TEST STOPPED', e); process.exit(1); });
