import { Game, Node } from './tree';
import { VARIANTS, Variant, Position, VariantKey, named } from './rules';
import { BASE_VARIANT, FRISIAN_ONLY, OTHER_GAME, offered } from './edition';

const RESULTS = ['1-0', '0-1', '1/2-1/2', '2-0', '0-2', '1-1', '*'];
export const NAG_SYMBOLS: Record<number, string> = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' };

const GAME_TYPES: Record<string, VariantKey> = { '20': 'standard', '25': 'russian', '26': 'brazilian', '30': 'turkish', '40': 'frisian' };

/** Squares of an 8x8 board written as a1..h8, as Brazilian and Russian programs do: "c3-d4" becomes "22-18". */
/** Moves in Dameo and Turkish draughts: always a1..h8, on all 64 squares. */
const NAMED_MOVE = /^([a-h][1-8](?:[-x:][a-h][1-8])+)[+#]?([!?]{1,2})?$/;
const ALGEBRAIC = /^[a-h][1-8](?:[-x:][a-h][1-8])+(?=[+#!?]*$)/;
const toNumber = (t: string) => t.replace(/[a-h][1-8]/g, s => String((8 - +s[1]) * 4 + ((s.charCodeAt(0) - 97) >> 1) + 1));

/** Frisian draughts: the size of the board is in the name ("Frisian 12x12") or in the game type ("40,W,12,12"); without either, higher
 *  numbers than 10x10 has tell a larger board. */
function frisianOn(name: string, type: string[], fen: string | undefined, moves: string): Variant {
  const n = name.match(/(\d+)\s*[x\u00d7*]\s*\1/), size = n ? +n[1] : +type[2] || 0;
  if (size) return (VARIANTS as Record<string, Variant>)['frisian' + size] || VARIANTS.frisian;
  const text = (fen || '').replace(/:[HFK+].*$/, '') + ' ' + (moves.replace(/\{[^}]*\}|;[^\n]*/g, '').match(/\d+(?:[-x:]\d+)+/g) || []).filter(t => !/^[012]-[012]$/.test(t)).join(' ');
  const most = Math.max(0, ...(text.match(/\d+/g) || []).map(Number));
  return most > 72 && most <= 98 ? VARIANTS.frisian14 : most > 50 && most <= 72 ? VARIANTS.frisian12 : VARIANTS.frisian;
}

function detectVariant(h: Record<string, string>, fen: string | undefined, moves: string): Variant {
  if (!FRISIAN_ONLY) return anyVariant(h, fen, moves);
  // nothing in the file names a kind of draughts: it is Frisian here
  if (!h['Variant'] && !h['GameType'] && !/\b[a-h][1-8][-x:][a-h][1-8]\b/.test(moves)) return frisianOn('', [], fen, moves);
  const found = anyVariant(h, fen, moves);
  if (!offered(found.key)) throw new Error(OTHER_GAME);
  return found;
}
function anyVariant(h: Record<string, string>, fen: string | undefined, moves: string): Variant {
  const v = (h['Variant'] || '').toLowerCase(), type = (h['GameType'] || '').split(',');
  if (v.indexOf('brazil') >= 0) return VARIANTS.brazilian;
  if (v.indexOf('russian') >= 0) return VARIANTS.russian;
  if (v.indexOf('dameo') >= 0) return VARIANTS.dameo;
  if (/turkish|\bdama\b/.test(v)) return VARIANTS.turkish;
  if (/artamonov|odnocvet|monochrom/.test(v)) return VARIANTS.artamonov;
  if (v.indexOf('altai') >= 0 || v.indexOf('shatra') >= 0) return VARIANTS.altai;
  if (v.indexOf('frisian') >= 0 || v.indexOf('frysk') >= 0 || (!v && type[0] === '40')) return frisianOn(v, type, fen, moves);
  if (v.indexOf('international') >= 0 || v === 'standard') return VARIANTS.standard;
  if (GAME_TYPES[type[0]]) return VARIANTS[GAME_TYPES[type[0]]];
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
  const ps = fromPlayStrategy(headers);
  const variant = detectVariant(headers, headers['FEN'], body);
  // Frysk! is Frisian draughts from five men a side; PlayStrategy names it and leaves the position out
  const start = headers['FEN'] || (/frysk/i.test(headers['Variant'] || '') ? FRYSK_START : undefined);
  const game = new Game(variant, start ? fenFromHeader(variant, start) : undefined);
  game.headers = headers;

  const tokens = body.match(/\{[^}]*\}|;[^\n]*|\(|\)|\$\d+|\d+\s*\.+|[^\s(){};$]+/g) || [];
  // `dead`: an unreadable move was met in this line, so the rest of it is skipped (the lines around it go on)
  const stack: { path: number[]; dead: boolean }[] = [];
  let path: number[] = [], current: Node = game.root, dead = false;
  const symbols: Record<string, number> = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
  const algebraic = variant.size === 8 && !variant.full;
  let unknown = '';
  const before = problems.length;
  for (const raw of ps && !variant.full ? joinCaptures(tokens) : tokens) {
    let t = raw.trim();
    if (!t) continue;
    if (ps) {
      t = t.replace(/\[%\w+ [^\]]*\]/g, '').replace(/^\{\s+/, '{'); // clock times and engine scores
      if (/^\{\s*\}$/.test(t)) continue;
      if (variant.full === 'dameo') t = fromSquarePairs(t);
    }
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
    const mt = named(variant) ? t.match(NAMED_MOVE) : t.match(/^(\d+(?:[-x:]\d+)+)[+#]?([!?]{1,2})?$/);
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
  if (ps && problems.length > before && /from position/i.test(headers['Variant'] || '') && !headers['FEN'])
    problems.push('PlayStrategy does not write the starting position of a \u201cFrom Position\u201d game into the file.');
  return game;
}

const FRYSK_START = 'W:W46,47,48,49,50:B1,2,3,4,5';

/** PlayStrategy names the players P1 and P2 (P1 is White), and its draughts files have no GameType. Its tags are renamed to the
 *  usual ones; its games of variants that this app does not have are refused, as their moves would be read by the wrong rules. */
function fromPlayStrategy(h: Record<string, string>): boolean {
  if (!(h['P1'] !== undefined || h['P2'] !== undefined || /playstrategy\.org/i.test(h['Site'] || ''))) return false;
  const other = /antidraughts|breakthrough|brkthru|portuguese|spanish|pool|english|american/i.exec(h['Variant'] || '');
  if (other) throw new Error('This app does not have PlayStrategy\u2019s variant \u201c' + h['Variant'] + '\u201d.');
  for (const k of Object.keys(h)) {
    const m = k.match(/^P([12])(|Elo|Title|RatingDiff|Team)$/);
    if (!m) continue;
    const usual = (m[1] === '1' ? 'White' : 'Black') + m[2];
    if (h[usual] === undefined) h[usual] = h[k];
    delete h[k];
  }
  return true;
}

/** PlayStrategy often writes a capture of several men as one move for every jump, "8x28" "28x26", with move numbers and clock
 *  times in between and the numbering thrown off by it. A capture that begins where the one before it ended is its next jump: no
 *  other piece can capture from that square. */
function joinCaptures(tokens: string[]): string[] {
  const out: string[] = [];
  let at = -1; // where in `out` the last move is, if it was a capture
  for (const t of tokens) {
    const m = t.match(/^([a-h][1-8]|\d+)((?:x(?:[a-h][1-8]|\d+))+)[+#]?[!?]{0,2}$/);
    if (m) {
      if (at >= 0 && out[at].replace(/[+#!?]+$/, '').split('x').pop() === m[1]) { out[at] = out[at].replace(/[+#!?]+$/, '') + t.slice(m[1].length); continue; }
      at = out.length;
    } else if (t === '(' || t === ')' || /^([a-h][1-8]|\d+)-/.test(t)) at = -1;
    out.push(t);
  }
  return out;
}

/** Dameo on PlayStrategy: a move is its two squares, "a3a4", and a capture is one such pair for every man taken,
 *  joined by commas: "a3a5,a5c5". A crowning man gets a K at the end. */
function fromSquarePairs(t: string): string {
  const m = t.match(/^((?:[a-h][1-8]){2}K?(?:,(?:[a-h][1-8]){2}K?)*)([!?]{0,2})$/);
  if (!m) return t;
  const squares: string[] = [];
  for (const s of m[1].match(/[a-h][1-8]/g)!) if (s !== squares[squares.length - 1]) squares.push(s);
  return squares.join(squares.length > 2 ? 'x' : '-') + m[2];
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
  h['Variant'] = { standard: 'International', brazilian: 'Brazilian', frisian: 'Frisian', frisian8: 'Frisian 8x8', frisian12: 'Frisian 12x12', frisian14: 'Frisian 14x14', russian: 'Russian', dameo: 'Dameo', altai: 'Altai draughts', turkish: 'Turkish', artamonov: 'Artamonov' }[game.variant.key];
  const type = { standard: '20', brazilian: '26', frisian: '40', frisian8: '40,W,8,8,N2,0', frisian12: '40,W,12,12,N2,0', frisian14: '40,W,14,14,N2,0', russian: '25', dameo: '', altai: '', turkish: '30', artamonov: '' }[game.variant.key]; // PDN has no number for the others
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
