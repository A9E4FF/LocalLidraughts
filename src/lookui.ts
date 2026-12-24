// Settings panel for the look of the app. It leaves the board in view; every choice shows at once.
import { Look, DEFAULT, BOARDS, FLAT, SETS, DRAWN, getLook, setLook, applyLook, boardImage, pieceImage } from './look';

let panel: HTMLElement | null = null;
const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/** `restart`: called when the panel closes after a change that needs a new board (coordinates). */
export function openLook(restart: () => void) {
  if (panel) return closeLook();
  const look = getLook(), before = look.coords + look.notation;
  panel = el('div'); panel.id = 'lookbox'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Appearance');
  const head = el('div', 'lhead'), x = el('button', 'lclose', '×'); x.title = 'Close'; x.setAttribute('aria-label', 'Close');
  head.append(el('h3', '', 'Appearance'), x);
  const body = el('div', 'lbody'); panel.append(head, body);
  const groups: (() => void)[] = [];
  const changed = () => { setLook(look); applyLook(look); groups.forEach(f => f()); };

  const choice = <K extends keyof Look>(title: string, key: K, options: [Look[K], string][], note = '') => {
    body.append(el('h4', '', title));
    const row = el('div', 'lrow'); row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', title); body.append(row);
    if (note) body.append(el('p', 'hint', note));
    options.forEach(([v, name]) => {
      const b = el('button', 'lopt', name); b.setAttribute('role', 'radio'); b.dataset.v = String(v); b.onclick = () => { look[key] = v; changed(); }; row.append(b);
      groups.push(() => b.setAttribute('aria-checked', String(look[key] === v)));
    });
  };
  /** A grid of pictures. `paint` draws one; it is called again when something it shows has changed. */
  const grid = (title: string, key: 'board' | 'pieces', names: [string, string][], paint: (box: HTMLElement, v: string) => void) => {
    const h = el('h4', '', title + ': '), now = el('span'); h.append(now); body.append(h);
    const g = el('div', 'lgrid ' + key); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', title); body.append(g);
    names.forEach(([v, name]) => {
      const b = el('button', 'lpic'), label = v === DEFAULT[key] ? name + ' (standard)' : name;
      b.title = label; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', label); b.dataset.v = v;
      b.onclick = () => { look[key] = v; changed(); }; g.append(b);
      groups.push(() => { const on = look[key] === v; b.setAttribute('aria-checked', String(on)); if (on) now.textContent = label; paint(b, v); });
    });
  };
  const colors = (key: 'boardColors' | 'pieceColors', use: 'board' | 'pieces', labels: [string, string]) => {
    const row = el('div', 'lrow lcolors'); row.append(el('span', '', 'Your own colours:'));
    labels.forEach((t, i) => {
      const lab = el('label', '', t + ' '), inp = el('input') as HTMLInputElement; inp.type = 'color'; inp.value = look[key][i];
      inp.oninput = () => { look[key] = look[key].map((c, j) => j === i ? inp.value : c) as [string, string]; look[use] = 'own'; changed(); };
      lab.append(inp); row.append(lab); groups.push(() => { inp.value = look[key][i]; });
    });
    body.append(row);
  };
  const pic = (b: HTMLElement, html: string, images: string[], key: string) => {
    if (b.dataset.key === key) return;
    b.dataset.key = key; b.innerHTML = html;
    [b, ...Array.from(b.querySelectorAll<HTMLElement>('i'))].forEach((e, i) => { e.style.backgroundImage = images[i] || ''; });
  };

  choice('Theme', 'theme', [['light', 'Light (standard)'], ['dark', 'Dark'], ['system', 'Same as Windows']]);
  grid('Board', 'board', [...Object.entries(BOARDS).map(([k, v]) => [k, v[0]]), ...Object.entries(FLAT).map(([k, v]) => [k, v[0]]), ['own', 'Your own colours']] as [string, string][],
    (b, v) => pic(b, '<i style="left:50%;top:0"></i><i style="left:0;top:50%"></i>',
      [boardImage(look, v, 8), pieceImage(look, look.pieces, false, false), pieceImage(look, look.pieces, true, false)], look.pieces + look.pieceColors + (v === 'own' ? look.boardColors : '')));
  colors('boardColors', 'board', ['light squares', 'dark squares']);
  grid('Pieces', 'pieces', [...Object.entries(SETS), ...Object.entries(DRAWN).map(([k, v]) => [k, v[0]]), ['own', 'Your own colours']] as [string, string][],
    (b, v) => pic(b, '<i style="left:25%;top:0"></i><i style="left:75%;top:0"></i><i style="left:0;top:50%"></i><i style="left:50%;top:50%"></i>',
      [boardImage(look, look.board, 8), pieceImage(look, v, false, false), pieceImage(look, v, false, true), pieceImage(look, v, true, false), pieceImage(look, v, true, true)], look.board + look.boardColors + (v === 'own' ? look.pieceColors : '')));
  colors('pieceColors', 'pieces', ['White', 'Black']);
  choice('Coordinates', 'coords', [[1, 'On every square (standard)'], [2, 'Along the edge'], [0, 'None']]);
  choice('Brazilian squares', 'notation', [['num', '1 to 32 (standard)'], ['alg', 'a1 to h8']], 'Coordinates and the names of the squares change when you close this window.');
  const foot = el('div', 'lfoot'), std = el('button', '', 'Standard look'), done = el('button', 'primary', 'Done'); foot.append(std, done); panel.append(foot);
  std.onclick = () => { Object.assign(look, JSON.parse(JSON.stringify(DEFAULT))); changed(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeLook(); } };
  document.addEventListener('keydown', key, true);
  close = () => { document.removeEventListener('keydown', key, true); panel!.remove(); panel = null; if (look.coords + look.notation !== before) restart(); };
  x.onclick = done.onclick = closeLook;
  groups.forEach(f => f());
  document.body.append(panel);
}
let close = () => {};
function closeLook() { close(); }

/** Follows Windows when that is chosen. */
export function watchSystemTheme() {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { const l = getLook(); if (l.theme === 'system') applyLook(l); });
}
