import { Game, Node, Path } from './tree';
import { Position, VARIANTS, VariantKey } from './rules';
import { parsePdn, splitGames, writePdn } from './pdn';
import { BASE_VARIANT, OTHER_GAME, offered } from './edition';

export interface Chapter {
  id: string;
  name: string;
  game: Game;
  orientation: 'white' | 'black';
  description: string;
  path: Path; // position last viewed in this chapter
}

let idCounter = 0;
const newId = () => 'c' + Date.now().toString(36) + (idCounter++).toString(36);

export class Study {
  name = 'Untitled study';
  description = '';
  chapters: Chapter[] = [];
  current = 0;

  get chapter(): Chapter { return this.chapters[this.current]; }

  add(game: Game, name?: string, orientation: 'white' | 'black' = 'white', at?: number): Chapter {
    const ch: Chapter = { id: newId(), name: name || chapterName(game, this.chapters.length + 1), game, orientation, description: '', path: [] };
    if (at === undefined) this.chapters.push(ch); else this.chapters.splice(at, 0, ch);
    return ch;
  }
  addBlank(variant: VariantKey, name?: string): Chapter { return this.add(new Game(VARIANTS[variant]), name || 'Chapter ' + (this.chapters.length + 1)); }
  /** Every game that can be read becomes a chapter; `problems` says what was left out or not read to its end. */
  addFromPdn(text: string, problems: string[] = []): Chapter[] {
    const out: Chapter[] = [];
    for (const part of splitGames(text)) {
      let g: Game;
      try { g = parsePdn(part, problems); } catch (e: any) { problems.push('A game was left out: ' + (e && e.message || e)); continue; }
      const ch = this.add(g);
      ch.path = [];
      out.push(ch);
    }
    return out;
  }
  remove(i: number) {
    this.chapters.splice(i, 1);
    if (this.current >= this.chapters.length) this.current = this.chapters.length - 1;
    else if (i < this.current) this.current--;
  }
  move(i: number, delta: number): number {
    const j = i + delta;
    if (j < 0 || j >= this.chapters.length) return i;
    const [c] = this.chapters.splice(i, 1);
    this.chapters.splice(j, 0, c);
    if (this.current === i) this.current = j; else if (this.current === j) this.current = i;
    return j;
  }
  duplicate(i: number): Chapter {
    const src = this.chapters[i];
    const copy = deserializeGame(serializeGame(src.game));
    const ch = this.add(copy, src.name + ' (copy)', src.orientation, i + 1);
    ch.description = src.description; ch.path = src.path.slice();
    return ch;
  }
}

function chapterName(g: Game, n: number): string {
  const h = g.headers;
  if (h.White && h.Black && (h.White !== '?' || h.Black !== '?')) return h.White + ' – ' + h.Black;
  return 'Chapter ' + n;
}

// ---- file format (.lstudy, JSON) ----

interface JNode { san?: string; fen: string; comment?: string; nags?: number[]; shapes?: Node['shapes']; children?: JNode[] }

function serializeNode(n: Node): JNode {
  const j: JNode = { fen: n.fen };
  if (n.san) j.san = n.san;
  if (n.comment) j.comment = n.comment;
  if (n.nags.length) j.nags = n.nags;
  if (n.shapes && n.shapes.length) j.shapes = n.shapes;
  if (n.children.length) j.children = n.children.map(serializeNode);
  return j;
}

export function serializeGame(g: Game) {
  return { variant: g.variant.key, headers: g.headers, tree: serializeNode(g.root) };
}

export function deserializeGame(j: { variant: VariantKey; headers: Record<string, string>; tree: JNode }): Game {
  const variant = VARIANTS[j.variant];
  if (!variant) throw new Error('Unknown variant ' + j.variant);
  const g = new Game(variant);
  g.headers = j.headers || {};
  g.root = { san: '', fen: j.tree.fen, ply: 0, children: [], nags: [] };
  if (j.tree.comment) g.root.comment = j.tree.comment;
  if (j.tree.shapes) g.root.shapes = j.tree.shapes;
  const build = (parent: Node, jn: JNode) => {
    for (const jc of jn.children || []) {
      const pos = Position.fromFen(variant, parent.fen);
      const move = jc.san ? pos.findSan(jc.san) : undefined;
      if (!move) continue; // a corrupt move drops that branch instead of failing the whole file
      const node: Node = { san: pos.san(move), move, fen: jc.fen, ply: parent.ply + 1, children: [], nags: jc.nags || [] };
      if (jc.comment) node.comment = jc.comment;
      if (jc.shapes) node.shapes = jc.shapes;
      parent.children.push(node);
      build(node, jc);
    }
  };
  build(g.root, j.tree);
  return g;
}

export const STUDY_FORMAT = 'lidraughts-desktop-study';

export function studyToJson(s: Study): string {
  return JSON.stringify({
    format: STUDY_FORMAT, version: 1, name: s.name, description: s.description, current: s.current,
    chapters: s.chapters.map(c => ({ id: c.id, name: c.name, orientation: c.orientation, description: c.description, path: c.path, game: serializeGame(c.game) })),
  });
}

export function studyFromJson(text: string): Study {
  const j = JSON.parse(text);
  if (j.format !== STUDY_FORMAT) throw new Error('Not a study file');
  if (j.version > 1) throw new Error('This study was saved by a newer version');
  const s = new Study();
  s.name = j.name || 'Untitled study';
  s.description = j.description || '';
  for (const c of j.chapters || []) {
    const game = deserializeGame(c.game);
    if (!offered(game.variant.key)) throw new Error(OTHER_GAME);
    s.chapters.push({ id: c.id || newId(), name: c.name || 'Chapter', game, orientation: c.orientation === 'black' ? 'black' : 'white', description: c.description || '', path: Array.isArray(c.path) ? c.path : [] });
  }
  if (!s.chapters.length) s.addBlank(BASE_VARIANT);
  s.current = Math.min(Math.max(0, j.current | 0), s.chapters.length - 1);
  return s;
}

/** All chapters as one PDN file, with the study and chapter names as tags. */
export function studyToPdn(s: Study): string {
  return s.chapters.map(c => {
    c.game.headers['Event'] = c.game.headers['Event'] && c.game.headers['Event'] !== '?' ? c.game.headers['Event'] : s.name + ': ' + c.name;
    return writePdn(c.game);
  }).join('\n');
}
