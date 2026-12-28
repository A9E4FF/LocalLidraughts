// Local stand-in for the lidraughts study server: the real study UI talks to this through the same
// socket messages and ajax calls it would send to the website.
import { Position, VARIANTS, Move } from '../core/rules';
import { Game, Node as GNode } from '../core/tree';
import { Study, Chapter } from '../core/study';
import { parsePdn, splitGames } from '../core/pdn';
import { startPly, toChar, k2, strip, GLYPHS, destsFor, captureChoices, idOf, nodeFor, analysisData } from './treejson';
import glyphsJson from './glyphs.json';

declare const window: any;
declare const $: any;

const ME = { id: 'me', name: 'You' };
const WHO = { u: 'me', s: '' };
const VARIANT_LIST = [{ key: 'standard', name: 'International' }, { key: 'brazilian', name: 'Brazilian' }, { key: 'frisian', name: 'Frisian' }, { key: 'frisian8', name: 'Frisian 8x8' }, { key: 'frisian12', name: 'Frisian 12x12' }, { key: 'frisian14', name: 'Frisian 14x14' }, { key: 'russian', name: 'Russian' }, { key: 'dameo', name: 'Dameo' }, { key: 'altai', name: 'Altai draughts' }, { key: 'turkish', name: 'Turkish draughts' }, { key: 'artamonov', name: 'Artamonov\u2019s checkers' }, { key: 'versusw', name: 'Frisian (White) vs International' }, { key: 'versusb', name: 'International vs Frisian (Black)' }];
const TAG_ORDER = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result', 'WhiteElo', 'BlackElo', 'Variant', 'GameType', 'FEN', 'SetUp'];

export class StudyServer {
  receive: (t: string, d: any) => void = () => {};
  onChange: () => void = () => {};
  pickMove: (p: Position, req: any) => Promise<Move | undefined | 'waiting'> = async (p, req) => captureChoices(p, req.orig, req.dest)[0];
  onProblems: (p: string[]) => void = () => {}; // sentences about imported games that could not be read to the end
  constructor(public study: Study) { this.sanitize(); }

  private sanitize() { if (!this.study.chapters.length) this.study.addBlank('standard'); }
  private defer(fn: () => void) { setTimeout(fn, 5); }
  private send(t: string, d: any) { this.defer(() => this.receive(t, d)); }

  chapter(id?: string): Chapter {
    const s = this.study;
    const c = id ? s.chapters.find(x => x.id === id) : undefined;
    if (c) return c;
    return s.chapters[Math.min(s.current, s.chapters.length - 1)];
  }
  variantKey(chId?: string) { return this.chapter(chId).game.variant.key; }

  // ---- paths: the UI uses two characters per move, the model child indices ----
  resolve(g: Game, path: string): number[] | null {
    const out: number[] = [];
    let n: GNode = g.root;
    for (let i = 0; i + 1 < path.length + 1 && i < path.length; i += 2) {
      const id = path.slice(i, i + 2);
      const parent = Position.fromFen(g.variant, n.fen);
      const idx = n.children.findIndex(c => {
        const m = c.move || parent.findSan(c.san);
        return !!m && idOf(parent, m) === id;
      });
      if (idx < 0) return null;
      out.push(idx); n = n.children[idx];
    }
    return out;
  }

  // ---- JSON the UI expects ----
  tags(c: Chapter): [string, string][] {
    const h = c.game.headers, keys = Object.keys(h);
    keys.sort((a, b) => (TAG_ORDER.indexOf(a) < 0 ? 99 : TAG_ORDER.indexOf(a)) - (TAG_ORDER.indexOf(b) < 0 ? 99 : TAG_ORDER.indexOf(b)));
    return keys.filter(k => k !== 'Variant' && k !== 'GameType' && k !== 'SetUp' && k !== 'FEN').map(k => [k, h[k]] as [string, string]);
  }
  studyJson(c: Chapter) {
    const s = this.study, v = c.game.variant;
    const o: any = {
      id: 'local', name: s.name, members: { me: { user: ME, role: 'w' } }, position: { chapterId: c.id, path: '' }, ownerId: ME.id,
      settings: { computer: 'everyone', explorer: 'everyone', cloneable: 'nobody', chat: 'nobody', sticky: false, description: true },
      visibility: 'private', createdAt: Date.now(), from: 'scratch', likes: 0, liked: false,
      features: { cloneable: false, chat: false, sticky: false, description: true },
      chapters: s.chapters.map(x => ({ id: x.id, name: x.name })),
      chapter: {
        id: c.id, ownerId: ME.id, name: c.name,
        setup: { variant: { key: v.key, name: VARIANT_LIST.find(x => x.key === v.key)!.name }, orientation: c.orientation, fromFen: c.game.startFen !== Position.initial(v).fen() ? c.game.startFen : undefined },
        tags: this.tags(c), features: { computer: true, explorer: true },
      },
      secondsSinceUpdate: 0,
    };
    if (c.description) o.chapter.description = c.description;
    if (s.description) o.description = s.description;
    return o;
  }
  analysis(c: Chapter) {
    return analysisData(c.game, c.orientation, 'synthetic');
  }
  reloadJson(chId?: string) {
    const c = this.chapter(chId);
    this.study.current = this.study.chapters.indexOf(c);
    return { study: this.studyJson(c), analysis: this.analysis(c) };
  }

  // ---- socket messages from the UI ----
  async handle(type: string, req: any) {
    const s = this.study;
    const pos = (): { c: Chapter; p: number[] } | null => {
      const c = this.chapter(req.ch); const p = this.resolve(c.game, req.path || '');
      return p ? { c, p } : null;
    };
    switch (type) {
      case 'anaMove': {
        const c = this.chapter(req.ch), g = c.game;
        const pp = this.resolve(g, req.path || '');
        const parent = pp ? Position.fromFen(g.variant, g.nodeAt(pp).fen) : Position.fromFen(g.variant, strip(req.fen));
        const m = await this.pickMove(parent, req);
        if (m === 'waiting') return;
        if (!m) return this.send('stepFailure', {});
        const node = nodeFor(parent, m, (req.path || '').length / 2 + 1 + startPly(g.startFen));
        this.send('node', { node, path: req.path, ch: req.ch });
        if (pp && req.write !== false) { g.addMove(pp, m); this.changed(); }
        return;
      }
      case 'anaDests': {
        const c = this.chapter(req.ch);
        const p = Position.fromFen(c.game.variant, strip(req.fen)), d = destsFor(p);
        return this.send('dests', { dests: d.dests, destsUci: d.destsUci, path: req.path, ch: req.ch });
      }
      case 'setPath': { const c = this.chapter(req.ch); const p = this.resolve(c.game, req.path || ''); if (p) c.path = p; return; }
      case 'deleteNode': {
        const x = pos(); if (!x || !x.p.length) return;
        x.c.game.deleteAt(x.p); this.changed(); return;
      }
      case 'promote': {
        const x = pos(); if (!x) return;
        const g = x.c.game, p = x.p;
        if (req.toMainline) g.promote(p);
        else for (let d = p.length - 1; d >= 0; d--) if (p[d] > 0) {
          const par = g.nodeAt(p.slice(0, d)), ch = par.children;
          [ch[p[d] - 1], ch[p[d]]] = [ch[p[d]], ch[p[d] - 1]]; break;
        }
        this.changed(); return;
      }
      case 'shapes': {
        const x = pos(); if (!x) return;
        const n = x.c.game.nodeAt(x.p);
        n.shapes = (req.shapes || []).map((sh: any) => ({ orig: sh.orig, dest: sh.dest, brush: sh.brush }));
        this.changed(); return;
      }
      case 'setComment': {
        const x = pos(); if (!x) return;
        const text = String(req.text || '').trim(), n = x.c.game.nodeAt(x.p);
        if (!text) { n.comment = ''; return this.send('deleteComment', { p: { chapterId: x.c.id, path: req.path }, id: 'c1', w: WHO }); }
        n.comment = text;
        this.changed();
        return this.send('setComment', { p: { chapterId: x.c.id, path: req.path }, c: { id: 'c1', by: ME, text }, w: WHO });
      }
      case 'deleteComment': {
        const x = pos(); if (!x) return;
        x.c.game.nodeAt(x.p).comment = ''; this.changed();
        return this.send('deleteComment', { p: { chapterId: x.c.id, path: req.path }, id: req.id, w: WHO });
      }
      case 'toggleGlyph': {
        const x = pos(); if (!x) return;
        const n = x.c.game.nodeAt(x.p), id = req.id as number;
        const isMove = id >= 1 && id <= 7 || id === 22, grp = (g: number) => (g >= 1 && g <= 7 || g === 22 ? 'move' : g >= 10 && g <= 21 ? 'pos' : 'obs');
        if (n.nags.includes(id)) n.nags = n.nags.filter(g => g !== id);
        else { n.nags = n.nags.filter(g => grp(g) !== grp(id)); n.nags.push(id); }
        void isMove;
        this.changed();
        return this.send('glyphs', { p: { chapterId: x.c.id, path: req.path }, g: this.glyphObjs(n.nags), w: WHO });
      }
      case 'setTag': {
        const c = this.chapter(req.chapterId || req.ch);
        const name = String(req.name || ''); if (!name) return;
        if (req.value === '' || req.value === undefined) delete c.game.headers[name]; else c.game.headers[name] = String(req.value);
        this.changed();
        return this.send('setTags', { chapterId: c.id, tags: this.tags(c), w: WHO });
      }
      case 'addChapter': {
        const c = this.addFromData(req);
        if (!c) return;
        this.changed();
        return this.send('addChapter', { p: { chapterId: c.id, path: '' }, w: WHO, s: false });
      }
      case 'setChapter': { const c = this.chapter(req); s.current = s.chapters.indexOf(c); return this.send('changeChapter', { p: { chapterId: c.id, path: '' }, w: WHO }); }
      case 'editChapter': {
        const c = this.chapter(req.id);
        if (req.name) c.name = String(req.name);
        if (req.orientation === 'white' || req.orientation === 'black') c.orientation = req.orientation;
        this.changed();
        return this.send('updateChapter', { chapterId: c.id, w: WHO });
      }
      case 'descChapter': { const c = this.chapter(req.id); c.description = String(req.desc || ''); this.changed(); return; }
      case 'descStudy': { s.description = String(req.desc || req || ''); this.changed(); return; }
      case 'deleteChapter': {
        const i = s.chapters.findIndex(x => x.id === req);
        if (i >= 0) { s.remove(i); this.sanitize(); this.changed(); }
        return this.send('reload', null);
      }
      case 'clearAnnotations': {
        const c = this.chapter(req);
        const clear = (n: GNode) => { n.comment = ''; n.nags = []; n.shapes = []; n.children.forEach(clear); };
        clear(c.game.root); this.changed();
        return this.send('reload', null);
      }
      case 'sortChapters': {
        const ids: string[] = req || [];
        const cur = this.chapter();
        s.chapters = ids.map(id => s.chapters.find(c => c.id === id)!).filter(Boolean).concat(s.chapters.filter(c => ids.indexOf(c.id) < 0));
        s.current = s.chapters.indexOf(cur); this.changed();
        return this.send('chapters', s.chapters.map(c => ({ id: c.id, name: c.name })));
      }
      case 'editStudy': { if (req && req.name) s.name = String(req.name); this.changed(); return this.send('reload', null); }
      default: return; // members, invites, likes, chat, explorer games, server analysis: not used offline
    }
  }

  glyphObjs(nags: number[]) {
    const all: any[] = ([] as any[]).concat(glyphsJson.move, glyphsJson.position, glyphsJson.observation);
    return nags.map(id => all.find(g => g.id === id)).filter(Boolean);
  }

  addFromData(d: any): Chapter | undefined {
    const s = this.study;
    const vkey = (VARIANTS as any)[d.variant] ? d.variant : (this.chapter().game.variant.key);
    const orientation: 'white' | 'black' = d.orientation === 'black' ? 'black' : 'white';
    let game: Game;
    if (d.pdn) {
      const parts = splitGames(String(d.pdn));
      const problems: string[] = [];
      game = parsePdn(parts[0] || String(d.pdn), problems);
      if (problems.length) this.onProblems(problems);
    } else if (d.fen) {
      try { game = new Game((VARIANTS as any)[vkey], strip(String(d.fen))); } catch { game = new Game((VARIANTS as any)[vkey]); }
    } else if (d.game) {
      this.send('validationError', { error: 'Importing a game from a lidraughts URL is not available yet.' });
      return;
    } else game = new Game((VARIANTS as any)[vkey]);
    const ch = s.add(game, String(d.name || '').trim() || undefined, orientation);
    ch.path = [];
    return ch;
  }

  // ---- ajax the UI makes ----
  ajax(o: any): any {
    const url: string = (o.url || '').split('?')[0], method = (o.method || o.type || 'GET').toUpperCase();
    const ok = (data: any) => { const d = $.Deferred(); setTimeout(() => d.resolve(data), 5); return d.promise(); };
    let m: RegExpMatchArray | null;
    if (url === '/variant') return ok(VARIANT_LIST);
    if (url.indexOf('glyphs.json') >= 0) return ok(glyphsJson);
    if ((m = url.match(/^\/study\/local\/import-pdn$/)) && method === 'POST') {
      const d = o.data || {};
      const parts = splitGames(String(d.pdn || ''));
      let first: Chapter | undefined;
      const problems: string[] = [];
      parts.forEach(t => {
        let g: Game;
        try { g = parsePdn(t, problems); } catch (e: any) { problems.push('A game was left out: ' + (e && e.message || e)); return; }
        const c = this.study.add(g, parts.length === 1 && d.name ? String(d.name) : undefined, d.orientation === 'black' ? 'black' : 'white');
        if (!first) first = c;
      });
      this.changed();
      if (problems.length) this.onProblems(problems);
      if (first) this.send('addChapter', { p: { chapterId: first.id, path: '' }, w: WHO, s: false });
      return ok({});
    }
    if ((m = url.match(/^\/study\/local\/([^/]+)\/meta$/))) {
      const c = this.chapter(m[1]);
      return ok({ id: c.id, name: c.name, orientation: c.orientation, description: c.description || undefined });
    }
    if ((m = url.match(/^\/study\/local(?:\/([^/]+))?$/)) || (m = url.match(/^\/practice\/load\/local(?:\/([^/]+))?$/))) return ok(this.reloadJson(m[1]));
    return undefined;
  }

  private timer: any = null;
  private changed() { clearTimeout(this.timer); this.timer = setTimeout(() => this.onChange(), 400); }
}
