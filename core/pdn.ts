import { Game, Node } from './tree';
import { VARIANTS, Variant, Position, VariantKey } from './rules';

const RESULTS = ['1-0', '0-1', '1/2-1/2', '2-0', '0-2', '1-1', '*'];
export const NAG_SYMBOLS: Record<number, string> = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' };

const GAME_TYPES: Record<string, VariantKey> = { '20': 'standard', '25': 'russian', '26': 'brazilian', '40': 'frisian' };

/** Squares of an 8x8 board written as a1..h8, as Brazilian and Russian programs do: "c3-d4" becomes "22-18". */
/** Dameo moves: always a1..h8, on all 64 squares. */
const DAMEO_MOVE = /^([a-h][1-8](?:[-x:][a-h][1-8])+)[+#]?([!?]{1,2})?$/;
const ALGEBRAIC = /^[a-h][1-8](?:[-x:][a-h][1-8])+(?=[+#!?]*$)/;
const toNumber = (t: string) => t.replace(/[a-h][1-8]/g, s => String((8 - +s[1]) * 4 + ((s.charCodeAt(0) - 97) >> 1) + 1));

function detectVariant(h: Record<string, string>, fen: string | undefined, moves: string): Variant {
  const v = (h['Variant'] || '').toLowerCase();
  if (v.indexOf('brazil') >= 0) return VARIANTS.brazilian;
  if (v.indexOf('russian') >= 0) return VARIANTS.russian;
  if (v.indexOf('dameo') >= 0) return VARIANTS.dameo;
  if (v.indexOf('altai') >= 0 || v.indexOf('shatra') >= 0) return VARIANTS.altai;
  if (v.indexOf('frisian') >= 0) return VARIANTS.frisian;
  if (v.indexOf('international') >= 0 || v === 'standard') return VARIANTS.standard;
  if (h['GameType'] && GAME_TYPES[h['GameType'].split(',')[0]]) return VARIANTS[GAME_TYPES[h['GameType'].split(',')[0]]];
  if (/\b[a-h][1-8][-x:][a-h][1-8]\b/.test(moves)) return VARIANTS.brazilian;
  const nums = ((fen || '') + ' ' + moves).match(/\d+/g) || [];
  return nums.some(n => +n > 32 && +n <= 50) ? VARIANTS.standard : VARIANTS.standard;
}

export function splitGames(text: string): string[] {
  const games: string[] = [];
  let cur: string[] = [], sawMoves = false;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const isHeader = /^\s*\[\w+\s+"/.test(line);
    if (isHeader && sawMoves) { games.push(cur.join('\n')); cur = []; sawMoves = false; }
    if (!isHeader && line.trim()) sawMoves = true;
    cur.push(line);
  }
  if (cur.join('').trim()) games.push(cur.join('\n'));
  return games;
}

/** Reads one game. `problems` receives a sentence for every line that could not be read to its end. */
export function parsePdn(text: string, problems: string[] = []): Game {
  const headers: Record<string, string> = {};
  let body = text.replace(/\r\n?/g, '\n');
  const hre = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = hre.exec(body))) headers[m[1]] = m[2].replace(/\\(["\\])/g, '$1');
  body = body.replace(hre, '');
  const variant = detectVariant(headers, headers['FEN'], body);
  const game = new Game(variant, headers['FEN'] ? fenFromHeader(variant, headers['FEN']) : undefined);
  game.headers = headers;

  const tokens = body.match(/\{[^}]*\}|;[^\n]*|\(|\)|\$\d+|\d+\s*\.+|[^\s(){};$]+/g) || [];
  // `dead`: an unreadable move was met in this line, so the rest of it is skipped (the lines around it go on)
  const stack: { path: number[]; dead: boolean }[] = [];
  let path: number[] = [], current: Node = game.root, dead = false;
  const symbols: Record<string, number> = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
  const algebraic = variant.size === 8 && !variant.full;
  let unknown = '';
  for (const raw of tokens) {
    let t = raw.trim();
    if (!t) continue;
    const written = t.replace(/[+#!?]+$/, '');
    if (algebraic && ALGEBRAIC.test(t)) t = toNumber(t);
    if (t === '(') {
      // a variation replaces the last move: go back to its parent
      stack.push({ path, dead });
      if (path.length) path = path.slice(0, -1); else dead = true;
      current = game.nodeAt(path);
      continue;
    }
    if (t === ')') {
      const s = stack.pop();
      if (s) { path = s.path; dead = s.dead; current = game.nodeAt(path); }
      continue;
    }
    if (dead) continue;
    if (t[0] === '{' || t[0] === ';') {
      const text = (t[0] === '{' ? t.slice(1, -1) : t.slice(1)).trim();
      current.comment = ((current.comment ? current.comment + ' ' : '') + text).trim(); continue;
    }
    if (t[0] === '$') { const n = +t.slice(1); if (n) current.nags.push(n); continue; }
    if (/^\d+\s*\.+$/.test(t)) continue;
    if (RESULTS.indexOf(t) >= 0 || t === '0-0') continue;
    const mt = variant.full === 'dameo' ? t.match(DAMEO_MOVE) : t.match(/^(\d+(?:[-x:]\d+)+)[+#]?([!?]{1,2})?$/);
    if (mt) {
      const pos = game.position(path), mv = pos.findSan(mt[1]);
      if (!mv) {
        const startsWhite = game.root.fen[0] === 'W', ply = path.length + (startsWhite ? 0 : 1);
        problems.push((stack.length ? 'A variation' : 'The game') + ' was read up to move ' + (Math.floor(ply / 2) + 1) + (ply % 2 ? '...' : '.') + ' ' + written + ', which is not a legal move there.');
        dead = true; continue;
      }
      path = game.addMove(path, mv);
      current = game.nodeAt(path);
      if (mt[2] && symbols[mt[2]]) current.nags.push(symbols[mt[2]]);
      continue;
    }
    if (symbols[t]) current.nags.push(symbols[t]);
    else if (!unknown) unknown = t;
  }
  if (unknown && !game.root.children.length) problems.push('No moves could be read. The text starts with \u201c' + unknown.slice(0, 30) + '\u201d.');
  return game;
}

function fenFromHeader(v: Variant, fen: string): string {
  if (v.size === 8 && !v.full) fen = toNumber(fen);
  return Position.fromFen(v, fen.replace(/:H\d+|:F\d+/g, '')).fen();
}

function nagText(n: Node): string {
  return n.nags.map(x => NAG_SYMBOLS[x] ? ' ' + NAG_SYMBOLS[x] : ' $' + x).join('');
}

export function writePdn(game: Game): string {
  const h = Object.assign({ Event: '?', Site: '?', Date: '????.??.??', Round: '?', White: '?', Black: '?', Result: '*' }, game.headers);
  h['Variant'] = { standard: 'International', brazilian: 'Brazilian', frisian: 'Frisian', russian: 'Russian', dameo: 'Dameo', altai: 'Altai draughts' }[game.variant.key];
  const type = { standard: '20', brazilian: '26', frisian: '40', russian: '25', dameo: '', altai: '' }[game.variant.key]; // PDN has no number for the last two
  if (type) h['GameType'] = type; else delete h['GameType'];
  const startPos = Position.fromFen(game.variant, game.startFen);
  const initial = Position.initial(game.variant).fen();
  if (game.startFen !== initial) { h['SetUp'] = '1'; h['FEN'] = game.startFen; } else { delete h['SetUp']; delete h['FEN']; }
  const head = Object.keys(h).map(k => `[${k} "${h[k].replace(/(["\\])/g, '\\$1')}"]`).join('\n');
  const out: string[] = [];
  const line = (n: Node, startNum: number, startTurn: 'w' | 'b', force: boolean): void => {
    let node = n, num = startNum, turn = startTurn, first = force;
    for (;;) {
      const c = node.children[0];
      if (!c) return;
      const isWhite = turn === 'w';
      if (isWhite) out.push(num + '.');
      else if (first) out.push(num + '...');
      out.push(c.san + nagText(c));
      if (c.comment) out.push('{' + c.comment + '}');
      first = false;
      for (let i = 1; i < node.children.length; i++) {
        const v = node.children[i];
        out.push('(');
        out.push((isWhite ? num + '.' : num + '...'));
        out.push(v.san + nagText(v));
        if (v.comment) out.push('{' + v.comment + '}');
        line(v, isWhite ? num : num + 1, isWhite ? 'b' : 'w', false);
        out.push(')');
      }
      // after a variation or comment, black needs its number repeated
      if (isWhite && (node.children.length > 1 || c.comment)) first = true;
      if (!isWhite) num++;
      turn = isWhite ? 'b' : 'w';
      node = c;
    }
  };
  line(game.root, 1, startPos.turn, true);
  // variations of the first move are emitted inside line(); fix up the leading move number rendering
  out.push(h['Result']);
  return head + '\n\n' + out.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')') + '\n';
}
