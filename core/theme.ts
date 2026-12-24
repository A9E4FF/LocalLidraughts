// Light/dark theme, board and piece set, applied through CSS variables. Choices persist in localStorage.
const BOARDS: Record<string, string> = {
  maple: 'maple', wood3: 'wood3', wood2: 'wood2', wood: 'wood-1024', blue3: 'blue3', blue2: 'blue2', grey: 'grey', marble: 'marble',
  olive: 'olive', canvas: 'canvas2-1024', leather: 'leather-1024', metal: 'metal-1024',
  brown: 'brown', brown2: 'brown2', blue: 'blue', green: 'green', ic: 'ic', match: 'match', purple: 'purple',
};
const SVG_BOARDS = ['brown', 'brown2', 'blue', 'green', 'ic', 'match', 'purple'];
const PIECES = ['wide_crown', 'wide', 'narrow_edge', 'narrow', 'fabirovsky', 'phin', 'ringed', 'basic', 'frisianovsky', 'eightbit'];

export function initTheme() {
  const root = document.documentElement;
  const get = (k: string, d: string) => localStorage.getItem(k) || d;
  const apply = () => {
    const dark = get('dark', '0') === '1', board = get('board', 'maple'), pieces = get('pieces', 'wide_crown');
    root.dataset.theme = dark ? 'dark' : 'light';
    const ext = SVG_BOARDS.indexOf(board) >= 0 ? 'svg' : 'jpg', f = BOARDS[board] || 'maple';
    root.style.setProperty('--board-100', `url(board/${f}_100.${ext})`);
    root.style.setProperty('--board-64', `url(board/${f}_64.${ext})`);
    for (const p of ['wM', 'wK', 'bM', 'bK']) root.style.setProperty('--' + p, `url(piece/${pieces}/${p}.svg)`);
    document.getElementById('themebtn')!.classList.toggle('on', dark);
  };
  const fill = (id: string, names: string[], key: string, d: string) => {
    const sel = document.getElementById(id) as HTMLSelectElement;
    names.forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = n.replace(/_/g, ' '); sel.appendChild(o); });
    sel.value = get(key, d);
    sel.addEventListener('change', () => { localStorage.setItem(key, sel.value); apply(); });
  };
  fill('boardsel', Object.keys(BOARDS), 'board', 'maple');
  fill('piecesel', PIECES, 'pieces', 'wide_crown');
  document.getElementById('themebtn')!.addEventListener('click', () => { localStorage.setItem('dark', get('dark', '0') === '1' ? '0' : '1'); apply(); });
  const panel = document.getElementById('settings')!, btn = document.getElementById('settingsbtn')!;
  btn.addEventListener('click', e => { e.stopPropagation(); panel.style.display = panel.style.display === 'none' ? '' : 'none'; });
  document.addEventListener('click', e => { if (!panel.contains(e.target as Node)) panel.style.display = 'none'; });
  apply();
}
