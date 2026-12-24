// Connection to lidraughts.org: import by URL, API token, recent games and studies.
declare const window: any;

export type LdTarget = { kind: 'game'; id: string } | { kind: 'study'; id: string; chapter?: string } | { kind: 'user'; name: string };

export function parseLdUrl(text: string): LdTarget | null {
  const t = text.trim();
  let m: RegExpMatchArray | null;
  if ((m = t.match(/lidraughts\.org\/study\/(\w{8})(?:\/(\w{8}))?/i))) return { kind: 'study', id: m[1], chapter: m[2] };
  if ((m = t.match(/lidraughts\.org\/@\/([\w-]+)/i))) return { kind: 'user', name: m[1] };
  if ((m = t.match(/lidraughts\.org\/(?:game\/export\/)?(\w{8})(?:\w{4})?(?:[/?#.]|$)/i)) && !/^(study|account|training|tournament|team|forum|blog|inbox|games|analysis|editor|variant|patron)$/i.test(m[1])) return { kind: 'game', id: m[1] };
  if (/^\w{8}(\w{4})?$/.test(t)) return { kind: 'game', id: t.slice(0, 8) };
  return null;
}

async function get(path: string, opts: any = {}): Promise<string> {
  const r = await window.api.ldFetch(path, opts);
  if (r.status === 200) return r.text;
  if (r.status === 404) throw new Error('Not found (404). Private studies need a signed-in session, which an API token cannot give.');
  if (r.status === 401 || r.status === 403) throw new Error('Not allowed (' + r.status + '). Check the token or whether the study is private.');
  if (r.status === 429) throw new Error('lidraughts asks to slow down (429). Try again in a minute.');
  throw new Error(r.status ? 'lidraughts answered ' + r.status : 'No connection: ' + r.text);
}
export const fetchGame = (id: string) => get('/game/export/' + id + '?clocks=0&literate=0', { accept: 'application/x-draughts-pdn', auth: true });
export const fetchStudy = (id: string, chapter?: string) => get('/study/' + id + (chapter ? '/' + chapter : '') + '.pdn', { auth: true });
export const fetchAccount = async () => JSON.parse(await get('/api/account', { auth: true, accept: 'application/json' }));
export const fetchUserGames = (name: string, max = 20) => get('/api/games/user/' + encodeURIComponent(name) + '?max=' + max + '&clocks=0&literate=0', { accept: 'application/x-draughts-pdn', auth: true });
export const fetchUserStudies = async (name: string) => JSON.parse(await get('/study/by/' + encodeURIComponent(name), { accept: 'application/vnd.lidraughts.v2+json', auth: true }));

export interface LdHandlers {
  splitGames(text: string): string[];
  importGames(pdns: string[], name: string, whole: boolean): void; // whole = a complete study
}

const tagOf = (pdn: string, k: string) => { const m = pdn.match(new RegExp('\\[' + k + '\\s+"([^"]*)"')); return m ? m[1] : ''; };

export function openLidraughts(h: LdHandlers) {
  let box = document.getElementById('ldbox');
  if (!box) { box = document.createElement('div'); box.id = 'ldbox'; document.body.appendChild(box); }
  box.style.display = 'flex';
  box.innerHTML = '<div class="box"><h3>Lidraughts</h3>' +
    '<div class="sec"><b>Import by URL</b><div class="row"><input id="ld-url" placeholder="https://lidraughts.org/abcd1234 or a study link" style="flex:1"><button id="ld-go" class="primary">Import</button></div></div>' +
    '<div class="sec"><b>Account</b><div id="ld-acc" class="hint"></div><div class="row"><input id="ld-token" type="password" placeholder="API token (optional)" style="flex:1"><button id="ld-save">Save token</button><button id="ld-newtok">Create token…</button></div>' +
    '<div class="hint">The token is stored encrypted on this PC and only sent to lidraughts.org. It lets the app show your account. A token cannot open private studies.</div></div>' +
    '<div class="sec"><div class="row"><input id="ld-user" placeholder="Username" style="width:180px"><button id="ld-games">Recent games</button><button id="ld-studies">Studies</button></div><div id="ld-list"></div></div>' +
    '<div class="row"><span id="ld-msg" class="hint" style="flex:1"></span><button id="ld-close">Close</button></div></div>';
  const $ = (id: string) => document.getElementById(id) as any;
  const msg = (t: string, bad = false) => { $('ld-msg').textContent = t; $('ld-msg').style.color = bad ? '#c33' : ''; };
  $('ld-close').onclick = () => { box!.style.display = 'none'; };
  const wrap = async (f: () => Promise<void>) => { msg('Working…'); try { await f(); } catch (e: any) { msg(e.message || String(e), true); } };

  const importGame = (id: string) => wrap(async () => {
    const pdn = await fetchGame(id); if (!/\S/.test(pdn)) throw new Error('Empty answer.');
    box!.style.display = 'none'; h.importGames([h.splitGames(pdn)[0] || pdn], '', false);
  });
  const importStudy = (id: string, chapter?: string) => wrap(async () => {
    const text = await fetchStudy(id, chapter); const parts = h.splitGames(text);
    if (!parts.length) throw new Error('Empty answer.');
    box!.style.display = 'none'; h.importGames(parts, tagOf(parts[0], 'Event').split(':')[0] || 'Lidraughts study', !chapter);
  });
  const listGames = (name: string) => wrap(async () => {
    const parts = h.splitGames(await fetchUserGames(name)); const list = $('ld-list'); list.innerHTML = '';
    if (!parts.length) { msg('No games found.'); return; }
    parts.forEach(p => {
      const d = document.createElement('div'); d.className = 'item';
      const site = tagOf(p, 'Site'), id = (site.match(/(\w{8})\w{0,4}$/) || [])[1];
      const sp = document.createElement('span'); sp.textContent = tagOf(p, 'White') + ' – ' + tagOf(p, 'Black') + '  ' + tagOf(p, 'Result') + '  ' + (tagOf(p, 'Date') || tagOf(p, 'UTCDate')) + '  ' + (tagOf(p, 'Variant') || ''); sp.style.flex = '1';
      const b = document.createElement('button'); b.textContent = 'Import'; b.onclick = () => { box!.style.display = 'none'; h.importGames([p], '', false); };
      d.appendChild(sp); if (id || true) d.appendChild(b); list.appendChild(d);
    });
    msg(parts.length + ' games');
  });
  const listStudies = (name: string) => wrap(async () => {
    const js = await fetchUserStudies(name); const rows = (js.paginator && js.paginator.currentPageResults) || [];
    const list = $('ld-list'); list.innerHTML = '';
    if (!rows.length) { msg('No public studies found.'); return; }
    rows.forEach((s: any) => {
      const d = document.createElement('div'); d.className = 'item';
      const sp = document.createElement('span'); sp.textContent = s.name + '  (' + (s.chapters ? s.chapters.length + '+ chapters' : '') + ')'; sp.style.flex = '1';
      const b = document.createElement('button'); b.textContent = 'Import'; b.onclick = () => importStudy(s.id);
      d.appendChild(sp); d.appendChild(b); list.appendChild(d);
    });
    msg(rows.length + ' studies');
  });

  $('ld-go').onclick = () => {
    const t = parseLdUrl($('ld-url').value);
    if (!t) { msg('That is not a lidraughts game or study link.', true); return; }
    if (t.kind === 'game') importGame(t.id); else if (t.kind === 'study') importStudy(t.id, t.chapter); else { $('ld-user').value = t.name; listGames(t.name); }
  };
  $('ld-url').onkeydown = (e: KeyboardEvent) => { if (e.key === 'Enter') $('ld-go').onclick(); };
  $('ld-newtok').onclick = () => window.api.ldTokenPage();
  const showAcc = () => wrap(async () => {
    if (!(await window.api.ldHasToken())) { $('ld-acc').textContent = 'Not signed in. Games and public studies work without a token.'; msg(''); return; }
    const a = await fetchAccount(); $('ld-acc').textContent = 'Signed in as ' + (a.username || a.id); if (!$('ld-user').value) $('ld-user').value = a.username || a.id; msg('');
  });
  $('ld-save').onclick = async () => { await window.api.ldSetToken($('ld-token').value.trim()); $('ld-token').value = ''; showAcc(); };
  $('ld-games').onclick = () => { const n = $('ld-user').value.trim(); if (n) listGames(n); else msg('Enter a username.', true); };
  $('ld-studies').onclick = () => { const n = $('ld-user').value.trim(); if (n) listStudies(n); else msg('Enter a username.', true); };
  showAcc();
}
