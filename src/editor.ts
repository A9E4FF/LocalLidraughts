// The board editor of Lidraughts Frisian, made to look like lidraughts.org/editor: the bar of spare pieces above the board, the FEN
// below it, the position's settings and what to do with it on the right. Its own small board, as pieces are placed freely here and
// draughtsground is made for moves.
import { Cell, Color, Position, VARIANTS, VariantKey, colorOf } from '../core/rules';
import { BOARDS, getLook, boardImage, pieceImage } from './look';
import { fenProblem } from './playui';
import { strip } from './treejson';

declare const window: any;

export interface Edited { variant: VariantKey; fen: string; orientation: 'white' | 'black'; same: boolean /* nothing was changed */ }
/** Where the editor was opened: the position to start with. `fen` '' = the one left in the editor, else the starting position. */
export interface EditorFrom { variant: string; fen: string; orientation?: string; page?: string }
export interface EditorHooks {
  analyse(e: Edited, from: EditorFrom): void;
  play(e: Edited): void;
  study(e: Edited): void;
  toast(text: string): void;
}

const SIZES: [VariantKey, string][] = [['frisian8', '8\u00d78'], ['frisian', '10\u00d710'], ['frisian12', '12\u00d712'], ['frisian14', '14\u00d714']];
type Tool = 'move' | 'trash' | 'w' | 'W' | 'b' | 'B';
const NAMES: Record<Tool, string> = { move: 'Move pieces', trash: 'Remove pieces', w: 'White man', W: 'White king', b: 'Black man', B: 'Black king' };
const key = (v: string) => 'ld.editor.' + v;
function el(tag: string, cls = '', text = ''): HTMLElement { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
function button(cls: string, text: string, onclick: () => void) { const b = el('button', cls, text) as HTMLButtonElement; b.type = 'button'; b.onclick = onclick; return b; }

/** A FEN as typed or pasted: quoted, as a PDN tag, or as lidraughts writes it. Null when it is none. */
export function readFen(variant: VariantKey, text: string): Position | null {
  const t = text.trim().replace(/^\[?\s*(FEN\s*)?"?/i, '').replace(/"?\s*\]?$/, '').replace(/\.$/, '');
  if (!/^[WB](:[WB]|$)/.test(t)) return null;
  return Position.fromFen(VARIANTS[variant], strip(t));
}
/** The count of king moves belongs to a king on its square: without it the count is nothing. */
function tidy(p: Position) {
  if (p.board[p.km.wp] !== 'W') p.km = { ...p.km, w: 0, wp: 0 };
  if (p.board[p.km.bp] !== 'B') p.km = { ...p.km, b: 0, bp: 0 };
}

export function showEditor(h: EditorHooks, from: EditorFrom) {
  document.body.classList.add('editor-mode');
  const variant: VariantKey = SIZES.some(s => s[0] === from.variant) ? from.variant as VariantKey : 'frisian';
  let pos: Position, orientation = from.orientation === 'black' ? 'black' : 'white', tool: Tool = 'move';
  const load = (v: VariantKey, fen: string) => readFen(v, fen || localStorage.getItem(key(v)) || '') || Position.initial(VARIANTS[v]);
  pos = load(variant, from.fen);
  let first = pos.fen();

  const root = el('div'); root.id = 'editor';
  const spare = el('div', 'ed-spare'), frame = el('div', 'ed-frame'), board = el('div', 'ed-board'), ranks = el('div', 'ed-ranks'), files = el('div', 'ed-files');
  const tools = el('div', 'ed-tools'), copy = el('div', 'ed-copy');
  frame.append(board, ranks, files); root.append(spare, frame, tools, copy);

  const select = (id: string, options: [string, string][]) => { const s = el('select') as HTMLSelectElement; s.id = id; for (const [v, t] of options) s.add(new Option(t, v)); return s; };
  const positions = select('ed-positions', [['', '- Board editor -'], ['start', 'Starting position'], ['clear', 'Clear board']]);
  positions.setAttribute('aria-label', 'Set the board');
  const turn = select('ed-turn', [['w', 'White to play'], ['b', 'Black to play']]); turn.setAttribute('aria-label', 'Side to move');
  const size = select('ed-size', SIZES.map(([v, t]) => [v, 'Frisian ' + t] as [string, string]));
  const meta = el('div', 'ed-meta'), variantLabel = el('label', '', 'Variant'); variantLabel.append(size); meta.append(turn, variantLabel);

  const fen = el('input') as HTMLInputElement; fen.id = 'ed-fen'; fen.type = 'text'; fen.spellcheck = false;
  const fenLabel = el('label', '', 'FEN'); fenLabel.append(fen); copy.append(fenLabel);
  const note = el('p', 'ed-note'); note.setAttribute('role', 'alert');

  const edited = (): Edited => ({ variant: pos.variant.key, fen: pos.fen(), orientation: orientation as 'white' | 'black', same: pos.variant.key === variant && pos.fen() === first });
  /** A line of the list of actions: an icon of the lidraughts font and the text. */
  const action = (id: string, icon: string, text: string, title: string, onclick: () => void) => {
    const b = button('ed-action', text, onclick); b.id = id; b.dataset.icon = icon; b.title = title; return b;
  };
  const clear = () => { pos = new Position(pos.variant, undefined, pos.turn); changed(); };
  const toAnalysis = action('ed-analyse', 'A', 'Analysis board', '', () => h.analyse(edited(), from));
  const toPlay = action('ed-play', 'U', 'Continue from here', 'Play the computer from this position', () => h.play(edited()));
  const toStudy = action('ed-study', '4', 'Study', 'Add this position to the study', () => h.study(edited()));
  const actions = el('div', 'ed-actions');
  actions.append(action('ed-clear', 'q', 'Clear board', '', clear),
    action('ed-flip', 'B', 'Flip board', '', () => { orientation = orientation === 'white' ? 'black' : 'white'; draw(); }),
    toAnalysis, toPlay, toStudy);
  tools.append(positions, meta, actions, note);

  // ---- the board ----
  const n = () => pos.geo.size;
  /** The square under a point of the window, 0 for a light square or outside the board. */
  const squareAt = (x: number, y: number): number => {
    const r = board.getBoundingClientRect(), s = n();
    let col = Math.floor((x - r.left) / r.width * s), row = Math.floor((y - r.top) / r.height * s);
    if (col < 0 || row < 0 || col >= s || row >= s) return 0;
    if (orientation === 'black') { col = s - 1 - col; row = s - 1 - row; }
    return (row + col) % 2 ? row * s / 2 + (col >> 1) + 1 : 0;
  };
  const picture = (c: Cell) => { const l = getLook(); return pieceImage(l, l.pieces, colorOf(c) === 'w', c === 'W' || c === 'B'); };

  function draw() {
    const l = getLook(), s = n(), big = !!BOARDS[l.board]; // the pictures of lidraughts have 10 x 10 squares; a larger board repeats the pattern
    board.style.backgroundImage = boardImage(l, l.board, big ? (s === 8 ? 8 : 10) : s);
    board.style.backgroundSize = big && s > 10 ? 1000 / s + '%' : '100%';
    board.textContent = ''; ranks.textContent = ''; files.textContent = '';
    /** The square shown in a row and column of the screen (a half turn keeps dark squares dark). */
    const shown = (row: number, col: number) => { if (orientation === 'black') { row = s - 1 - row; col = s - 1 - col; } return row * s / 2 + (col >> 1) + 1; };
    for (let sq = 1; sq <= pos.geo.squares; sq++) {
      let row = pos.geo.row[sq], col = pos.geo.col[sq];
      if (orientation === 'black') { row = s - 1 - row; col = s - 1 - col; }
      const at = `left:${100 * col / s}%;top:${100 * row / s}%;width:${100 / s}%;height:${100 / s}%`;
      const c = pos.board[sq];
      if (c) { const p = el('i'); p.style.cssText = at; p.style.backgroundImage = picture(c); p.dataset.sq = String(sq); p.dataset.piece = c; board.append(p); }
      if (l.coords === 1) { const t = el('span', '', String(sq)); t.style.cssText = at; board.append(t); }
    }
    // along the edge, as on lidraughts: the squares at the right of every other row and those of the bottom row
    if (l.coords === 2) for (let i = 0; i < s; i += 2) { ranks.append(el('b', '', String(shown(i, s - 1)))); files.append(el('b', '', String(shown(s - 1, i)))); }

    spare.textContent = '';
    for (const t of ['move', 'W', 'w', '', '', 'b', 'B', 'trash'] as (Tool | '')[]) {
      if (!t) { spare.append(el('span')); continue; }
      const b = button('ed-tool' + (t === tool ? ' on' : ''), '', () => { /* chosen on pointerdown, so that it can be dragged at once */ });
      b.title = NAMES[t]; b.setAttribute('aria-label', NAMES[t]); b.setAttribute('aria-pressed', String(t === tool)); b.dataset.tool = t;
      const face = el('i'); if (t !== 'move' && t !== 'trash') face.style.backgroundImage = picture(t as Cell); b.append(face);
      b.onpointerdown = e => { if (e.button) return; e.preventDefault(); choose(t); if (t !== 'move' && t !== 'trash') drag(e, t as Cell, 0); };
      b.onclick = () => choose(t); // the keyboard
      spare.append(b);
    }
    turn.value = pos.turn; size.value = pos.variant.key; positions.value = '';
    if (document.activeElement !== fen) fen.value = pos.fen();
    // a man on the row where it would have become a king, or no piece at all: the engines cannot take that
    const last = pos.board.some((x, sq) => (x === 'w' && pos.geo.row[sq] === 0) || (x === 'b' && pos.geo.row[sq] === s - 1));
    const broken = !pos.board.some(Boolean) ? 'There are no pieces.' : last ? 'A man on the last row would already be a king.' : '';
    const noGame = broken || fenProblem(pos.variant.key, pos.fen());
    note.textContent = broken || (noGame ? 'No game can be played from here: ' + noGame : '');
    toAnalysis.disabled = toStudy.disabled = !!broken; toPlay.disabled = !!noGame;
  }
  function changed() { tidy(pos); localStorage.setItem(key(pos.variant.key), pos.fen()); draw(); }
  function choose(t: Tool) {
    tool = t; board.dataset.tool = t;
    root.querySelectorAll<HTMLElement>('.ed-tool').forEach(b => { b.classList.toggle('on', b.dataset.tool === t); b.setAttribute('aria-pressed', String(b.dataset.tool === t)); });
  }
  /** A piece follows the mouse until it is let go. `home`: the square it was taken from, 0 for a spare piece. */
  function drag(e: PointerEvent, piece: Cell, home: number) {
    const ghost = el('div', 'ed-drag'), width = board.getBoundingClientRect().width / n(), x0 = e.clientX, y0 = e.clientY;
    ghost.style.backgroundImage = picture(piece); ghost.style.width = ghost.style.height = width + 'px';
    let moved = false;
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      if (!moved) { moved = true; document.body.append(ghost); if (home) board.querySelector<HTMLElement>(`i[data-sq="${home}"]`)?.classList.add('lifted'); }
      ghost.style.left = m.clientX - width / 2 + 'px'; ghost.style.top = m.clientY - width / 2 + 'px';
    };
    const up = (u: PointerEvent) => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      ghost.remove();
      if (!moved) return;
      const to = u.type === 'pointerup' ? squareAt(u.clientX, u.clientY) : 0, r = board.getBoundingClientRect();
      const off = u.type === 'pointerup' && (u.clientX < r.left || u.clientX >= r.right || u.clientY < r.top || u.clientY >= r.bottom);
      if (home && (to || off)) pos.board[home] = ''; // on a light square it goes back
      if (to) pos.board[to] = piece;
      changed();
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  }
  board.addEventListener('pointerdown', e => {
    e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.();
    const start = squareAt(e.clientX, e.clientY);
    if (tool === 'move' && e.button === 0) { if (start && pos.board[start]) drag(e, pos.board[start], start); return; }
    if (e.button !== 0 && e.button !== 2) return;
    // painting: place the chosen piece, or take away when it is there already (and with the right button)
    const put: Cell = e.button === 2 || tool === 'trash' || tool === 'move' || (start && pos.board[start] === tool) ? '' : tool as Cell;
    const paint = (sq: number) => { if (sq && pos.board[sq] !== put) { pos.board[sq] = put; changed(); } };
    paint(start);
    const move = (m: PointerEvent) => paint(squareAt(m.clientX, m.clientY));
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  });
  board.addEventListener('contextmenu', e => e.preventDefault());

  size.onchange = () => { pos = load(size.value as VariantKey, ''); draw(); };
  positions.onchange = () => { if (positions.value === 'start') { pos = Position.initial(pos.variant); changed(); } else if (positions.value === 'clear') clear(); };
  turn.onchange = () => { pos.turn = turn.value as Color; changed(); };
  fen.oninput = () => {
    const p = readFen(pos.variant.key, fen.value);
    fen.classList.toggle('bad', !p);
    if (p) { pos = p; changed(); }
  };
  fen.onfocus = () => fen.select(); // ready to be copied
  fen.onblur = () => { fen.classList.remove('bad'); fen.value = pos.fen(); };

  board.dataset.tool = tool;
  changed();
  document.body.append(root);
  window.addEventListener('ld-look', draw); // another board or piece set was chosen
  return { current: () => ({ variant: pos.variant.key as string, fen: pos.fen(), orientation }), unchanged: () => edited().same };
}
