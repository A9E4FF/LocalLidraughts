import { Position, Variant, Move } from './rules';

export interface Node {
  san: string; // '' for the root
  move?: Move;
  fen: string; // position after this node, lidraughts style FEN
  ply: number;
  children: Node[]; // children[0] is the main continuation
  comment?: string;
  nags: number[];
  shapes?: Shape[]; // arrows and circles drawn by the user
}

export interface Shape { orig: string; dest?: string; brush: string }

export type Path = number[]; // child indices from the root

export class Game {
  headers: Record<string, string> = {};
  root: Node;
  constructor(public variant: Variant, startFen?: string) {
    const pos = startFen ? Position.fromFen(variant, startFen) : Position.initial(variant);
    this.root = { san: '', fen: pos.fen(), ply: 0, children: [], nags: [] };
  }
  get startFen(): string { return this.root.fen; }
  nodeAt(path: Path): Node {
    let n = this.root;
    for (const i of path) { if (!n.children[i]) break; n = n.children[i]; }
    return n;
  }
  nodesAlong(path: Path): Node[] {
    const out = [this.root];
    for (const i of path) { const n = out[out.length - 1].children[i]; if (!n) break; out.push(n); }
    return out;
  }
  position(path: Path): Position { return Position.fromFen(this.variant, this.nodeAt(path).fen); }

  /** Play `move` from `path`; returns the path of the resulting node (reusing an identical child). */
  addMove(path: Path, move: Move): Path {
    const parent = this.nodeAt(path), pos = Position.fromFen(this.variant, parent.fen);
    const san = pos.san(move);
    const key = pos.moveKey(move); // the same pieces taken another way round is the same move
    const existing = parent.children.findIndex(c => c.san === san || (!!c.move && pos.moveKey(c.move) === key));
    if (existing >= 0) return path.concat(existing);
    const next = pos.play(move);
    parent.children.push({ san, move, fen: next.fen(), ply: parent.ply + 1, children: [], nags: [] });
    return path.concat(parent.children.length - 1);
  }
  deleteAt(path: Path): Path {
    if (!path.length) return path;
    const parent = this.nodeAt(path.slice(0, -1));
    parent.children.splice(path[path.length - 1], 1);
    return path.slice(0, -1);
  }
  /** Make the variation containing `path` the main line at its branching point. */
  promote(path: Path): Path {
    const out = path.slice();
    for (let d = out.length - 1; d >= 0; d--) {
      if (out[d] > 0) {
        const parent = this.nodeAt(out.slice(0, d)), [n] = parent.children.splice(out[d], 1);
        parent.children.unshift(n);
        out[d] = 0;
        return out;
      }
    }
    return out;
  }
  mainline(): Path {
    const p: Path = []; let n = this.root;
    while (n.children.length) { p.push(0); n = n.children[0]; }
    return p;
  }
}
