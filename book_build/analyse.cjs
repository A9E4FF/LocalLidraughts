// Evaluates every position of a book file (one FEN a line) with Scan and writes static/js/book_frisian.js.
//   node book_build/analyse.cjs <book.txt> <scan program> <work folder> [processes, 4] [depth, 19]
// 13,561 positions take about half an hour. Results are kept in the work folder: a new start goes on where it stopped.
const fs = require('fs'), path = require('path'), { HubEngine } = require('../app/hub');
const [book, exe, work, n = 4, depth = 19] = process.argv.slice(2), out = path.join(__dirname, '../static/js/book_frisian.js'), kept = path.join(work, 'results.tsv');
const fens = [...new Set(fs.readFileSync(book, 'utf8').split(/\r?\n/).filter(Boolean))];
function hubPos(fen) { // turn and the 50 squares, as Hub engines read them
  const b = Array(51).fill('e');
  for (const part of fen.split(':').slice(1)) for (const t of part.slice(1).split(',').filter(Boolean)) {
    const [, k, a, z] = t.match(/^(K?)(\d+)(?:-(\d+))?$/), c = part[0] === 'W' ? 'w' : 'b';
    for (let s = +a; s <= +(z || a); s++) b[s] = k ? c.toUpperCase() : c;
  }
  return fen[0] + b.slice(1).join('');
}
(async () => {
  const done = new Map((fs.existsSync(kept) ? fs.readFileSync(kept, 'utf8') : '').split('\n').filter(Boolean).map(l => l.split('\t'))), todo = fens.filter(f => !done.has(f));
  await Promise.all(Array.from({ length: +n }, async () => {
    const e = new HubEngine({ exe, params: { variant: 'frisian', book: 'false', 'bb-size': 0, threads: 1, 'tt-size': 22 } }); if (todo.length) await e.start();
    for (let f; (f = todo.pop());) { let s; e.newGame(); await e.search({ pos: hubPos(f), depth: +depth }, i => { if (i.score !== undefined) s = i.score; }); done.set(f, s); fs.appendFileSync(kept, f + '\t' + s + '\n'); }
    e.quit();
  }));
  // Scan scores for the side to move; the file has hundredths of a man from White's side
  fs.writeFileSync(out, '(window.ldBook = window.ldBook || {}).frisian = `' + fens.map(f => f + ' ' + Math.round(done.get(f) * (f[0] === 'W' ? 100 : -100))).join('\n') + '`;\n');
  console.log(fens.length, 'positions written to', out);
})();
