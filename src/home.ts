// The start page of Lidraughts Frisian (core/edition.ts), laid out like the front page of lidraughts.org: actions on the left, the
// board size and one's own games and studies in the middle, a position to solve on the right.
import { Position, VARIANTS, VariantKey, colorOf } from '../core/rules';
import { Study } from '../core/study';
import { Game } from '../core/tree';
import { BOARDS, getLook, boardImage, pieceImage } from './look';
import { keptGame } from './roundsrv';
import { strip } from './treejson';

declare const window: any;

export interface HomeHooks {
  engines(variant: string): { id: string; name: string }[];
  manageEngines(): void;
  play(): void;
  editor(): void;
  openBoard(variant: VariantKey, game?: Game, orientation?: string): void;
  resumeGame(): void;
  resumeBoard(): void;
  newStudy(): void;
  studies(): void;
  study(): Study | null;          // the study in use, if it has anything in it
  openStudy(): void;
  openRecent(path: string): void;
  openPdn(): void;
  lidraughts(): void;
  live(): void;
  look(): void;
  endgames(): void;
}

const SIZES: [VariantKey, number, string][] = [['frisian8', 8, '12 men a side'], ['frisian', 10, '20 men a side'], ['frisian12', 12, '30 men a side'], ['frisian14', 14, '42 men a side']];
export function homeSize(): VariantKey {
  const v = localStorage.getItem('ld.size');
  return SIZES.some(s => s[0] === v) ? v as VariantKey : 'frisian';
}
const sizeName = (v: string) => { const s = SIZES.find(x => x[0] === v); return s ? s[1] + '\u00d7' + s[1] : ''; };

// ---- the studies opened or saved lately ----
interface Recent { path: string; name: string; chapters: number; variant: string }
function recents(): Recent[] {
  try { const r = JSON.parse(localStorage.getItem('ld.recentStudies') || '[]'); return Array.isArray(r) ? r.filter(x => x && typeof x.path === 'string') : []; } catch { return []; }
}
export function rememberStudy(path: string, st: Study) {
  const c = st.chapters[0];
  const one: Recent = { path, name: st.name, chapters: st.chapters.length, variant: c ? c.game.variant.key : 'frisian' };
  localStorage.setItem('ld.recentStudies', JSON.stringify([one, ...recents().filter(r => r.path !== path)].slice(0, 6)));
}

function el(tag: string, cls = '', text = ''): HTMLElement { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
function button(cls: string, text: string, onclick: () => void) { const b = el('button', cls, text) as HTMLButtonElement; b.type = 'button'; b.onclick = onclick; return b; }
function card(title: string, link?: [string, () => void]) {
  const box = el('section', 'hbox'), head = el('h3', '', title);
  if (link) head.append(button('hlink', link[0], link[1]));
  box.append(head);
  return box;
}

/** A small board in the look chosen under Appearance. `pieces`: [row, column, white, king]. */
function miniBoard(n: number, pieces: [number, number, boolean, boolean][]): HTMLElement {
  const l = getLook(), b = el('div', 'hboard');
  // the pictures of lidraughts have 10 x 10 squares; a larger board repeats the pattern, as on the analysis board
  const picture = !!BOARDS[l.board];
  b.style.backgroundImage = boardImage(l, l.board, picture ? (n === 8 ? 8 : 10) : n);
  b.style.backgroundSize = picture && n > 10 ? 1000 / n + '%' : '100%';
  const images: Record<string, string> = {};
  for (const [r, c, white, king] of pieces) {
    const p = el('i'), key = +white + '' + +king;
    p.style.cssText = `left:${100 * c / n}%;top:${100 * r / n}%;width:${100 / n}%;height:${100 / n}%`;
    p.style.backgroundImage = images[key] || (images[key] = pieceImage(l, l.pieces, white, king));
    b.append(p);
  }
  return b;
}
function startPieces(n: number): [number, number, boolean, boolean][] {
  const out: [number, number, boolean, boolean][] = [];
  for (let r = 0; r < n; r++) for (let c = (r + 1) % 2; c < n; c += 2) if (r < n / 2 - 1) out.push([r, c, false, false]); else if (r > n / 2) out.push([r, c, true, false]);
  return out;
}

const RULES: [string, string][] = [
  ['Moving', 'A man moves one square diagonally forward. A king moves any number of free squares diagonally.'],
  ['Capturing', 'Men and kings capture diagonally, forward and backward, and also straight: along the row and along the column.'],
  ['What must be taken', 'The capture of the highest value is compulsory. A man counts as 1, a king as a little less than 2. When two captures are worth the same, a king has to make it.'],
  ['Three king moves', 'While you still have men, the same king may move at most three times in a row without capturing.'],
  ['Kings', 'A man becomes a king when its move ends on the far row.'],
  ['Board sizes', '10\u00d710 is the usual board. 8\u00d78, 12\u00d712 and 14\u00d714 keep the same rules, with two empty rows at the start.'],
];
function showRules() {
  const bg = el('div', 'ldask'), box = el('div', 'box hrules');
  box.append(el('h3', '', 'Rules of Frisian draughts'));
  for (const [t, text] of RULES) { const p = el('p'); p.append(el('b', '', t + '. '), text); box.append(p); }
  const row = el('div', 'row'), ok = button('primary', 'Close', () => done());
  const done = () => { bg.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } };
  row.append(ok); box.append(row); bg.append(box); document.addEventListener('keydown', key, true); document.body.append(bg); ok.focus();
}

/** A position from static/js/tactics_day.js, another one each day. */
function tacticOfTheDay(h: HomeHooks, box: HTMLElement) {
  const s = document.createElement('script'); s.src = 'js/tactics_day.js';
  s.onload = () => {
    const list: string[] = window.ldTacticsDay || [];
    if (!list.length) return;
    const now = new Date(), day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
    const p = Position.fromFen(VARIANTS.frisian, strip(list[day % list.length]));
    const pieces: [number, number, boolean, boolean][] = [];
    for (let sq = 1; sq <= 50; sq++) if (p.board[sq]) {
      const r = Math.floor((sq - 1) / 5);
      pieces.push([r, 2 * ((sq - 1) % 5) + (r % 2 ? 0 : 1), colorOf(p.board[sq]) === 'w', p.board[sq] !== p.board[sq].toLowerCase()]);
    }
    const open = () => h.openBoard('frisian', new Game(VARIANTS.frisian, p.fen()), p.turn === 'w' ? 'white' : 'black');
    const b = button('hsolve', '', open); b.title = 'Open on the analysis board';
    // seen from the side to move
    b.append(miniBoard(10, p.turn === 'w' ? pieces : pieces.map(([r, c, w, k]) => [9 - r, 9 - c, w, k])));
    box.append(b, el('p', 'hmuted', (p.turn === 'w' ? 'White' : 'Black') + ' to move and find the combination. From a game on lidraughts.org.'));
    box.hidden = false;
  };
  document.head.append(s);
}

export function showHome(h: HomeHooks) {
  document.body.classList.add('home-mode');
  const root = el('div'); root.id = 'home';
  const draw = () => {
    const size = homeSize();
    root.textContent = '';
    const head = el('header'), logo = el('div', 'hlogo', 'lidraughts'); logo.append(el('span', '', ' frisian'));
    const nav = el('nav');
    nav.append(button('', 'Play', h.play), button('', 'Analysis', () => h.openBoard(size)), button('', 'Editor', h.editor), button('', 'Studies', h.studies), button('', 'Endgames', h.endgames), button('', 'Live Engine', h.live));
    head.append(logo, nav, button('hright', 'Engines', h.manageEngines), button('', 'Appearance', h.look));

    const left = el('div', 'hleft');
    left.append(button('hbox hbtn primary', 'Play the computer', h.play), button('hbox hbtn', 'Analysis board', () => h.openBoard(size)),
      button('hbox hbtn', 'Board editor', h.editor), button('hbox hbtn', 'Endgame database', h.endgames),
      button('hbox hbtn', 'New study', h.newStudy), button('hbox hbtn', 'Open study\u2026', h.openStudy), button('hbox hbtn', 'Open PDN\u2026', h.openPdn),
      button('hbox hbtn', 'Import from lidraughts\u2026', h.lidraughts));
    const list = h.engines(size), engines = el('div', 'hbox hengines'); engines.append(el('b', '', 'Engines for ' + sizeName(size)));
    for (const e of list) engines.append(el('div', '', e.name));
    if (!list.length) engines.append(el('div', 'hmuted', 'None is set up.'));
    left.append(engines);

    const middle = el('div', 'hmiddle'), boards = card('Board size', ['Rules of Frisian draughts', showRules]), sizes = el('div', 'hsizes');
    for (const [v, n, men] of SIZES) {
      const b = button('hsize' + (v === size ? ' on' : ''), '', () => { localStorage.setItem('ld.size', v); draw(); });
      b.setAttribute('aria-pressed', String(v === size));
      b.append(miniBoard(n, startPieces(n)), el('b', '', sizeName(v)), el('small', '', men));
      sizes.append(b);
    }
    boards.append(sizes); middle.append(boards);

    const row = (to: HTMLElement, cells: string[], onclick: () => void, title = '') => {
      const b = button('hrow', '', onclick); if (title) b.title = title;
      for (const c of cells) b.append(el('span', '', c));
      to.append(b);
    };
    const cont = card('Continue'), game = keptGame();
    if (game && game.status === 'started') row(cont, ['Game against ' + game.setup.engineName + ', move ' + (Math.floor(game.moves.length / 2) + 1), sizeName(game.setup.variant), ''], h.resumeGame);
    let board: any = null; try { board = JSON.parse(localStorage.getItem('ld.board') || 'null'); } catch { /* unreadable */ }
    if (board && board.game.tree.children?.length) {
      const hd = board.game.headers || {}, players = hd.White && hd.White !== '?' ? hd.White + ' \u2013 ' + hd.Black : 'your moves';
      row(cont, ['Analysis: ' + players, sizeName(board.game.variant), ''], h.resumeBoard);
    }
    if (cont.children.length > 1) middle.append(cont);

    const studies = card('Studies', ['Open study\u2026', h.openStudy]), current = h.study(), currentPath = current ? localStorage.getItem('ld.studyPath') : null;
    if (current) row(studies, [current.name, sizeName(current.chapters[0].game.variant.key), current.chapters.length + (current.chapters.length === 1 ? ' chapter' : ' chapters')], h.studies, 'The study in use');
    for (const r of recents()) if (r.path !== currentPath) row(studies, [r.name, sizeName(r.variant), r.chapters + (r.chapters === 1 ? ' chapter' : ' chapters')], () => h.openRecent(r.path), r.path);
    if (studies.children.length === 1) studies.append(el('p', 'hmuted', 'Studies you save or open are listed here.'));
    middle.append(studies);

    const right = el('div', 'hright-col'), tactic = card('Tactic of the day'); tactic.hidden = true;
    right.append(tactic); tacticOfTheDay(h, tactic);
    const main = el('main'); main.append(left, middle, right);
    root.append(head, main);
  };
  draw();
  document.body.append(root);
  // another board or piece set was chosen
  window.addEventListener('ld-look', draw);
}
