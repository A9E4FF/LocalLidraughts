// Study viewer for the phone: the list of opened .lstudy files, and a study with its chapters, board and moves.
// Rules, study files and the board are those of the desktop app; android/java holds the Android side (window.Phone).
import { Draughtsground } from 'draughtsground';
import { fullPos } from 'draughtsground/full';
import { deserializeGame, STUDY_FORMAT } from '../../core/study';
import { Game, Node, Path } from '../../core/tree';
import { geometry, Position, VARIANTS } from '../../core/rules';
import { COLOR } from '../../core/judge';
import { applyLook, getLook, setLook } from '../../src/look';
import { coordSystem, fenOf, GLYPHS, k2, META } from '../../src/treejson';

/** What the Android side offers. */
interface Phone { list(): string; open(): void; remove(id: string): void; night(): boolean }
interface StoredFile { id: string; file: string; time: number }
interface RawChapter { id: string; name: string; orientation: string; description: string; path: Path; game: any }
/** What is remembered about a file: its name, and the chapter and moves last looked at. */
interface Seen { name: string; chapters: number; chapter: number; paths: Record<string, Path> }

declare const window: any;
const phone: Phone = window.Phone;
const $ = (id: string) => document.getElementById(id)!;
const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const icon: Record<string, string> = {
  back: 'M15 4l-8 8 8 8', menu: 'M12 5.5v.01M12 12v.01M12 18.5v.01', chapters: 'M9 6h11M9 12h11M9 18h11M4.5 6v.01M4.5 12v.01M4.5 18v.01',
  first: 'M18 5l-7 7 7 7M7 5v14', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', last: 'M6 5l7 7-7 7M17 5v14',
};
for (const id of Object.keys(icon)) $(id).innerHTML = `<svg viewBox="0 0 24 24"><path d="${icon[id]}"/></svg>`;

const seenAll = (): Record<string, Seen> => { try { return JSON.parse(localStorage.getItem('seen') || '{}'); } catch { return {}; } };
function remember(id: string, s: Seen | null) { const all = seenAll(); if (s) all[id] = s; else delete all[id]; localStorage.setItem('seen', JSON.stringify(all)); }
const setting = (name: string) => localStorage.getItem(name) === '1';

let toastTimer = 0;
function toast(text: string) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { $('toast').hidden = true; }, 5000);
}

// ---- the list of studies ----
function showLibrary() {
  fileId = ''; closeSheet();
  localStorage.removeItem('open');
  $('study').hidden = true; $('library').hidden = false;
  const files: StoredFile[] = JSON.parse(phone.list()), seen = seenAll(), box = $('files');
  box.textContent = '';
  if (!files.length) {
    const d = el('div', 'empty');
    d.appendChild(el('p', '', 'No studies yet.'));
    d.appendChild(el('p', '', 'Open an .lstudy file that you saved in Lidraughts Desktop. The app keeps its own copy, so you can come back to it here.'));
    box.appendChild(d);
  }
  for (const f of files) {
    const s = seen[f.id], row = el('div', 'file'), go = el('button', 'go'), more = el('button', 'more');
    go.appendChild(el('b', '', s ? s.name : f.file));
    go.appendChild(el('span', '', [s ? s.chapters + (s.chapters === 1 ? ' chapter' : ' chapters') : '', 'added ' + new Date(f.time).toLocaleDateString()].filter(Boolean).join(', ')));
    go.addEventListener('click', () => openStudy(f.id));
    more.innerHTML = `<svg viewBox="0 0 24 24"><path d="${icon.menu}"/></svg>`;
    more.setAttribute('aria-label', 'Options for ' + (s ? s.name : f.file));
    more.addEventListener('click', () => sheet(s ? s.name : f.file, [{ text: 'Remove from this list', sub: 'Your original file stays where it is.', run: () => { phone.remove(f.id); remember(f.id, null); showLibrary(); } }]));
    row.appendChild(go); row.appendChild(more); box.appendChild(row);
  }
}

// ---- one study ----
let fileId = '', studyName = '', about = '', chapters: RawChapter[] = [], seen: Seen;
let game: Game, path: Path = [], flipped = false, ground: any, cells: Record<string, HTMLElement> = {};

/** `fresh`: the file has just been picked; one that is no study is then not kept. */
async function openStudy(id: string, fresh = false) {
  let j: any;
  $('toast').hidden = true;
  try {
    j = JSON.parse(await (await fetch('/study/' + id)).text());
    if (!j || j.format !== STUDY_FORMAT) throw 0;
  } catch {
    if (fresh) phone.remove(id);
    showLibrary();
    return toast('This file is not a study saved by Lidraughts Desktop.');
  }
  chapters = j.chapters || [];
  if (j.version > 1 || !chapters.length) {
    if (fresh) phone.remove(id);
    showLibrary();
    return toast(chapters.length ? 'This study was saved by a newer version of Lidraughts Desktop.' : 'This study has no chapters.');
  }
  fileId = id; studyName = j.name || 'Untitled study'; about = j.description || '';
  seen = seenAll()[id] || { name: studyName, chapters: chapters.length, chapter: j.current | 0, paths: {} };
  localStorage.setItem('open', id);
  closeSheet();
  $('library').hidden = true; $('study').hidden = false;
  openChapter(Math.min(Math.max(0, seen.chapter), chapters.length - 1));
}

const count = (n: any): number => { let c = 0; const todo = [n]; while (todo.length) for (const x of todo.pop().children || []) { c++; todo.push(x); } return c; };

function openChapter(i: number) {
  const c = chapters[i];
  try { game = deserializeGame(c.game); }
  catch { return toast(c.game && !VARIANTS[c.game.variant as keyof typeof VARIANTS] ? `“${c.name}” uses a kind of draughts this app does not know.` : `“${c.name}” cannot be read.`); }
  const lost = count(c.game.tree) - count(game.root);
  if (lost) toast(lost + (lost === 1 ? ' move' : ' moves') + ' of this chapter cannot be read and ' + (lost === 1 ? 'is' : 'are') + ' left out.');
  seen.chapter = i;
  flipped = c.orientation === 'black';
  const p = seen.paths[c.id] || c.path;
  path = Array.isArray(p) ? game.nodesAlong(p).slice(1).map((_, k) => p[k]) : [];
  const title = $('title');
  title.querySelector('b')!.textContent = c.name || 'Chapter ' + (i + 1);
  title.querySelector('span')!.textContent = studyName;
  const text = [i === 0 ? about : '', c.description].filter(Boolean).join('\n\n');
  $('about').textContent = text; $('about').hidden = !text;
  renderMoves(); setupBoard(); update();
}

function setupBoard() {
  const v = game.variant, meta = META[v.key], box = $('boardbox'), pos = game.position(path);
  box.textContent = '';
  const wrap = el('div', 'cg-wrap'); box.appendChild(wrap);
  box.className = 'is2d is' + meta.board + (setting('numbers') ? ' numbers' : '');
  ground = Draughtsground(wrap, {
    fen: fenOf(pos), boardSize: meta.dims as any, orientation: side(), coordinates: setting('numbers') ? 1 : 2, coordSystem: coordSystem(v.key, 'num'),
    viewOnly: true, highlight: { lastMove: true, kingMoves: !!(v.frisian || v.frisianSide) }, animation: { enabled: true, duration: 250 }, movable: { free: false, variant: v.key }, drawable: { enabled: false, visible: true },
  });
  players();
}
const side = () => (flipped ? 'black' : 'white') as 'white' | 'black';

function players() {
  const h = game.headers, known = (x?: string) => x && x !== '?' ? x : '';
  const line = (id: string, w: boolean) => {
    const box = $(id), name = known(w ? h.White : h.Black), elo = known(w ? h.WhiteElo : h.BlackElo), r = (h.Result || '').split('-');
    box.textContent = '';
    box.appendChild(el('i', w ? 'white' : 'black'));
    box.appendChild(el('span', 'name', name || (w ? 'White' : 'Black')));
    if (elo) box.appendChild(el('span', 'elo', elo));
    if (r.length === 2) box.appendChild(el('span', 'result', (w ? r[0] : r[1]).replace('1/2', '½')));
  };
  line('top', flipped); line('bottom', !flipped);
}

// ---- moves ----
const moveNo = (n: Node) => Math.ceil((n.ply + (game.root.fen[0] === 'B' ? 1 : 0)) / 2);
const byWhite = (n: Node) => (n.ply + (game.root.fen[0] === 'B' ? 1 : 0)) % 2 === 1;
const JUDGED: Record<number, string> = { 1: COLOR.good, 2: COLOR.mistake, 3: COLOR.brilliant, 4: COLOR.blunder, 5: '#9b59b6', 6: COLOR.inaccuracy };
const signs = (n: Node) => n.nags.map(x => GLYPHS[x] ? GLYPHS[x][0] : '').join('');

function moveCell(n: Node, p: Path): HTMLElement {
  const b = el('button', 'mv', n.san), s = signs(n), judged = n.nags.find(x => JUDGED[x]);
  if (s) { const g = el('em', '', s); if (judged) g.style.color = JUDGED[judged]; b.appendChild(g); }
  b.dataset.path = p.join();
  cells[p.join()] = b;
  return b;
}

/** A variation as running text, with its own variations as blocks inside it. */
function variation(n: Node, p: Path): HTMLElement {
  const box = el('div', 'variation');
  let others: Node[] = [], number = true; // others: the other moves that were possible instead of n
  for (;;) {
    if (number || byWhite(n)) box.appendChild(el('span', 'num', moveNo(n) + (byWhite(n) ? '.' : '…')));
    box.appendChild(moveCell(n, p));
    if (n.comment) box.appendChild(el('span', 'comment', n.comment));
    others.forEach((o, i) => box.appendChild(variation(o, p.slice(0, -1).concat(i + 1))));
    number = !!n.comment || !!others.length;
    if (!n.children.length) return box;
    others = n.children.slice(1); n = n.children[0]; p = p.concat(0);
  }
}

/** The main line in rows of number, White and Black; comments and variations stand between the rows. */
function renderMoves() {
  const box = $('moves'); box.textContent = ''; cells = {};
  if (game.root.comment) box.appendChild(el('div', 'comment', game.root.comment));
  let n = game.root, p: Path = [], row: HTMLElement | null = null;
  while (n.children.length) {
    const c = n.children[0], cp = p.concat(0);
    if (byWhite(c) || !row) {
      row = el('div', 'row'); box.appendChild(row);
      row.appendChild(el('span', 'num', '' + moveNo(c)));
      if (!byWhite(c)) row.appendChild(el('span', 'skip', '…'));
    }
    row.appendChild(moveCell(c, cp));
    if (c.comment || n.children.length > 1) {
      if (c.comment) box.appendChild(el('div', 'comment', c.comment));
      for (let i = 1; i < n.children.length; i++) box.appendChild(variation(n.children[i], p.concat(i)));
      row = null;
    }
    n = c; p = cp;
  }
  const result = game.headers.Result;
  if (result && result !== '*') box.appendChild(el('div', 'end', result.replace(/1\/2/g, '½')));
  if (!game.root.children.length) box.appendChild(el('div', 'end', 'This chapter has no moves.'));
}

function badge(n: Node) {
  const box = $('boardbox'), old = box.querySelector('.badge'), judged = n.nags.find(x => JUDGED[x]);
  if (old) old.remove();
  if (!n.move || !judged) return;
  const v = game.variant, dims = META[v.key].dims, g = geometry(v), wide = dims[0], high = dims[1], full = dims[2] ? fullPos(n.move.to, dims as any) : null;
  let row = full ? full[1] - 1 : g.row[n.move.to], col = full ? full[0] - 1 : g.col[n.move.to];
  if (flipped) { row = high - 1 - row; col = wide - 1 - col; }
  const unit = 100 / high, b = el('div', 'badge', GLYPHS[judged][0]), size = box.clientWidth / high; // every board is as high as the box; Altai draughts is narrower
  Object.assign(b.style, { background: JUDGED[judged], left: Math.min((50 - wide * unit / 2 + (col + 1) * unit) / 100 * box.clientWidth, box.clientWidth - size * .13) + 'px', top: row * unit + '%', width: size * .52 + 'px', height: size * .52 + 'px', lineHeight: size * .52 + 'px', fontSize: size * .34 + 'px' });
  box.appendChild(b);
}

function update() {
  const n = game.nodeAt(path), pos = game.position(path), m = n.move, last = m && [m.from, ...m.path].map(k2);
  ground.set({ fen: fenOf(pos), lastMove: last || null, turnColor: pos.turn === 'w' ? 'white' : 'black', orientation: side() });
  ground.setShapes((n.shapes || []).map(s => ({ ...s })));
  badge(n);
  const old = $('moves').querySelector('.cur'), cur = cells[path.join()];
  if (old) old.classList.remove('cur');
  if (cur) cur.classList.add('cur');
  const box = $('side');
  if (!path.length) box.scrollTop = 0;
  else if (cur) {
    const r = cur.getBoundingClientRect(), b = box.getBoundingClientRect(), fork = $('fork').offsetHeight, edge = Math.min(60, b.height / 4);
    const note = cur.nextElementSibling && cur.nextElementSibling.className === 'comment' ? 0 : edge;
    if (r.bottom > b.bottom - fork - edge) box.scrollTop += r.top - b.top - Math.min(b.height / 3, note + 40);
    else if (r.top < b.top + 8) box.scrollTop -= b.top - r.top + edge;
  }
  const fork = $('fork'); fork.textContent = ''; fork.hidden = n.children.length < 2;
  if (n.children.length > 1) n.children.forEach((c, i) => {
    const b = el('button', i ? '' : 'main', moveNo(c) + (byWhite(c) ? '. ' : '… ') + c.san + signs(c));
    b.addEventListener('click', () => go(path.concat(i))); fork.appendChild(b);
  });
  for (const id of ['first', 'prev']) ($(id) as HTMLButtonElement).disabled = !path.length;
  for (const id of ['next', 'last']) ($(id) as HTMLButtonElement).disabled = !n.children.length;
  $('top').classList.toggle('turn', (pos.turn === 'w') === flipped); $('bottom').classList.toggle('turn', (pos.turn === 'w') !== flipped);
  if (game.variant.shared) { $('bottom').dataset.taken = 'Taken: White ' + pos.taken.w + ', Black ' + pos.taken.b; } else delete $('bottom').dataset.taken;
  seen.paths[chapters[seen.chapter].id] = path;
  clearTimeout(saveTimer); saveTimer = window.setTimeout(save, 300);
}
let saveTimer = 0;
function save() { if (fileId) remember(fileId, seen); }

function go(p: Path) { path = p; update(); }
const step = (d: number) => { if (d < 0 && path.length) go(path.slice(0, -1)); else if (d > 0 && game.nodeAt(path).children.length) go(path.concat(0)); };
function toEnd() { const p = path.slice(); let n = game.nodeAt(p); while (n.children.length) { p.push(0); n = n.children[0]; } go(p); }

// ---- panels ----
interface Item { text: string; sub?: string; on?: boolean; run: () => void }
function sheet(title: string, items: Item[]) {
  const list = $('sheet').querySelector('.list')!;
  $('sheet').querySelector('h2')!.textContent = title;
  list.textContent = '';
  for (const it of items) {
    const b = el('button', it.on ? 'on' : ''); b.appendChild(el('b', '', it.text));
    if (it.sub) b.appendChild(el('span', '', it.sub));
    b.addEventListener('click', () => { closeSheet(); it.run(); }); list.appendChild(b);
  }
  $('sheet').hidden = false;
  const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'center' }); else list.scrollTop = 0;
}
function closeSheet() { $('sheet').hidden = true; }
function chapterList() {
  sheet(studyName, chapters.map((c, i) => ({
    text: (i + 1) + '. ' + (c.name || 'Chapter ' + (i + 1)), on: i === seen.chapter, run: () => openChapter(i),
    sub: [VARIANTS[c.game.variant as keyof typeof VARIANTS]?.name, players2(c.game.headers || {})].filter(Boolean).join(', '),
  })));
}
const players2 = (h: Record<string, string>) => (h.White && h.White !== '?') || (h.Black && h.Black !== '?') ? (h.White || '?') + ' – ' + (h.Black || '?') : '';
function options() {
  const dark = getLook().theme;
  const theme = (t: 'system' | 'light' | 'dark') => () => { setLook({ ...getLook(), theme: t }); look(); };
  sheet('Options', [
    { text: 'Turn the board', run: () => { flipped = !flipped; setupBoard(); update(); } },
    { text: setting('numbers') ? 'Numbers at the edge of the board' : 'Numbers on every square', run: () => { localStorage.setItem('numbers', setting('numbers') ? '0' : '1'); setupBoard(); update(); } },
    { text: 'Theme: as on the phone', on: dark === 'system', run: theme('system') }, { text: 'Theme: light', on: dark === 'light', run: theme('light') }, { text: 'Theme: dark', on: dark === 'dark', run: theme('dark') },
  ]);
}

// ---- start ----
function look() {
  if (!localStorage.getItem('ld.look')) setLook({ ...getLook(), theme: 'system' });
  const l = getLook(); // the phone says whether it is night: older web views do not pass that on to pages
  applyLook({ ...l, theme: l.theme === 'dark' || (l.theme === 'system' && phone.night()) ? 'dark' : 'light' });
}
function hold(id: string, act: () => void) {
  let t = 0, held = false;
  const stop = () => { clearTimeout(t); t = 0; };
  const b = $(id);
  b.addEventListener('pointerdown', () => { held = false; stop(); const again = () => { held = true; act(); t = window.setTimeout(again, 130); }; t = window.setTimeout(again, 450); });
  for (const e of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(e, stop);
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('click', () => { if (!held) act(); held = false; });
}
$('open').addEventListener('click', () => phone.open());
$('back').addEventListener('click', () => { save(); showLibrary(); });
$('title').addEventListener('click', chapterList); $('chapters').addEventListener('click', chapterList);
$('menu').addEventListener('click', options);
$('first').addEventListener('click', () => go([])); $('last').addEventListener('click', toEnd);
hold('prev', () => step(-1)); hold('next', () => step(1));
$('moves').addEventListener('click', e => { const b = (e.target as HTMLElement).closest('.mv') as HTMLElement | null; if (b) go(b.dataset.path!.split(',').map(Number)); });
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
window.addEventListener('keydown', (e: KeyboardEvent) => { if ($('study').hidden || !$('sheet').hidden) return; if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); });
let sizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(sizeTimer); sizeTimer = window.setTimeout(() => { if (fileId) { setupBoard(); update(); } }, 100); });
document.addEventListener('visibilitychange', save);

/** Called by the Android side. */
window.App = {
  /** Files that were just picked or sent to the app. */
  opened(ids: string[], failed: number) { if (failed) toast('The file cannot be read.'); if (ids.length === 1) openStudy(ids[0], true); else if (ids.length) addAll(ids); },
  /** The phone's back button; false: nothing left to close. */
  back(): boolean { if (!$('sheet').hidden) { closeSheet(); return true; } if (!$('study').hidden) { save(); showLibrary(); return true; } return false; },
  night: look,
};
async function addAll(ids: string[]) {
  let bad = 0;
  for (const id of ids) {
    try { const j = JSON.parse(await (await fetch('/study/' + id)).text()); if (j.format !== STUDY_FORMAT) throw 0; if (!seenAll()[id]) remember(id, { name: j.name || 'Untitled study', chapters: j.chapters.length, chapter: j.current | 0, paths: {} }); }
    catch { bad++; phone.remove(id); }
  }
  showLibrary();
  if (bad) toast(bad + (bad === 1 ? ' file is not a study' : ' files are not studies') + ' saved by Lidraughts Desktop.');
}
look();
const again = location.hash === '#again' ? localStorage.getItem('open') : null; // Android had closed the app in the background
showLibrary();
if (again && JSON.parse(phone.list()).some((f: StoredFile) => f.id === again)) openStudy(again);
