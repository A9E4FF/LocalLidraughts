// Draws the app's icons into the folder given: node android/icons.cjs <res folder>
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const out = process.argv[2], pieces = path.join(__dirname, '..', 'static', 'piece', 'wide_crown');
const piece = (n, x, y, s) => `<image href="data:image/svg+xml;base64,${fs.readFileSync(path.join(pieces, n + '.svg')).toString('base64')}" x="${x}" y="${y}" width="${s}" height="${s}"/>`;
// four squares; the middle 72 of 108 are what a phone shows of an adaptive icon
const board = '<path fill="#e9c99a" d="M0 0h108v108H0z"/><path fill="#b9713f" d="M54 0h54v54H54zM0 54h54v54H0z"/>', men = piece('bK', 53, 24.5, 29) + piece('wK', 26, 53, 29);
const svg = (view, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">${body}</svg>`;
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  for (const [name, dpi] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const dir = path.join(out, 'mipmap-' + name); fs.mkdirSync(dir, { recursive: true });
    for (const [file, size, body] of [['icon_back', 108, svg('0 0 108 108', board)], ['icon_front', 108, svg('0 0 108 108', men)], ['icon', 48, svg('18 18 72 72', `<clipPath id="c"><circle cx="54" cy="54" r="35"/></clipPath><g clip-path="url(#c)">${board}${men}</g>`)]]) {
      const n = size * dpi; await p.setViewportSize({ width: n, height: n });
      await p.setContent(`<style>*{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>` + body);
      await p.screenshot({ path: path.join(dir, file + '.png'), omitBackground: true });
    }
  }
  await b.close();
})();
