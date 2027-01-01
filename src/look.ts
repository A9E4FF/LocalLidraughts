// The look of the app: light or dark theme, board, pieces, coordinates. Choices are kept in localStorage (ld.look).
// This file is used twice: look_start.ts applies the look before the page is drawn, lookui.ts is the settings panel.

export interface Look {
  theme: 'light' | 'dark' | 'system';
  board: string;
  pieces: string;
  coords: 0 | 1 | 2;        // 0 none, 1 on every square, 2 along the edge
  notation: 'num' | 'alg';  // Brazilian only: 1-32 or a1-h8
  boardColors: [string, string];  // own board: light and dark squares
  pieceColors: [string, string];  // own pieces: white and black
}
export const DEFAULT: Look = {
  theme: 'light', board: 'maple', pieces: 'wide_crown', coords: 1, notation: 'num',
  boardColors: ['#e8dcc0', '#7a8b6f'], pieceColors: ['#f4ecd8', '#8c2f2a'],
};

type Pair = [string, string];
/** Boards that come from lidraughts: name on screen and image. */
export const BOARDS: Record<string, [string, string]> = {
  maple: ['Maple', 'maple_*.jpg'], wood: ['Wood', 'wood-1024_*.jpg'], wood2: ['Wood 2', 'wood2_*.jpg'], wood3: ['Wood 3', 'wood3_*.jpg'],
  leather: ['Leather', 'leather-1024_*.jpg'], canvas: ['Canvas', 'canvas2-1024_*.jpg'], marble: ['Marble', 'marble_*.jpg'], metal: ['Metal', 'metal-1024_*.jpg'],
  grey: ['Grey', 'grey_*.jpg'], olive: ['Olive', 'olive_*.jpg'], blue2: ['Blue 2', 'blue2_*.jpg'], blue3: ['Blue 3', 'blue3_*.jpg'],
  blue: ['Blue', 'svg/blue_*.svg'], brown: ['Brown', 'svg/brown_*.svg'], brown2: ['Brown 2', 'svg/brown2_*.svg'], green: ['Green', 'svg/green_*.svg'],
  match: ['Match', 'svg/match_*.svg'], ic: ['IC', 'svg/ic_*.svg'], purple: ['Purple', 'svg/purple_*.svg'],
};
/** Two-colour boards from Soberana (GPL-3.0, github.com/JefteHub/soberana). */
export const FLAT: Record<string, [string, string, string]> = {
  s_green: ['Meadow', '#EBECD0', '#739552'], s_lime: ['Lime', '#FFFDE0', '#8AAE5F'], s_moss: ['Moss', '#8DAF8C', '#5E8662'], s_olive: ['Pale olive', '#EEEEE6', '#AEB47E'],
  s_steel: ['Steel', '#9DB4CC', '#6D8BA8'], s_blue: ['Sky', '#D9E4EE', '#5B87B5'], s_lavender: ['Lavender', '#DCDEF0', '#8F95C4'], s_violet: ['Violet', '#C3A9D6', '#8452A3'],
  s_graphite: ['Graphite', '#B9BDC2', '#6B727A'], s_ash: ['Ash', '#C8C8C8', '#8E8E8E'], s_stone: ['Stone', '#CFCABA', '#8F8A78'], s_sand: ['Sand', '#F2DDB8', '#C28A63'],
  s_walnut: ['Walnut', '#C9A66B', '#8A6A3B'], s_chestnut: ['Chestnut', '#E6CC9A', '#7A4E2A'], s_honey: ['Honey', '#E8B66A', '#B4652E'], s_gold: ['Gold', '#E9E3D2', '#C9952B'],
  s_terracotta: ['Terracotta', '#EDEBE4', '#C7743E'],
  // made for this app: calm in the dark theme
  d_night: ['Night', '#7F8794', '#474E5B'], d_forest: ['Forest', '#8A9A83', '#46583F'], d_cocoa: ['Cocoa', '#A08C78', '#5C483A'],
};
/** Piece sets that come from lidraughts. */
export const SETS: Record<string, string> = {
  wide_crown: 'Wide with crown', wide: 'Wide', narrow: 'Narrow', narrow_edge: 'Narrow with edge', fabirovsky: 'Fabirovsky', frisianovsky: 'Frisianovsky',
  phin: 'Phin', ringed: 'Ringed', basic: 'Basic', flat: 'Flat', eightbit: 'Eight-bit',
};

const CROWN = 'M-19 11h38l3-22-12 9-9-15-9 15-12-9z';
const ring = (y: number, w: number, c: string) => `<circle r="11" cy="${y}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
type Draw = (white: boolean, king: boolean) => string;
/** Darker (k < 0) or lighter (k > 0) version of a #rrggbb colour. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16), to = k < 0 ? 0 : 255, a = Math.abs(k);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (to - v) * a).toString(16).padStart(2, '0')).join('');
}
const isLight = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11 > 140; };
/** A turned disc: rounded edge, two grooves, a crown on the king. */
const turned = (colors: Pair): Draw => (white, king) => {
  const c = colors[white ? 0 : 1], mark = isLight(c) ? shade(c, -.72) : shade(c, .78);
  return `<defs><radialGradient id="g" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="${shade(c, .22)}"/><stop offset=".6" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, -.38)}"/></radialGradient></defs>` +
    `<circle r="41" fill="url(#g)" stroke="${shade(c, -.62)}" stroke-width="2.5"/><circle r="32" fill="none" stroke="${shade(c, -.3)}" stroke-width="2.5"/><circle r="30" fill="none" stroke="${shade(c, .3)}" stroke-width="1.2"/>` +
    (king ? `<path d="${CROWN}" transform="scale(1.05)" fill="${mark}"/>` : `<circle r="17" fill="none" stroke="${shade(c, -.3)}" stroke-width="2.2"/><circle r="15.3" fill="none" stroke="${shade(c, .3)}" stroke-width="1"/>`);
};
const bw = (white: boolean): Pair => white ? ['#fff', '#000'] : ['#000', '#fff'];
/** Sets drawn by this app. The s_ sets are Soberana's (GPL-3.0, github.com/JefteHub/soberana). */
export const DRAWN: Record<string, [string, Draw]> = {
  s_crown: ['Discs with crown', (w, k) => { const [f, d] = bw(w); return `<circle r="39" fill="${f}"/>` + (k ? `<path d="${CROWN}" fill="${d}"/>` : ''); }],
  s_rim: ['Rimmed', (w, k) => { const [f, d] = bw(w); return `<circle r="39" fill="${f}"/><circle r="29" fill="none" stroke="${w ? '#c9ced4' : '#3a3d42'}" stroke-width="3"/>` + (k ? ring(0, 10, d) : ''); }],
  s_relief: ['Raised', (w, k) => `<circle r="39" fill="${w ? '#b9bec5' : '#000'}"/><circle r="36" cy="-3" fill="${w ? '#fff' : '#2a2c30'}"/>` + (k ? ring(-3, 10, bw(w)[1]) : '')],
  s_polished: ['Polished', (w, k) => `<circle r="39" fill="${w ? '#d6d9de' : '#000'}"/><circle r="33" fill="${w ? '#fff' : '#26282c'}"/><ellipse cx="-11" cy="-15" rx="13" ry="7" fill="#fff" opacity="${w ? .9 : .28}"/>` + (k ? ring(0, 9, bw(w)[1]) : '')],
  s_side: ['Stacked', (w, k) => {
    const [c, b] = w ? ['#fff', '#6b7078'] : ['#26282c', '#8a9099'];
    const disc = (y: number) => `<path d="M-37 ${y - 9}v18a37 16 0 0 0 74 0v-18" fill="${c}" stroke="${b}" stroke-width="2.5"/><ellipse cy="${y - 9}" rx="37" ry="16" fill="${c}" stroke="${b}" stroke-width="2.5"/>`;
    return k ? disc(13) + disc(-9) : disc(4);
  }],
  s_wood: ['Wooden', (w, k) => {
    const [c, g, m] = w ? ['#ecd9b2', '#c9ad7c', '#6b3a1f'] : ['#6b3a1f', '#4b2814', '#ecd9b2'];
    return `<circle r="39" fill="${c}"/><circle r="30" fill="none" stroke="${g}" stroke-width="3"/>` + (k ? `<path d="M-17 10h34l3-20-11 8-8-13-8 13-11-8z" fill="${m}"/>` : '');
  }],
  t_wood: ['Turned wood', turned(['#e9c98f', '#6a3c1e'])],
  t_bw: ['Turned black and white', turned(['#f1f1ee', '#34373c'])],
  t_red: ['Red and ivory', turned(['#f4ead2', '#b32a22'])],
  t_blue: ['Blue and white', turned(['#f3f5f8', '#2b5aa6'])],
  t_green: ['Green and cream', turned(['#f3ecd0', '#2f6b45'])],
};

export function getLook(): Look {
  let l: any = {};
  try { l = JSON.parse(localStorage.getItem('ld.look') || '{}') || {}; } catch { /* unreadable: the usual look */ }
  const out: Look = { ...DEFAULT, ...l };
  if (!BOARDS[out.board] && !FLAT[out.board] && out.board !== 'own') out.board = DEFAULT.board;
  if (!SETS[out.pieces] && !DRAWN[out.pieces] && out.pieces !== 'own') out.pieces = DEFAULT.pieces;
  const colors = (v: any, d: Pair): Pair => Array.isArray(v) && v.length === 2 && v.every(x => /^#[0-9a-f]{6}$/i.test(x)) ? v as Pair : d;
  out.boardColors = colors(out.boardColors, DEFAULT.boardColors); out.pieceColors = colors(out.pieceColors, DEFAULT.pieceColors);
  if (!['light', 'dark', 'system'].includes(out.theme)) out.theme = 'light';
  if (![0, 1, 2].includes(out.coords)) out.coords = 1;
  return out;
}
export const setLook = (l: Look) => localStorage.setItem('ld.look', JSON.stringify(l));
export const isDark = (l: Look) => l.theme === 'dark' || (l.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
/** CSS image of a board with n x n squares; the top left square is a light one. `base`: folder of the images as seen from the page. */
export function boardImage(l: Look, board: string, n: number): string {
  if (BOARDS[board]) return `url("${new URL('images/board/' + BOARDS[board][1].replace('*', n === 8 ? '64' : '100'), document.baseURI).href}")`;
  const [light, dark] = board === 'own' ? l.boardColors : FLAT[board].slice(1);
  let d = ''; for (let y = 0; y < n; y++) for (let x = 1 - (y % 2); x < n; x += 2) d += `M${x} ${y}h1v1h-1z`;
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="${light}" d="M0 0h${n}v${n}H0z"/><path fill="${dark}" d="${d}"/></svg>`);
}
/** CSS image of one piece. */
export function pieceImage(l: Look, set: string, white: boolean, king: boolean): string {
  if (SETS[set]) return `url("${new URL(`piece/${set}/${white ? 'w' : 'b'}${king ? 'K' : 'M'}.${set === 'flat' ? 'png' : 'svg'}`, document.baseURI).href}")`;
  const draw = set === 'own' ? turned(l.pieceColors) : DRAWN[set][1];
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">${draw(white, king)}</svg>`);
}

/** Altai draughts: the biy looks like the king of the chosen set, the batyr is its man with a star. */
const GOLD = 'fill="#ffc62e" stroke="#4a3200" stroke-width="2.5" stroke-linejoin="round"';
const STAR = 'M' + Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 10.5 : 25, a = Math.PI * i / 5; return (r * Math.sin(a)).toFixed(1) + ' ' + (-r * Math.cos(a)).toFixed(1); }).join('L') + 'z';
const sign = (body: string) => svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">${body}</svg>`);
const BATYR = sign(`<path d="${STAR}" ${GOLD}/>`);

const themed = () => localStorage.getItem('ld.mode') === 'play' ? ['site', 'round', 'nag-circle'] : ['site', 'analyse', 'analyse.study', 'nag-circle'];
export const themedHref = (name: string, dark: boolean) => `css/${name}${dark ? '.dark' : ''}.css`;
/** The style sheets of the chosen theme, for document.write in the page head. */
export const themeLinks = (dark: boolean) => themed().map(n => `<link rel="stylesheet" data-themed="${n}" href="${themedHref(n, dark)}">`).join('');

/** Board and pieces as a style sheet. The usual board and pieces need none, except in Altai draughts: they come from site.css and wide_crown.css. */
function lookCss(l: Look): string {
  let css = '';
  if (l.board !== DEFAULT.board) for (const [c, n] of [['is100', 10], ['is64', 8]] as [string, 8 | 10][])
    css += `body.maple .is2d .${c} cg-board, body.maple .is2d.${c} cg-board { background-image: ${boardImage(l, l.board, n)}; }\n`;
  if (l.pieces !== DEFAULT.pieces) for (const w of [true, false]) for (const k of [false, true])
    css += `body .is2d .${k ? 'king' : 'man'}.${w ? 'white' : 'black'} { background-image: ${pieceImage(l, l.pieces, w, k)}; }\n`;
  // 12x12 and 14x14: the picture of 10x10 is repeated beyond its edge, where its pattern goes on
  for (const n of [12, 14]) css += `body .is2d .is${n * n} cg-board, body .is2d.is${n * n} cg-board { background-image: ${boardImage(l, l.board, 10)}; background-size: ${1000 / n}%; }\n`;
  // Altai draughts: the 8x8 picture goes on over a board of 7x14, css/desktop.css cuts out its shape
  css += `body .isaltai cg-container::before { background-image: ${boardImage(l, l.board, 8)}; }\n`;
  for (const w of [true, false]) {
    const c = w ? 'white' : 'black';
    css += `body .isaltai .king.${c} { background-image: ${BATYR}, ${pieceImage(l, l.pieces, w, false)}; }\nbody .isaltai .biy.${c} { background-image: ${pieceImage(l, l.pieces, w, true)}; }\n`;
  }
  return css;
}
/** Applies board, pieces and theme to the page as it is. */
export function applyLook(l: Look) {
  const dark = isDark(l), root = document.documentElement;
  root.classList.toggle('dark', dark); root.classList.toggle('light', !dark);
  if (document.body) { document.body.classList.toggle('dark', dark); document.body.classList.toggle('light', !dark); }
  document.querySelectorAll<HTMLLinkElement>('link[data-themed]').forEach(old => {
    const href = themedHref(old.dataset.themed!, dark);
    if (old.getAttribute('href') === href) return;
    const link = old.cloneNode() as HTMLLinkElement; link.href = href; old.removeAttribute('data-themed');
    link.onload = link.onerror = () => old.remove(); // the old sheet stays until the new one is there
    old.after(link);
  });
  let st = document.getElementById('ld-look') as HTMLStyleElement;
  if (!st) { st = document.createElement('style'); st.id = 'ld-look'; document.head.appendChild(st); }
  st.textContent = lookCss(l);
  window.dispatchEvent(new Event('ld-look'));
}
