// Games of an engine against itself as a study file of the desktop app, each with an opening of its own.
//   node games.cjs VARIANT PROGRAM NET GAMES SECONDS JOBS OUT.lstudy     (NET "" = the network inside)
// Build: esbuild tools/games.ts --bundle --platform=node --alias:app=PATH/source/core
// The first OPENING half-moves are drawn at random from the engine's best moves; after that it plays its best move.
import { Position, VARIANTS, VariantKey, Move } from 'app/rules';
import { hubPos } from 'app/analysis';
import { PlayGame } from 'app/play';
import { Game } from 'app/tree';
import { Study, studyToJson, studyFromJson } from 'app/study';
const { spawn } = require('child_process'), readline = require('readline'), fs = require('fs');
const [key, program, net, games, seconds, jobs, out] = process.argv.slice(2), v = VARIANTS[key as VariantKey];
const OPENING = 8, LINES = 5, NEAR = 0.3, LONGEST = 500;

const hubMove = (p: Position, m: Move) => m.from + (m.captured.length ? 'x' : '-') + m.to + m.captured.slice().sort((a, b) => a - b).map(c => 'x' + c).join('');
const same = (text: string) => { const [a, b, ...c] = text.split(/[-x]/).map(Number); return a + (text.includes('x') ? 'x' : '-') + b + c.sort((x, y) => x - y).map(x => 'x' + x).join(''); };

class Engine {
  child = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'] }); lines: string[] = []; wake: (() => void) | null = null;
  constructor() { readline.createInterface({ input: this.child.stdout }).on('line', (l: string) => { this.lines.push(l); this.wake?.(); }); }
  say(l: string) { this.child.stdin.write(l + '\n'); }
  async until(word: string): Promise<string[]> {
    const got: string[] = [];
    for (;;) {
      while (this.lines.length) { const l = this.lines.shift()!; if (l.startsWith('error')) throw new Error(l); got.push(l); if (l.split(' ')[0] === word) return got; }
      await new Promise<void>(r => { this.wake = r; });
    }
  }
}

async function game(e: Engine, openings: Set<string>): Promise<{ g: PlayGame; opening: number }> {
  for (;;) {
    e.say('new-game');
    const g = new PlayGame({ variant: key, color: 'w' } as any), start = hubPos(g.pos), sent: string[] = [], seen = new Map<string, number>();
    while (g.playing && g.plies < LONGEST) {
      const open = g.plies < OPENING;
      e.say(`set-param name=multi-pv value=${open ? LINES : 1}`); e.say(`pos pos=${start} moves="${sent.join(' ')}"`); e.say(`level move-time=${open ? 0.5 : seconds}`); e.say('go think');
      const got = await e.until('done'), best = new Map<string, [number, number]>();
      let text = got[got.length - 1].match(/move=(\S+)/)![1];
      if (open) { // the last word on every line; a move close to the best one may be played
        for (const l of got) { const m = l.match(/score=(\S+).* pv="(\S+?)[" ].*multi-pv=(\d+)/), d = +(l.match(/depth=(\d+)/)?.[1] || 0); if (m) best.set(m[2], [+m[1], d]); }
        const deep = Math.max(...[...best.values()].map(x => x[1])), list = [...best].filter(x => x[1][1] >= deep - 1), top = Math.max(...list.map(x => x[1][0]));
        const near = list.filter(x => x[1][0] >= top - NEAR); if (near.length) text = near[Math.floor(Math.random() * near.length)][0];
      }
      const p = g.pos, m = p.legalMoves().find(m => hubMove(p, m) === same(text));
      if (!m) throw new Error(`${text} is not a move in ${p.fen()}`);
      g.play(m, 0); sent.push(text);
      if (g.plies === OPENING) { const f = g.pos.fen(); if (openings.has(f)) break; openings.add(f); }
      const f = hubPos(g.pos); seen.set(f, (seen.get(f) || 0) + 1);
      if (g.playing && seen.get(f)! >= 3) g.end('draw'); // the same position for the third time
    }
    if (g.playing && g.plies < LONGEST) continue; // this opening was played already
    if (g.playing) g.end('draw');
    return { g, opening: OPENING };
  }
}

(async () => {
  const done: PlayGame[] = [], openings = new Set<string>(); let next = 0; const began = Date.now();
  await Promise.all(Array.from({ length: +jobs }, async () => {
    const e = new Engine(); e.say('hub'); await e.until('wait'); if (net) e.say('set-param name=net value=' + net); e.say('init'); await e.until('ready');
    while (next < +games) { const n = next++; done[n] = (await game(e, openings)).g; console.log(`game ${n + 1}: ${done[n].plies} half-moves, ${done[n].status} ${done[n].winner || ''}, ${Math.round((Date.now() - began) / 1000)} s`); }
    e.say('quit');
  }));
  const study = new Study(), date = new Date().toISOString().slice(0, 10).replace(/-/g, '.'), name = VARIANTS[key as VariantKey] && key.replace(/^frisian(\d+)$/, (_, n) => `Frisian ${n}x${n}`);
  study.name = `${name} NN against itself`; study.description = `${games} games, ${seconds} s a move, the first ${OPENING} half-moves drawn from the engine's best moves`;
  done.forEach((g, i) => {
    const t = new Game(v); let path: number[] = []; for (const m of g.moves) path = t.addMove(path, m);
    const result = g.winner === 'w' ? '1-0' : g.winner === 'b' ? '0-1' : '1/2-1/2';
    t.headers = { Event: study.name, Date: date, Round: String(i + 1), White: name + ' NN', Black: name + ' NN', Result: result };
    study.add(t, `Game ${i + 1}: ${result}, ${Math.ceil(g.plies / 2)} moves`);
  });
  const text = studyToJson(study); fs.writeFileSync(out, text);
  const back = studyFromJson(text), whole = back.chapters.every((c, i) => { let n = c.game.root, k = 0; while (n.children[0]) { n = n.children[0]; k++; } return k === done[i].plies; });
  console.log(`White ${done.filter(g => g.winner === 'w').length}, draws ${done.filter(g => !g.winner).length}, Black ${done.filter(g => g.winner === 'b').length}; read back ${whole ? 'whole' : 'NOT WHOLE'}`);
  process.exit(whole ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
