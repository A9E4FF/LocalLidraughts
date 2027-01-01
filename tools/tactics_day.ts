// Writes static/js/tactics_day.js, the positions of the start page's "Tactic of the day" (src/home.ts): moves marked !! in games from
// lidraughts.org where the app's own tactics finder sees the same combination and material comes out of it. Player names are left out.
// Usage: esbuild tools/tactics_day.ts --bundle --platform=node --loader:.wasm=binary --target=node22 --outfile=dist/tactics_day.cjs
//        node dist/tactics_day.cjs games-with-brilliants.pdn
import fs from 'fs';
import { splitGames, parsePdn } from '../core/pdn';
import { Position, VARIANTS } from '../core/rules';
import { findTactics, load } from '../core/tactics';
import { Node } from '../core/tree';

async function main() {
  await load();
  const found: string[] = [];
  for (const part of splitGames(fs.readFileSync(process.argv[2], 'utf8'))) {
    const game = parsePdn(part, []);
    let n: Node = game.root;
    while (n.children.length) {
      const c = n.children[0];
      if (c.nags.includes(3) && c.move) {
        const p = Position.fromFen(VARIANTS.frisian, n.fen), best = findTactics(p)[0];
        if (best && best.complete && best.finished && !best.exchange && (best.wins || best.pieces > 0 || best.kings[0] > 0) && p.moveKey(best.line[0]) === p.moveKey(c.move)) found.push(n.fen);
      }
      n = c;
    }
  }
  // the order is fixed but not that of the games
  const key = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
  const list = [...new Set(found)].sort((a, b) => key(a) - key(b));
  fs.writeFileSync('static/js/tactics_day.js', 'window.ldTacticsDay = ' + JSON.stringify(list, null, 0).replace(/","/g, '",\n"') + ';\n');
  console.log(list.length + ' positions');
}
main();
