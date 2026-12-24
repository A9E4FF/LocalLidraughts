import { Draughtsground } from '../vendor/draughtsground/draughtsground';
import { Position, VARIANTS, VariantKey, key, Move, geometry } from './rules';
import { Game, Path, Node } from './tree';
import { parsePdn, writePdn, splitGames, NAG_SYMBOLS } from './pdn';
import { analyse, EngineCfg, EngineState, Run, Line } from './analysis';
import * as judgement from './judge';
import { mountStudy, StudyApi } from './studyui';
import { initTheme } from './theme';

declare const window: any;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let game = new Game(VARIANTS.standard);
let path: Path = [];
let flipped = false;
let ground: any;
let loaded: string[] = [];
let studyApi: StudyApi | null = null;

// ---- engine analysis ----
let analysisOn = localStorage.getItem('analysisOn') === '1';
let engineList: EngineCfg[] | null = null;
let runs: Run[] = [];
let states = new Map<string, EngineState>();
let analysisPath: Path = [];
let restartTimer: any = null;
let showSymbols = localStorage.getItem('showSymbols') !== '0';
let showArrows = localStorage.getItem('showArrows') !== '0';
let batching = false;
let batchRun: Run | null = null;
let batchStop: (() => void) | null = null;

async function loadEngines(): Promise<EngineCfg[]> {
  if (!engineList) engineList = await window.api.getEngines();
  return engineList!;
}

function restartAnalysis() {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(startAnalysis, 150);
}

async function startAnalysis() {
  runs.forEach(r => r.cancel());
  runs = []; states = new Map();
  analysisPath = path.slice();
  renderEngines();
  if (!analysisOn || batching) return;
  const list = (await loadEngines()).filter(e => e.enabled && e.variants[game.variant.key]);
  const opts = { depth: +$<HTMLSelectElement>('depth').value, multipv: +$<HTMLSelectElement>('lines').value };
  for (const cfg of list) {
    states.set(cfg.id, { cfg, lines: [], busy: true });
    const fen = game.nodeAt(path).fen, vk = game.variant.key, primary = cfg === list[0];
    runs.push(analyse(game, path, cfg, opts, st => {
      states.set(cfg.id, Object.assign({}, st));
      if (primary) { judgement.record(vk, fen, st.lines, st.depth, !st.busy && !st.error); refreshJudgement(); }
      renderEngines();
    }));
  }
  renderEngines();
}

const fmtScore = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2);
const fmtNodes = (n?: number) => n === undefined ? '' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : '' + n;

function renderEngines() {
  const box = $('engines');
  box.textContent = '';
  updateArrows();
  if (!analysisOn) return;
  if (!states.size) { const d = document.createElement('div'); d.className = 'engine'; d.textContent = 'No engine is set up for ' + game.variant.name + '. Use "Engines…".'; box.appendChild(d); return; }
  const rootPly = game.nodeAt(analysisPath).ply;
  states.forEach(st => {
    const el = document.createElement('div'); el.className = 'engine';
    const head = document.createElement('div'); head.className = 'ehead';
    head.innerHTML = '';
    const name = document.createElement('b'); name.textContent = st.cfg.name; head.appendChild(name);
    const info = document.createElement('span');
    info.textContent = [st.depth !== undefined ? 'depth ' + st.depth : '', fmtNodes(st.nodes) ? fmtNodes(st.nodes) + ' nodes' : '', st.busy ? (st.lines.length ? '' : 'starting…') : 'finished'].filter(Boolean).join(' · ');
    head.appendChild(info);
    el.appendChild(head);
    if (st.error) { const e = document.createElement('div'); e.className = 'err'; e.textContent = st.error; el.appendChild(e); }
    st.lines.forEach((ln: Line) => {
      const row = document.createElement('div'); row.className = 'eline';
      const sc = document.createElement('span'); sc.className = 'score'; sc.textContent = fmtScore(ln.white); row.appendChild(sc);
      const pv = document.createElement('span'); pv.className = 'pv';
      ln.pv.forEach((san, i) => {
        const ply = rootPly + i + 1;
        if (ply % 2 === 1 || i === 0) { const n = document.createElement('span'); n.className = 'n'; n.textContent = Math.ceil(ply / 2) + (ply % 2 ? '.' : '…') + ' '; pv.appendChild(n); }
        const m = document.createElement('span'); m.textContent = san + ' ';
        m.addEventListener('click', () => playPv(ln.pv, i));
        pv.appendChild(m);
      });
      row.appendChild(pv); el.appendChild(row);
    });
    box.appendChild(el);
  });
}

/** Play the first `upto + 1` moves of an engine line as a variation from the analysed position. */
function playPv(pv: string[], upto: number) {
  let p = analysisPath.slice();
  for (let i = 0; i <= upto; i++) {
    const mv = game.position(p).findSan(pv[i]);
    if (!mv) break;
    p = game.addMove(p, mv);
  }
  path = p;
  sync();
}

function openEngineSettings() {
  const modal = $('modal'), box = $('modalbox');
  loadEngines().then(list => {
    const work: EngineCfg[] = JSON.parse(JSON.stringify(list));
    const draw = () => {
      box.textContent = '';
      const h = document.createElement('h3'); h.textContent = 'Engines (Hub protocol)'; box.appendChild(h);
      work.forEach((cfg, idx) => {
        const g = document.createElement('div'); g.className = 'ecfg';
        const add = (label: string, el: HTMLElement) => { const l = document.createElement('label'); l.textContent = label; g.appendChild(l); g.appendChild(el); };
        const text = (v: string, set: (x: string) => void) => { const i = document.createElement('input'); i.type = 'text'; i.value = v; i.addEventListener('input', () => set(i.value)); return i; };
        const en = document.createElement('input'); en.type = 'checkbox'; en.checked = cfg.enabled; en.addEventListener('change', () => { cfg.enabled = en.checked; });
        add('Use', en);
        add('Name', text(cfg.name, v => { cfg.name = v; }));
        const exeRow = document.createElement('div'); exeRow.className = 'vrow';
        const exe = text(cfg.exe, v => { cfg.exe = v; });
        const browse = document.createElement('button'); browse.textContent = 'Browse…';
        browse.addEventListener('click', async () => { const f = await window.api.pickExe(); if (f) { cfg.exe = f; exe.value = f; } });
        exeRow.appendChild(exe); exeRow.appendChild(browse); add('Program', exeRow);
        add('Working folder', text(cfg.cwd || '', v => { cfg.cwd = v || undefined; }));
        const vr = document.createElement('div'); vr.className = 'vrow';
        (Object.keys(VARIANTS) as VariantKey[]).forEach(k => {
          const i = text(cfg.variants[k] || '', v => { if (v) cfg.variants[k] = v; else delete cfg.variants[k]; });
          i.placeholder = k; i.title = 'Value of the engine\'s "variant" setting for ' + VARIANTS[k].name + ' (empty = not supported)'; vr.appendChild(i);
        });
        add('Variant setting', vr);
        const ta = document.createElement('textarea'); ta.value = Object.keys(cfg.params).map(k => k + '=' + cfg.params[k]).join('\n');
        ta.placeholder = 'threads=4\ntt-size=26'; ta.addEventListener('input', () => { cfg.params = {}; ta.value.split('\n').forEach(l => { const m = l.match(/^\s*([\w-]+)\s*=\s*(.*)$/); if (m) cfg.params[m[1]] = m[2].trim(); }); });
        add('Other settings', ta);
        const del = document.createElement('button'); del.textContent = 'Remove'; del.addEventListener('click', () => { work.splice(idx, 1); draw(); });
        g.appendChild(document.createElement('span')); g.appendChild(del);
        box.appendChild(g);
      });
      const row = document.createElement('div'); row.className = 'row';
      const addBtn = document.createElement('button'); addBtn.textContent = 'Add engine';
      addBtn.addEventListener('click', () => { work.push({ id: 'e' + Date.now(), name: 'New engine', exe: '', variants: {}, params: {}, enabled: true }); draw(); });
      const sp = document.createElement('span'); sp.className = 'spacer';
      const cancel = document.createElement('button'); cancel.textContent = 'Cancel'; cancel.addEventListener('click', () => { modal.style.display = 'none'; });
      const save = document.createElement('button'); save.textContent = 'Save'; save.className = 'on';
      save.addEventListener('click', async () => { await window.api.saveEngines(work); engineList = work; modal.style.display = 'none'; restartAnalysis(); });
      [addBtn, sp, cancel, save].forEach(x => row.appendChild(x)); box.appendChild(row);
    };
    draw(); modal.style.display = '';
  });
}

function colorName(c: 'w' | 'b') { return c === 'w' ? 'white' : 'black'; }

function boardSvg(size: number): string {
  let r = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
    r += `<rect x='${x}' y='${y}' width='1' height='1' fill='${(y % 2 === 0 ? x % 2 === 1 : x % 2 === 0) ? '#b58863' : '#f0d9b5'}'/>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${size} ${size}' shape-rendering='crispEdges'>${r}</svg>`)}")`;
}

function setupGround() {
  const el = $('board'), size = game.variant.size;
  el.className = 'board-wrap size' + size;
  el.style.setProperty('--board', boardSvg(size));
  ground = Draughtsground(el, {
    fen: game.position(path).groundFen(),
    boardSize: [size, size],
    orientation: flipped ? 'black' : 'white',
    coordinates: 2,
    viewOnly: false,
    highlight: { lastMove: true },
    animation: { enabled: true, duration: 200 },
    movable: { free: false, color: 'white', dests: {}, showDests: true, variant: game.variant.key, events: { after: onUserMove } },
    draggable: { enabled: true, showGhost: true },
    drawable: { enabled: true, visible: true, onChange: (shapes: any[]) => { game.nodeAt(path).shapes = shapes.map(sh => ({ orig: sh.orig, dest: sh.dest, brush: sh.brush })); } },
  });
}

function onUserMove(orig: string, dest: string) {
  const pos = game.position(path);
  const from = +orig, to = +dest;
  const mv = pos.legalMoves().find((m: Move) => m.from === from && m.to === to);
  if (!mv) { sync(); return; }
  path = game.addMove(path, mv);
  sync();
}

function sync() {
  const pos = game.position(path), node = game.nodeAt(path);
  const result = pos.result();
  const last = node.move;
  ground.set({
    fen: pos.groundFen(),
    turnColor: colorName(pos.turn),
    lastMove: last ? [key(last.from), key(last.to)] : null,
    orientation: flipped ? 'black' : 'white',
    movable: { color: result ? undefined : colorName(pos.turn), dests: result ? {} : pos.dests() },
  });
  ground.setShapes((node.shapes || []).map(sh => Object.assign({}, sh)));
  renderMoves();
  updateBadge();
  updateArrows();
  $<HTMLTextAreaElement>('comment').value = node.comment || '';
  $('fen').textContent = pos.fen();
  ($('pdn') as HTMLTextAreaElement).value = writePdn(game);
  $('status').textContent = result ? 'Game over: ' + result : (pos.turn === 'w' ? 'White' : 'Black') + ' to move';
  document.querySelectorAll<HTMLElement>('[data-nag]').forEach(b => b.classList.toggle('on', node.nags.indexOf(+b.dataset.nag!) >= 0));
  if (!same(path, analysisPath) || states.size === 0) restartAnalysis();
}

const same = (a: Path, b: Path) => a.length === b.length && a.every((x, i) => x === b[i]);

function nagText(n: Node) { return n.nags.map(x => NAG_SYMBOLS[x] || '').join(''); }

function renderMoves() {
  const root = $('moves'), scroll = root.scrollTop;
  root.textContent = '';
  const mk = (cls: string, text: string, tag: string = 'span') => { const s = document.createElement(tag); s.className = cls; s.textContent = text; return s; };
  const mvSpan = (parent: Node, child: Node, cp: Path) => {
    const j = showSymbols ? nodeJudgement(parent, child) : undefined;
    const m = mk('mv' + (same(cp, path) ? ' cur' : '') + (j ? ' j-' + j.cls : ''), child.san + (j && j.engine ? judgement.SYMBOL[j.cls] : nagText(child)));
    m.addEventListener('click', () => { path = cp; sync(); });
    return m;
  };
  // a line of moves inside a variation block (inline, with nested variations)
  const emit = (host: HTMLElement, node: Node, p: Path, forceNum: boolean) => {
    const c = node.children[0];
    if (!c) return;
    const emitMove = (child: Node, idx: number, showNum: boolean) => {
      const cp = p.concat(idx), white = child.ply % 2 === 1, num = Math.ceil(child.ply / 2);
      if (white) host.appendChild(mk('num', num + '.'));
      else if (showNum) host.appendChild(mk('num', num + '...'));
      host.appendChild(mvSpan(node, child, cp));
      if (child.comment) host.appendChild(mk('cmt', child.comment));
    };
    emitMove(c, 0, forceNum);
    for (let i = 1; i < node.children.length; i++) {
      const box = document.createElement('div');
      box.className = 'variation';
      const v = node.children[i], vp = p.concat(i), white = v.ply % 2 === 1, num = Math.ceil(v.ply / 2);
      box.appendChild(mk('num', num + (white ? '.' : '...')));
      box.appendChild(mvSpan(node, v, vp));
      if (v.comment) box.appendChild(mk('cmt', v.comment));
      emit(box, v, vp, false);
      host.appendChild(box);
    }
    emit(host, c, p.concat(0), node.children.length > 1 || !!c.comment);
  };
  // main line in rows of "index | white | black", variations and comments interrupt the rows (like lidraughts)
  let node = game.root, p: Path = [];
  let fill = game.root.fen.charAt(0) === 'B';
  while (node.children.length) {
    const c = node.children[0], cp = p.concat(0), white = c.ply % 2 === 1, num = Math.ceil(c.ply / 2);
    if (white) root.appendChild(mk('index', '' + num, 'div'));
    else if (fill) { root.appendChild(mk('index', '' + num, 'div')); root.appendChild(mk('move empty', '…', 'div')); }
    const cell = mk('move', '', 'div');
    cell.appendChild(mvSpan(node, c, cp));
    root.appendChild(cell);
    fill = false;
    if (c.comment || node.children.length > 1) {
      const it = mk('interrupt', '', 'div');
      if (c.comment) it.appendChild(mk('cmt', c.comment));
      for (let i = 1; i < node.children.length; i++) {
        const box = document.createElement('div');
        box.className = 'variation';
        const v = node.children[i], vp = p.concat(i), vw = v.ply % 2 === 1, vn = Math.ceil(v.ply / 2);
        box.appendChild(mk('num', vn + (vw ? '.' : '...')));
        box.appendChild(mvSpan(node, v, vp));
        if (v.comment) box.appendChild(mk('cmt', v.comment));
        emit(box, v, vp, false);
        it.appendChild(box);
      }
      root.appendChild(it);
      fill = true;
    }
    node = c; p = cp;
  }
  root.scrollTop = scroll;
  const cur = root.querySelector('.mv.cur') as HTMLElement | null;
  if (cur) { const r = cur.getBoundingClientRect(), pr = root.getBoundingClientRect(); if (r.bottom > pr.bottom) root.scrollTop += r.bottom - pr.bottom + 8; else if (r.top < pr.top) root.scrollTop -= pr.top - r.top + 8; }
}

// ---- move judgement (symbols, colours) and best-move arrows ----
const NAG_JUDGEMENT: Record<number, judgement.Judgement> = { 1: 'good', 3: 'brilliant', 6: 'inaccuracy', 2: 'mistake', 4: 'blunder' };

/** Engine based judgement of the move leading to `child`; falls back to the symbol the PDN already carries. */
function nodeJudgement(parent: Node, child: Node): { cls: judgement.Judgement; engine: boolean } | undefined {
  if (!child.move) return;
  const j = judgement.judge(game.variant.key, parent.fen, child.fen, Position.fromFen(game.variant, parent.fen), child.move);
  if (j && j.cls) return { cls: j.cls, engine: true };
  for (const n of child.nags) if (NAG_JUDGEMENT[n]) return { cls: NAG_JUDGEMENT[n], engine: false };
}

let refreshTimer: any = null;
function refreshJudgement() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => { refreshTimer = null; renderMoves(); updateBadge(); }, 250);
}

function updateBadge() {
  const board = $('board');
  let ov = document.getElementById('badges');
  if (!ov || ov.parentNode !== board) { ov = document.createElement('div'); ov.id = 'badges'; board.appendChild(ov); }
  ov.textContent = '';
  if (!showSymbols || !path.length) return;
  const node = game.nodeAt(path), parent = game.nodeAt(path.slice(0, -1));
  if (!node.move) return;
  const j = nodeJudgement(parent, node);
  if (!j) return;
  const size = game.variant.size, g = geometry(game.variant);
  let row = g.row[node.move.to], col = g.col[node.move.to];
  if (flipped) { row = size - 1 - row; col = size - 1 - col; }
  const b = document.createElement('div');
  b.className = 'badge';
  b.textContent = judgement.SYMBOL[j.cls];
  b.style.background = judgement.COLOR[j.cls];
  b.style.left = ((col + 1) / size * 100) + '%';
  b.style.top = (row / size * 100) + '%';
  b.style.width = (46 / size) + '%';
  b.style.fontSize = (100 / size * 0.32) + 'cqw';
  ov.appendChild(b);
}

function updateArrows() {
  if (!ground) return;
  const shapes: any[] = [];
  if (showArrows && analysisOn && !batching && same(path, analysisPath)) {
    const st = Array.from(states.values()).find(x => x.lines.length > 0);
    if (st) judgement.arrowsFor(game.position(path), st.lines).forEach(a => shapes.push({ orig: key(a.from), dest: key(a.to), brush: a.best ? 'paleBlue2' : 'paleBlue', modifiers: { lineWidth: a.width } }));
  }
  ground.setAutoShapes(shapes);
}

/** Analyse every position of the game tree once, so that all moves can be judged. */
async function analyseGame() {
  const btn = $('analysegame');
  if (batching) { if (batchRun) batchRun.cancel(); if (batchStop) batchStop(); batching = false; return; }
  const list = (await loadEngines()).filter(e => e.enabled && e.variants[game.variant.key]);
  if (!list.length) { $('status').textContent = 'No engine is set up for ' + game.variant.name + '. Use "Engines…".'; return; }
  const cfg = list[0], depth = +$<HTMLSelectElement>('depth').value || 12, vk = game.variant.key;
  runs.forEach(r => r.cancel()); runs = []; states = new Map();
  batching = true;
  btn.classList.add('on');
  const paths: Path[] = [];
  const walk = (n: Node, p: Path) => { paths.push(p); n.children.forEach((c, i) => walk(c, p.concat(i))); };
  walk(game.root, []);
  const g = game;
  let done = 0, error: string | undefined;
  for (const p of paths) {
    if (!batching || g !== game) break;
    btn.textContent = 'Stop (' + done + '/' + paths.length + ')';
    done++;
    const node = g.nodeAt(p), pos = g.position(p), legal = pos.legalMoves().length;
    if (!legal || judgement.has(vk, node.fen, depth, Math.min(2, legal))) continue;
    await new Promise<void>(res => {
      batchStop = res;
      batchRun = analyse(g, p, cfg, { depth, multipv: 2 }, st => {
        if (st.busy) return;
        if (st.error) error = st.error; else judgement.record(vk, node.fen, st.lines, depth, true);
        res();
      });
    });
    batchRun = null; batchStop = null;
    refreshJudgement();
    if (error) break;
  }
  const stopped = !batching;
  batching = false; batchRun = null; batchStop = null;
  btn.classList.remove('on'); btn.textContent = 'Analyse game';
  if (error) $('status').textContent = 'Analysis failed: ' + error;
  else if (!stopped) $('status').textContent = 'Game analysed (depth ' + depth + ', ' + cfg.name + ')';
  refreshJudgement();
  restartAnalysis();
}

function newGame(variant: VariantKey) {
  game = new Game(VARIANTS[variant]);
  path = [];
  loaded = [];
  $('gamepick').style.display = 'none';
  setupGround();
  sync();
  renderHeaders();
}

function renderHeaders() {
  const h = game.headers;
  $('headers').textContent = [h.White, h.Black].filter(Boolean).join(' – ') + (h.Event && h.Event !== '?' ? '  ·  ' + h.Event : '') + (h.Result ? '  ·  ' + h.Result : '');
}

function loadGame(text: string) {
  const g = parsePdn(text);
  const sameVariant = g.variant.key === game.variant.key;
  game = g;
  if (studyApi) studyApi.gameReplaced(g);
  path = g.mainline();
  $<HTMLSelectElement>('variant').value = g.variant.key;
  if (!sameVariant || !ground) setupGround();
  sync();
  renderHeaders();
}

async function openFile() {
  const res = await window.api.openPdn();
  if (!res) return;
  loaded = splitGames(res.text);
  const pick = $<HTMLSelectElement>('gamepick');
  if (loaded.length > 1) {
    pick.textContent = '';
    loaded.forEach((t, i) => {
      const g = parsePdn(t), o = document.createElement('option');
      o.value = '' + i; o.textContent = (i + 1) + '. ' + (g.headers.White || '?') + ' – ' + (g.headers.Black || '?');
      pick.appendChild(o);
    });
    pick.style.display = '';
  } else pick.style.display = 'none';
  loadGame(loaded[0] || res.text);
}

async function saveFile() {
  const name = ((game.headers.White || 'game') + '_' + (game.headers.Black || '')).replace(/[^\w-]+/g, '_') + '.pdn';
  await window.api.savePdn(name, writePdn(game));
}

function step(delta: number) {
  if (delta > 0) { const n = game.nodeAt(path); if (n.children.length) path = path.concat(0); }
  else if (delta < 0 && path.length) path = path.slice(0, -1);
  sync();
}

function init() {
  const sel = $<HTMLSelectElement>('variant');
  (Object.keys(VARIANTS) as VariantKey[]).forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = VARIANTS[k].name; sel.appendChild(o); });
  // "New" adds a chapter to the study (see studyui.ts)
  $('open').addEventListener('click', openFile);
  $('save').addEventListener('click', saveFile);
  $('first').addEventListener('click', () => { path = []; sync(); });
  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('last').addEventListener('click', () => { path = path.concat(game.mainline().slice(path.length).map(() => 0)); let n = game.nodeAt(path); while (n.children.length) { path.push(0); n = n.children[0]; } sync(); });
  $('flip').addEventListener('click', () => { flipped = !flipped; sync(); });
  $('delete').addEventListener('click', () => { path = game.deleteAt(path); sync(); });
  $('promote').addEventListener('click', () => { path = game.promote(path); sync(); });
  $('copyfen').addEventListener('click', () => navigator.clipboard.writeText(game.position(path).fen()));
  $('gamepick').addEventListener('change', e => loadGame(loaded[+(e.target as HTMLSelectElement).value]));
  $<HTMLTextAreaElement>('comment').addEventListener('input', e => { if (path.length) game.nodeAt(path).comment = (e.target as HTMLTextAreaElement).value || undefined; });
  $<HTMLTextAreaElement>('comment').addEventListener('blur', renderMoves);
  document.querySelectorAll<HTMLElement>('[data-nag]').forEach(b => b.addEventListener('click', () => {
    if (!path.length) return;
    const n = game.nodeAt(path), v = +b.dataset.nag!, i = n.nags.indexOf(v);
    if (i >= 0) n.nags.splice(i, 1); else { n.nags = n.nags.filter(x => x > 6 || (v > 6)); n.nags.push(v); }
    sync();
  }));
  document.addEventListener('keydown', e => {
    if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'SELECT') return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowUp' || e.key === 'Home') { path = []; sync(); }
    else if (e.key === 'ArrowDown' || e.key === 'End') $('last').click();
    else if (e.key === 'f') { flipped = !flipped; sync(); }
  });
  initTheme();
  $('menubtn').addEventListener('click', () => { const m = $('actionmenu'), open = m.style.display === 'none'; m.style.display = open ? '' : 'none'; $('menubtn').classList.toggle('active', open); });
  const ab = $('analysis');
  ab.classList.toggle('on', analysisOn);
  ab.addEventListener('click', () => { analysisOn = !analysisOn; localStorage.setItem('analysisOn', analysisOn ? '1' : '0'); ab.classList.toggle('on', analysisOn); startAnalysis(); });
  ['depth', 'lines'].forEach(id => { const el = $<HTMLSelectElement>(id); el.value = localStorage.getItem(id) || el.value; el.addEventListener('change', () => { localStorage.setItem(id, el.value); startAnalysis(); }); });
  $('enginesettings').addEventListener('click', openEngineSettings);
  const toggle = (id: string, name: string, get: () => boolean, set: (v: boolean) => void) => {
    const b = $(id);
    b.classList.toggle('on', get());
    b.addEventListener('click', () => { set(!get()); localStorage.setItem(name, get() ? '1' : '0'); b.classList.toggle('on', get()); renderMoves(); updateBadge(); updateArrows(); });
  };
  toggle('symbolsbtn', 'showSymbols', () => showSymbols, v => { showSymbols = v; });
  toggle('arrowsbtn', 'showArrows', () => showArrows, v => { showArrows = v; });
  $('analysegame').addEventListener('click', analyseGame);
  $('modal').addEventListener('click', e => { if (e.target === $('modal')) $('modal').style.display = 'none'; });
  newGame('standard');
  studyApi = mountStudy({
    getGame: () => game,
    getPath: () => path,
    getFlipped: () => flipped,
    selectedVariant: () => sel.value as VariantKey,
    show(g, p, f) {
      game = g; path = p; flipped = f;
      sel.value = g.variant.key;
      setupGround(); sync(); renderHeaders();
    },
  });
  $('new').textContent = 'New chapter';
  $('new').addEventListener('click', () => { $('tabstudy').click(); const b = Array.from(document.querySelectorAll<HTMLButtonElement>('#chapters button')).find(x => x.textContent === 'Add chapter'); if (b) b.click(); });
}

init();
