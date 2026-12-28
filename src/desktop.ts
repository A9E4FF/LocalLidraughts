import { start } from '../ui/analyse/src/main';
import { Position, VARIANTS, Move, named, hasKingRule } from '../core/rules';
import piotr from '../ui/draughts/src/piotr';
import { hubPos, hubMove, moveFromHub } from '../core/analysis';
import { parsePdn, writePdn, splitGames } from '../core/pdn';
import { install as installJudge } from './judge_port';
import { install as installReport } from './report';
import { install as installTactics } from './tactics';
import { StudyServer } from './studysrv';
import { Study, studyToJson, studyFromJson, studyToPdn, serializeGame, deserializeGame } from '../core/study';
import { mountSecond } from './second';
import { openLook, watchSystemTheme } from './lookui';
import { openSetup, startPlay } from './playui';
import { startLive, LiveScreen } from './live';
import { RoundServer, keptGame, toAnalysis } from './roundsrv';
import { san2alg } from 'draughts';
import { algebraicName } from 'draughtsground/full';
import { startPly, toChar, k2, fenOf, strip, META, GLYPHS, destsFor, uciOf, captureChoices, nodeFor, toTree, analysisData } from './treejson';
import i18n from './i18n_en.json';
import { Game, Node as GNode } from '../core/tree';

declare const window: any;
// ---- state: the current game, kept as a Game (variant + headers) ----
let variantKey = 'standard';
let headers: Record<string, string> = {};
let analyse: any;
let server: StudyServer | null = null;   // set in study mode
let playing: RoundServer | null = null;  // set in play mode
let live: LiveScreen | null = null;     // set in Live Engine mode
let studyPath: string | null = null;     // file the study was opened from / saved to
const vk = () => (playing ? playing.game.setup.variant : server ? server.variantKey() : variantKey);
const variant = () => (VARIANTS as any)[vk()];

const reply = (t: string, d: any) => setTimeout(() => analyse.socketReceive(t, d), 10);
/**
 * The move that the board sends. Captures between the same squares can take different pieces: then the user is asked which one is meant.
 * The board sends a move again when there is no answer for a while; that is 'waiting' as long as the question is open.
 */
let asking = false;
async function pickMove(p: Position, req: any): Promise<Move | undefined | 'waiting'> {
  if (asking) return 'waiting';
  const choices = captureChoices(p, req.orig, req.dest);
  if (choices.length < 2) return choices[0];
  const exact = req.uci && !req.byHand && p.legalMoves().find(m => uciOf(m) === req.uci);
  if (exact) return exact;
  asking = true;
  try {
    const answer = await ask(choices.every(m => m.captured.length) ? 'Which capture?' : 'Which move?', 'There are several ways between these squares.', [['', 'Cancel'] as [string, string]].concat(choices.map((m, i) => [String(i), p.variant.full ? (m.captured.length ? [m.from, ...m.path].map(s => p.squareName(s)).join('x') : p.san(m) + ' without a capture') : window.ldAlg([m.from, ...m.path].join('x'))] as [string, string])));
    return answer ? choices[+answer] : undefined;
  } finally { asking = false; }
}
async function socketSend(type: string, req: any) {
  if (server) return server.handle(type, req);
  if (type === 'anaMove') {
    const p = Position.fromFen(variant(), strip(req.fen));
    const m = await pickMove(p, req);
    if (m === 'waiting') return;
    if (!m) return reply('stepFailure', {});
    const node = nodeFor(p, m, req.path.length / 2 + 1 + startPly(analyse.ctrl.data.game.initialFen));
    reply('node', { node, path: req.path, ch: req.ch });
    boardChanged();
  } else if (type === 'anaDests') {
    const p = Position.fromFen(variant(), strip(req.fen)), d = destsFor(p);
    reply('dests', { dests: d.dests, destsUci: d.destsUci, path: req.path, ch: req.ch });
  }
}

function fromTree(root: any, v: any, startFen: string): Game {
  const g = new Game(v, startFen);
  if (root.comments && root.comments.length) g.root.comment = root.comments.map((x: any) => x.text).join(' ');
  if (root.shapes && root.shapes.length) g.root.shapes = root.shapes;
  const walk = (tn: any, gpath: number[]) => {
    const pos = g.position(gpath);
    for (const c of tn.children) {
      const same = pos.legalMoves().filter(x => uciOf(x) === c.uci), m = same.find(x => !c.san || pos.san(x) === c.san) || same[0];
      if (!m) continue;
      const np = g.addMove(gpath, m), gn = g.nodeAt(np);
      if (c.comments && c.comments.length) gn.comment = c.comments.map((x: any) => x.text).join(' ');
      if (c.shapes && c.shapes.length) gn.shapes = c.shapes;
      if (c.glyphs) gn.nags = c.glyphs.filter((x: any) => !x.auto).map((x: any) => x.id);
      walk(c, np);
    }
  };
  walk(root, []);
  return g;
}

// ---- engines: the lidraughts ceval code talks to engine processes through the Electron main process ----
let engineCfgs: any[] = [];
const forVariant = (vk: string) => engineCfgs.filter(e => e.enabled !== false && e.variants && e.variants[vk]);
window.ldEngineList = (vk: string) => forVariant(vk);
window.ldEngine = (vk: string) => {
  const list = forVariant(vk);
  const want = localStorage.getItem('ld.engine.' + vk);
  const e = list.find(x => x.id === want) || list[0];
  return e ? { id: e.id, name: e.name, variantValue: e.variants[vk], params: e.params || {} } : undefined;
};
window.ldEngineSelect = (id: string) => { localStorage.setItem('ld.engine.' + vk(), id); reloadApp(); };
// root moves: engines without a multi-pv parameter search each one from the position after it
window.ldRootMoves = (fen: string) => {
  const p = Position.fromFen(variant(), strip(fen)), seen = new Set<string>(), out: any[] = [];
  for (const m of p.legalMoves()) {
    const key = p.moveKey(m);
    if (seen.has(key)) continue; seen.add(key);
    const c = p.play(m);
    let pos = 'pos pos=' + hubPos(c);
    if (hasKingRule(p.variant)) {
      const w: string[] = [];
      if (c.km.w && c.km.wp) w.push('W' + c.km.wp + '=' + c.km.w);
      if (c.km.b && c.km.bp) w.push('B' + c.km.bp + '=' + c.km.b);
      if (w.length) pos += ' wolf="' + w.join(' ') + '"';
    }
    out.push({ move: hubMove(m, p), pos, terminal: c.legalMoves().length === 0 });
  }
  return out;
};
// the moves of a line in full Hub notation (from, to, captured pieces)
window.ldHubMoves = (initialFen: string, ucis: string[]) => {
  try {
    let p = Position.fromFen(variant(), strip(initialFen));
    const out: string[] = [];
    for (const u of ucis) {
      const sq = u.match(/\d\d/g)!.map(Number);
      const from = sq[0], to = sq[sq.length - 1];
      let cands = p.legalMoves().filter(m => m.from === from && m.to === to);
      // the line starts after the last capture; in Altai draughts a capture can have the same squares as a move without one
      if (p.variant.full === 'altai') cands = cands.filter(m => !m.captured.length);
      const m = cands.find(c => sq.length > 2 && c.path.join() === sq.slice(1).join()) || cands[0];
      if (!m) return null;
      out.push(hubMove(m, p));
      p = p.play(m);
    }
    return out;
  } catch { return null; }
};
window.ldHubPos = (fen: string) => { const v = variant(); return v.full || v.shared || v.size > 10 ? hubPos(Position.fromFen(v, strip(fen))) : null; }; // the boards the lidraughts code does not know
// landing squares of a capture in Hub notation
window.ldCapturePath = (fen: string, text: string) => { const m = moveFromHub(Position.fromFen(variant(), strip(fen)), text); return m ? m.path : null; };
// moves in a text the way the squares are shown now (8x8 boards can show a1-h8)
window.ldAlg = (text: string) => analyse && analyse.ctrl && analyse.ctrl.isAlgebraic()
  ? text.replace(/\b\d{1,2}(?:-\d{1,2}|(?:x\d{1,2})+)\b/g, named(variant()) ? s => s.replace(/\d+/g, n => algebraicName(+n)) : san2alg) : text;
window.ldOpenFen = (fen: string) => { if (fen.trim()) openText(fen); };
window.ldEngineManage = () => manageEngines();
window.ldPlayers = () => { // names for the game report
  const tags = server ? (analyse.ctrl.study.data.chapter.tags || []) : Object.entries(headers);
  return ['White', 'Black'].map(k => { const t = tags.find((x: any) => x[0] === k), v = t ? String(t[1]).trim() : ''; return v && v !== '?' ? v : k; });
};

function manageEngines() {
  const box = $q('enginebox'), list = $q('enginelist');
  const draft: any[] = JSON.parse(JSON.stringify(engineCfgs));
  const render = () => {
    list.innerHTML = '';
    draft.forEach((e, i) => {
      const row = document.createElement('div'); row.className = 'erow';
      const inp = (val: string, ph: string, cb: (v: string) => void, cls = '') => { const x = document.createElement('input'); x.value = val || ''; x.placeholder = ph; x.className = cls; x.oninput = () => cb(x.value); return x; };
      const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = e.enabled !== false; chk.onchange = () => { e.enabled = chk.checked; };
      row.appendChild(chk);
      row.appendChild(inp(e.name, 'Name', v => { e.name = v; }, 'ename'));
      row.appendChild(inp(e.exe, 'Path to engine .exe', v => { e.exe = v; }, 'eexe'));
      const br = document.createElement('button'); br.textContent = 'Browse…'; br.onclick = async () => { const f = await window.api.pickExe(); if (f) { e.exe = f; render(); } };
      row.appendChild(br);
      const tl = document.createElement('label'), ts = document.createElement('select'); tl.textContent = 'Threads '; ts.className = 'ethreads';
      const cur = String((e.params && e.params.threads) || ''), max = Math.max(navigator.hardwareConcurrency || 1, +cur || 1);
      if (e.id !== 'scan') ts.add(new Option('engine default', ''));
      for (let n = 1; n <= max; n++) ts.add(new Option(String(n), String(n)));
      ts.value = cur;
      ts.onchange = () => { e.params = { ...(e.params || {}) }; if (ts.value) e.params.threads = ts.value; else delete e.params.threads; };
      tl.appendChild(ts); row.appendChild(tl);
      e.variants = e.variants || {};
      Object.keys(VARIANTS).forEach(vk => {
        const l = document.createElement('label'); l.textContent = vk + ' ';
        l.appendChild(inp(e.variants[vk], 'off', v => { if (v.trim()) e.variants[vk] = v.trim(); else delete e.variants[vk]; }, 'evar'));
        row.appendChild(l);
      });
      const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.onclick = () => { draft.splice(i, 1); render(); };
      row.appendChild(rm);
      list.appendChild(row);
    });
  };
  render();
  $q('eng-add').onclick = () => { draft.push({ id: 'custom' + Date.now(), name: 'New engine', exe: '', variants: {}, params: {}, enabled: true }); render(); };
  $q('eng-cancel').onclick = () => { box.style.display = 'none'; };
  $q('eng-save').onclick = async () => { await window.api.saveEngines(draft); box.style.display = 'none'; reloadApp(); };
  box.style.display = 'flex';
}

// ---- boot ----
function boot(game: Game, orientation = 'white', path = '') {
  variantKey = game.variant.key; headers = game.headers;
  startAnalyse(analysisData(game, orientation), undefined);
  if (path && analyse.ctrl.tree.pathExists(path)) { analyse.ctrl.userJump(path); analyse.ctrl.redraw(); }
}
function bootStudy(st: Study) {
  server = new StudyServer(st);
  server.receive = (t, d) => analyse.socketReceive(t, d);
  server.onChange = saveLocal;
  server.pickMove = pickMove;
  server.onProblems = p => toast(p.slice(0, 3).join(' '), 10000);
  const c = server.chapter();
  startAnalyse(server.analysis(c), server.studyJson(c));
}
function startAnalyse(data: any, studyData: any) {
  document.body.setAttribute('style', '--zoom:' + (localStorage.getItem('ld.zoom') || '100'));
  const opts: any = { data, i18n: i18n, userId: studyData ? 'me' : null, hunter: false, embed: false, explorer: { endpoint: '/ldexp', tablebaseEndpoint: '/ldexp-tb' }, socketSend, initialPly: 0, chat: null };
  if (studyData) { opts.study = studyData; opts.tagTypes = 'Event,Site,Date,Round,White,Black,Result,WhiteElo,BlackElo,Annotator,Opening,ECO,Termination'; data.isAnon = false; }
  opts.trans = window.lidraughts.trans(i18n);
  opts.$side = $([]); opts.$underboard = $([]);
  analyse = start(opts);
  window.analyse = analyse;
  try { installReport(analyse); installJudge(analyse); installTactics(analyse); analyse.ctrl.redraw(); } catch (e) { console.log('judge install failed', e); }
}
// ---- play against an engine ----
function openPlay() { // the button: back to the running game, or a new one
  const kept = keptGame();
  if (!playing && kept && kept.status === 'started') return showPlay();
  newPlay();
}
function showPlay() { saveOpen(); handedOver = true; localStorage.setItem('ld.mode', 'play'); location.reload(); }
function newPlay() {
  const at = playing ? { variant: vk(), fen: fenOf(playing.game.pos) } : analyse ? { variant: vk(), fen: analyse.ctrl.node.fen } : { variant: vk(), fen: '' };
  openSetup({
    engines: forVariant, manageEngines, current: () => ({ variant: at.variant, fen: strip(at.fen) }), start: () => { if (playing) playing.replaced = true; showPlay(); },
    mayReplace: async () => { const k = keptGame(); return !k || k.status !== 'started' || !k.moves.length || (await ask('Start a new game?', 'The running game against ' + k.setup.engineName + ' will be lost.', [['cancel', 'Cancel'], ['new', 'New game']])) === 'new'; },
  });
}
async function bootPlay() {
  document.body.setAttribute('style', '--zoom:' + (localStorage.getItem('ld.zoom') || '100'));
  playing = await startPlay(keptGame()!, {
    i18n, restart: () => location.reload(), toast,
    problem: async t => (await ask('The engine does not answer', t, [['stop', 'End the game'], ['again', 'Try again']])) === 'again',
    choose: async (title, text, options) => +(await ask(title, text, options.map((o, i) => [String(i), o] as [string, string]))),
    analysis: ply => { playing!.save(true); const a = toAnalysis(playing!.game, ply); storeBoard(a.game, a.orientation, a.path); handedOver = true; localStorage.setItem('ld.mode', 'board'); location.reload(); },
    study: { added: gameInStudy, add: addGameToStudy, open: openGameInStudy },
  });
}
// ---- games between engines ----
function bootLive() {
  document.body.setAttribute('style', '--zoom:' + (localStorage.getItem('ld.zoom') || '100'));
  live = startLive({
    engines: forVariant, manageEngines, ask, toast,
    current: () => { try { return JSON.parse(localStorage.getItem('ld.liveFrom') || '') as { variant: string; fen: string }; } catch { return { variant: 'standard', fen: '' }; } },
    analyse: (game, orientation, path) => { storeBoard(game, orientation, path); handedOver = true; localStorage.setItem('ld.mode', 'board'); location.reload(); },
    savePdn: (name, text) => window.api.savePdn(name, text),
    saveStudy: (name, text) => window.api.saveStudy(name, text, null),
  });
}
// ---- a finished game as a chapter of the study in use ----
const GAMES_STUDY = 'Games against the computer';
/** The study in use; an empty one gets a name for these games. Null when the kept study cannot be read. */
function studyForGames(): Study | null {
  const st = currentStudy();
  if (st ? !isBlank(st) : localStorage.getItem('ld.study')) return st;
  const fresh = new Study(); fresh.name = st && st.name !== fresh.name ? st.name : GAMES_STUDY;
  return fresh;
}
/** Looked up each time the buttons are drawn: the chapter may have been deleted, or another study opened. `playing` is not set yet at the first time. */
function gameInStudy(): boolean {
  const id = playing ? playing.game.chapter : keptGame()?.chapter;
  return !!id && (localStorage.getItem('ld.study') || '').includes('"id":"' + id + '"');
}
function addGameToStudy() {
  const st = studyForGames(), { game, orientation } = toAnalysis(playing!.game, 0), h = game.headers;
  if (!st) { toast('The study in use cannot be read, so the game was not added.'); return; }
  const c = st.add(game, h.White + ' \u2013 ' + h.Black + (h.Result === '*' ? '' : ', ' + h.Result), orientation as 'white' | 'black');
  try { localStorage.setItem('ld.study', studyToJson(st)); } catch (e) { console.log('adding to the study failed', e); toast('The game could not be added to the study (' + (e as any).message + ').'); return; }
  playing!.game.chapter = c.id;
  localStorage.setItem('ld.notice', 'Added to \u201c' + st.name + '\u201d as chapter ' + st.chapters.length + '.');
  openGameInStudy();
}
function openGameInStudy() {
  const st = currentStudy(), i = st ? st.chapters.findIndex(c => c.id === playing!.game.chapter) : -1;
  if (i < 0) { toast('This game is no longer in the study.'); return; }
  st!.current = i; playing!.save(true); handedOver = true;
  localStorage.setItem('ld.study', studyToJson(st!)); localStorage.setItem('ld.mode', 'study'); location.reload();
}
// The page restarts for many actions, so the open board or study is kept in localStorage. `handedOver`: the next
// page's content has been stored already and must not be overwritten by what is open now.
let handedOver = false;
function saveOpen() { if (handedOver) return; if (server) saveLocal(); else saveBoard(); }
function reloadApp() { saveOpen(); location.reload(); }
function storeBoard(game: Game, orientation: string, path: string) {
  localStorage.setItem('ld.board', JSON.stringify({ game: serializeGame(game), orientation, path }));
}
function saveBoard() {
  if (server || !analyse) return;
  try { storeBoard(currentGame(), analyse.ctrl.bottomColor(), analyse.ctrl.path); } catch (e) { console.log('board autosave failed', e); }
}
window.addEventListener('beforeunload', saveOpen);
let boardTimer: any = null;
function boardChanged() { clearTimeout(boardTimer); boardTimer = setTimeout(saveOpen, 1000); }
let warned = false;
function saveLocal() {
  if (!server) return;
  try { localStorage.setItem('ld.study', studyToJson(server.study)); } catch (e) { console.log('autosave failed', e); if (!warned) { warned = true; toast('The study could not be kept (' + (e as any).message + '). Save it to a file now.', 15000); } }
}
// opening explorer: answered from the local move-prefix database (International only so far)
const shardCache: Record<string, any> = {};
async function loadShard(variant: string, name: string): Promise<any> {
  const k = variant + '/' + name;
  if (!(k in shardCache)) { const t = await window.api.explorerShard(variant, name); shardCache[k] = t ? JSON.parse(t) : null; }
  return shardCache[k];
}
let stdStart = '';
function normFen(fen: string): string { // position key of the Brazilian data: squares sorted, no counters
  const p = fen.split(':');
  const side = (x: string) => x[0] + x.slice(1).split(',').filter(Boolean).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, ''))).join(',');
  return p[0] + ':' + side(p[1]) + ':' + side(p[2]);
}
window.ldOpenExplorerGame = async (id: string) => {
  const m = String(id).match(/^(?:([a-z]+):)?(\d+):(\d+)$/); if (!m) return;
  const t = await window.api.explorerGame(m[1] || 'standard', +m[2], +m[3]);
  if (!t) { toast('Game file not found (explorer/standard/games.pdn)'); return; }
  importFromLidraughts([t], '', false);
};
function explorerAjax(o: any) {
  const d = $.Deferred();
  (async () => {
    const empty = (extra: any = {}) => ({ moves: [], topGames: [], recentGames: [], ...extra });
    try {
      const ctrl = analyse.ctrl;
      const vkey = ctrl.data.game.variant.key;
      const sans: string[] = ctrl.nodeList.map((n: any) => n.san).filter(Boolean);
      let rows: any[] = [], tops: any[] = [];
      const idOf = (g: any) => (vkey === 'standard' ? '' : vkey + ':') + g[6] + ':' + g[7];
      if (vkey === 'standard') {
        if (!stdStart) stdStart = analysisData(new Game((VARIANTS as any).standard), 'white').game.initialFen;
        if (ctrl.tree.root.fen === stdStart) {
          const shard = await loadShard('standard', sans.length < 2 ? 'root' : sans[0] + '_' + sans[1]);
          rows = (shard && shard[sans.join(' ')]) || [];
          tops = (shard && shard['T:' + sans.join(' ')]) || [];
        }
      } else if (vkey === 'brazilian') {
        const all = await loadShard('brazilian', 'data');
        const tbl = all && all[normFen(ctrl.tree.root.fen)];
        if (tbl) {
          rows = tbl[sans.join(' ')] || [];
          tops = tbl['T:' + sans.join(' ')] || [];
        }
      }
      const pad = (n: string) => (n.length < 2 ? '0' + n : n);
      d.resolve(empty({
        topGames: tops.map((g: any) => ({ id: idOf(g), white: { name: g[0], rating: g[1] }, black: { name: g[2], rating: g[3] }, winner: g[4] === 1 ? 'white' : g[4] === 3 ? 'black' : undefined, year: g[5] })),
        moves: rows.slice(0, 12).map((r: any) => {
          const p = String(r[0]).split(/[-x]/);
          return { uci: p.map(pad).join(''), san: r[0], white: r[2], draws: r[3], black: r[4], averageRating: r[5] || 0 };
        }),
      }));
    } catch (e) { d.reject(e); }
  })();
  return d.promise();
}
// ajax: study requests are answered locally, everything else goes on as usual
{
  const orig = $.ajax;
  ($ as any).ajax = function (o: any) {
    const zm = typeof o.url === 'string' && o.url.match(/^\/pref\/zoom\?v=(\d+)/);
    if (zm) { localStorage.setItem('ld.zoom', String(+zm[1] - 100)); const d = $.Deferred(); d.resolve({}); return d.promise(); }
    if (typeof o.url === 'string' && o.url.indexOf('/ldexp/') === 0) return explorerAjax(o);
    if (typeof o.url === 'string' && /^\/(pref|jslog)\//.test(o.url)) return $.Deferred().resolve({}).promise(); // settings of the online site
    return (server && server.ajax(o)) || orig.apply(this, arguments as any); };
}
window.alert = (m: any) => toast(String(m));
function toast(text: string, ms = 4500) {
  const d = document.createElement('div'); d.className = 'ldtoast'; d.textContent = text; document.body.appendChild(d);
  setTimeout(() => d.remove(), ms);
}

// ---- file/new/paste actions: games are handed over through localStorage, then the page restarts ----
function go(game: Game, problems: string[] = []) {
  if (problems.length) localStorage.setItem('ld.notice', problems.slice(0, 3).join(' '));
  storeBoard(game, 'white', ''); handedOver = true; location.reload();
}
function openText(text: string) {
  const problems: string[] = [], n = splitGames(text).length;
  let game: Game;
  try { game = parseAny(text, problems); } catch (e: any) { toast(e && e.message || String(e)); return; }
  if (n > 1) problems.unshift('The file has ' + n + ' games; the first one was opened.');
  go(game, problems);
}
function currentGame(): Game {
  const a = analyse.ctrl, v = variant();
  const g = fromTree(a.tree.root, v, strip(a.data.game.initialFen));
  g.headers = headers;
  return g;
}
function pdnFor(): string {
  return writePdn(currentGame());
}
function parseAny(text: string, problems: string[] = []): Game {
  const t = text.trim();
  if (/^\[?[WB]:[WB]/i.test(t) && t.indexOf('"') < 0 && !/\d+\.\s/.test(t)) {
    // plain FEN: use the selected variant
    const g = new Game(variant(), strip(t.replace(/^\[|\]$/g, ''))); return g;
  }
  return parsePdn(splitGames(t)[0] || t, problems);
}
import { openLidraughts } from './lidraughts';
function importFromLidraughts(pdns: string[], name: string, whole: boolean) {
  if (server) {
    const before = server.study.chapters.length;
    server.ajax({ url: '/study/local/import-pdn', method: 'POST', data: { pdn: pdns.join('\n\n'), orientation: 'white' } });
    toast('Imported ' + (server.study.chapters.length - before) + ' chapter(s)');
  } else if (whole && pdns.length > 1) {
    const st = new Study(); st.name = name || st.name;
    const problems: string[] = [];
    pdns.forEach(t => { try { st.add(parsePdn(t, problems)); } catch (e: any) { problems.push('A chapter was left out: ' + (e && e.message || e)); } });
    if (problems.length) localStorage.setItem('ld.notice', problems.length + ' of the chapters or variations could not be read to the end. ' + problems[0]);
    if (!st.chapters.length) { toast('Nothing could be read'); return; }
    openStudyFile(studyToJson(st), null);
  } else { const problems: string[] = []; const game = parsePdn(pdns[0], problems); go(game, problems); }
}
const $q = (id: string) => document.getElementById(id) as any;
function modal(title: string, onOk: (text: string) => void) {
  $q('modaltitle').textContent = title; $q('modaltext').value = ''; $q('modal').style.display = 'flex'; $q('modaltext').focus();
  $q('modalok').onclick = () => { const t = $q('modaltext').value; $q('modal').style.display = 'none'; onOk(t); };
}
async function saveStudyFile(as: boolean) {
  if (!server) return;
  const r = await window.api.saveStudy(server.study.name + '.lstudy', studyToJson(server.study), as ? null : studyPath);
  if (r) { studyPath = r; localStorage.setItem('ld.studyPath', r); markSaved(server.study); toast('Saved ' + r); }
}
// ---- unsaved study: the study in use lives in localStorage, 'ld.studySaved' holds the fingerprint of its last file state ----
function fingerprint(s: Study): string { // everything that is worth saving; not which chapter or move is being looked at
  const t = JSON.stringify([s.name, s.description, s.chapters.map(c => [c.name, c.orientation, c.description, serializeGame(c.game)])]);
  let a = 5381, b = 52711;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return t.length + '.' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
function markSaved(s: Study) { localStorage.setItem('ld.studySaved', fingerprint(s)); }
const isBlank = (s: Study) => !s.description && s.chapters.every(c => !c.description && !c.game.root.children.length && !c.game.root.comment && !(c.game.root.shapes || []).length && c.game.startFen === Position.initial(c.game.variant).fen());
function currentStudy(): Study | null {
  if (server) return server.study;
  const t = localStorage.getItem('ld.study');
  try { return t ? studyFromJson(t) : null; } catch { return null; }
}
/** True when the study in use may be replaced: nothing unsaved, or the user chose to save or discard it. */
async function mayReplaceStudy(): Promise<boolean> {
  const st = currentStudy();
  if (!st || isBlank(st) || localStorage.getItem('ld.studySaved') === fingerprint(st)) return true;
  const answer = await ask('Save changes to \u201c' + st.name + '\u201d?', 'This study has changes that are not saved to a file. It will be replaced.', [['cancel', 'Cancel'], ['discard', 'Don\u2019t save'], ['save', 'Save']]);
  if (answer === 'discard') return true;
  if (answer !== 'save') return false;
  return !!(await window.api.saveStudy(st.name + '.lstudy', studyToJson(st), localStorage.getItem('ld.studyPath')));
}
function ask(title: string, text: string, buttons: [string, string][]): Promise<string> {
  return new Promise(resolve => {
    const bg = document.createElement('div'); bg.className = 'ldask';
    const box = document.createElement('div'); box.className = 'box'; bg.appendChild(box);
    const h = document.createElement('h3'); h.textContent = title; box.appendChild(h);
    const p = document.createElement('p'); p.textContent = text; box.appendChild(p);
    const row = document.createElement('div'); row.className = 'row'; box.appendChild(row);
    const done = (v: string) => { bg.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(buttons[0][0]); } };
    buttons.forEach(([v, label], i) => { const b = document.createElement('button'); b.textContent = label; b.dataset.v = v; if (i === buttons.length - 1) b.className = 'primary'; b.onclick = () => done(v); row.appendChild(b); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(bg); (row.lastChild as HTMLElement).focus();
  });
}
async function openStudyFile(text: string, path: string | null) {
  const st = studyFromJson(text);
  if (!(await mayReplaceStudy())) return;
  try { localStorage.setItem('ld.study', studyToJson(st)); } catch (e: any) { toast('The study could not be opened (' + e.message + ').'); return; }
  if (path) markSaved(st); else localStorage.removeItem('ld.studySaved');
  if (!server) saveBoard();
  handedOver = true;
  localStorage.setItem('ld.mode', 'study');
  if (path) localStorage.setItem('ld.studyPath', path); else localStorage.removeItem('ld.studyPath');
  location.reload();
}
function wire() {
  document.body.classList.toggle('study-mode', !!server);
  $q('tb-live').hidden = !!live; $q('tb-live').onclick = () => {
    localStorage.setItem('ld.liveFrom', JSON.stringify({ variant: vk(), fen: strip(playing ? fenOf(playing.game.pos) : analyse ? analyse.ctrl.node.fen : '') }));
    saveOpen(); handedOver = true; localStorage.setItem('ld.mode', 'live'); location.reload(); };
  $q('tb-mode').textContent = server || playing || live ? 'Analysis board' : 'Studies';
  $q('tb-play').textContent = playing ? 'New game…' : 'Play'; $q('tb-play').onclick = playing ? newPlay : openPlay;
  $q('tb-mode').onclick = () => {
    saveOpen(); handedOver = true;
    if (server || playing || live) { localStorage.setItem('ld.mode', 'board'); location.reload(); return; }
    localStorage.setItem('ld.mode', 'study');
    if (!localStorage.getItem('ld.study')) { const st = new Study(); st.addBlank('standard', 'Chapter 1'); localStorage.setItem('ld.study', studyToJson(st)); }
    location.reload();
  };
  $q('tb-newstudy').onclick = () => { const st = new Study(); st.addBlank((sel0().value as any) || 'standard', 'Chapter 1'); openStudyFile(studyToJson(st), null); };
  $q('tb-openstudy').onclick = async () => { const r = await window.api.openStudy(); if (r) { try { await openStudyFile(r.text, r.path); } catch (e: any) { toast(e.message); } } };
  $q('tb-savestudy').onclick = () => saveStudyFile(false);
  $q('tb-saveasstudy').onclick = () => saveStudyFile(true);
  $q('tb-exportstudy').onclick = async () => { if (server) await window.api.savePdn(server.study.name + '.pdn', studyToPdn(server.study)); };
  const sel = $q('varsel'); sel.value = vk();
  $q('tb-new').onclick = () => go(new Game((VARIANTS as any)[sel.value]));
  $q('tb-paste').onclick = () => modal('Paste PDN or FEN', t => { if (t.trim()) openText(t); });
  $q('tb-open').onclick = async () => { const r = await window.api.openPdn(); if (r) openText(r.text); };
  $q('tb-save').onclick = async () => { await window.api.savePdn('game.pdn', pdnFor()); };
  $q('tb-look').onclick = () => openLook(reloadApp); watchSystemTheme();
  $q('tb-engines').onclick = () => manageEngines();
  $q('tb-lidraughts').onclick = () => openLidraughts({ splitGames, importGames: importFromLidraughts });
  if (!playing && !live) mountSecond(() => engineCfgs, () => { const e = window.ldEngine(vk()); return { ctrl: analyse.ctrl, variantKey: vk(), strip, mainEngineId: e && e.id }; });
  $q('modalcancel').onclick = () => { $q('modal').style.display = 'none'; };
}
const sel0 = () => document.getElementById('varsel') as any;
window.addEventListener('DOMContentLoaded', async () => {
  try { engineCfgs = (await window.api.getEngines()) || []; } catch { engineCfgs = []; }
  studyPath = localStorage.getItem('ld.studyPath');
  if (localStorage.getItem('ld.mode') === 'play') {
    try { await bootPlay(); } catch (e: any) { console.log('START ERROR', e && e.stack || e); localStorage.setItem('ld.mode', 'board'); localStorage.removeItem('ld.play'); handedOver = true; location.reload(); return; }
  }
  if (localStorage.getItem('ld.mode') === 'study' && localStorage.getItem('ld.study')) {
    try { bootStudy(studyFromJson(localStorage.getItem('ld.study')!)); } catch (e: any) { console.log('START ERROR', e && e.stack || e); localStorage.setItem('ld.mode', 'board'); }
  }
  if (localStorage.getItem('ld.mode') === 'live') {
    try { bootLive(); } catch (e: any) { console.log('START ERROR', e && e.stack || e); localStorage.setItem('ld.mode', 'board'); localStorage.removeItem('ld.live'); handedOver = true; location.reload(); return; }
  }
  if (!server && !playing && !live) {
    let game = new Game(VARIANTS.standard), orientation = 'white', path = '';
    try {
      const kept = JSON.parse(localStorage.getItem('ld.board') || 'null');
      if (kept) { game = deserializeGame(kept.game); orientation = kept.orientation === 'black' ? 'black' : 'white'; path = String(kept.path || ''); }
    } catch (e) { console.log('kept board unreadable', e); }
    try { boot(game, orientation, path); } catch (e: any) { console.log('START ERROR', e && e.stack || e); }
  }
  wire();
  const notice = localStorage.getItem('ld.notice');
  if (notice) { localStorage.removeItem('ld.notice'); toast(notice, 10000); }
});
