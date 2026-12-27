// Tests the pages of the phone app in Chromium with a stand-in for the Android side.
// node android/test/web.cjs <built pages> <folder for screenshots> <study files...>; the first file comes from make_study.ts
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path'), assert = require('assert');
const [web, shots, ...files] = process.argv.slice(2), HOST = 'https://appassets.androidplatform.net';
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
(async () => {
  const browser = await chromium.launch(), errors = [];
  const ctx = await browser.newContext({ ...devices['Pixel 7'] }), page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url()); assert(u.origin === HOST, 'asks for ' + u);
    const study = u.pathname.startsWith('/study/'), f = study ? files[+u.pathname.slice(7)] : path.join(web, u.pathname);
    return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: study ? 'application/json' : type[path.extname(f)] }) : r.fulfill({ status: 404 });
  });
  await page.addInitScript(names => { if (location.protocol !== 'https:') return; let have = JSON.parse(sessionStorage.have || '[]'); const set = h => { have = h; sessionStorage.have = JSON.stringify(h); };
    window.Phone = { list: () => JSON.stringify(have.map(i => ({ id: '' + i, file: names[i], time: 1.7e12 }))), open: () => { window.asked = 1; }, remove: id => set(have.filter(x => x !== +id)), night: () => !!window.dark };
    window.give = (...i) => { set([...new Set(have.concat(i))]); App.opened(i.map(String), 0); }; }, files.map(f => path.basename(f)));
  const shot = n => page.screenshot({ path: path.join(shots, n + '.png') });
  await page.goto(HOST + '/index.html'); await shot('1-empty');
  await page.click('#open'); assert(await page.evaluate('window.asked'));
  await page.evaluate('give(0)'); await page.waitForSelector('#study:not([hidden])');
  assert.equal(await page.textContent('#title b'), 'Frisian (10x10)');
  const raw = JSON.parse(fs.readFileSync(files[0])), look = (o, p) => p.reduce((n, i) => n.children[i], o);
  // what the board shows, read from the pieces in the page
  const shown = () => page.evaluate(() => { const b = document.querySelector('cg-board'); return [...b.querySelectorAll('piece:not(.ghost)')].map(e => e.cgPiece.replace(/ king\d/, '') + '@' + +e.cgKey).sort().join(); });
  const expected = (fen, v) => { const out = [], named = v === 'dameo' || v === 'turkish';
    for (const part of fen.split(':').slice(1)) if (/^[WB]/.test(part)) for (const t of part.slice(1).split(',')) if (t) { const k = 'KY'.includes(t[0]), s = k ? t.slice(1) : t;
      out.push((part[0] === 'W' ? 'white' : 'black') + ' ' + (k ? (t[0] === 'Y' ? 'biy' : 'king') : 'man') + '@' + (named ? (8 - s[1]) * 8 + s.charCodeAt(0) - 96 : +s)); }
    return out.sort().join(); };
  // the pieces move for a moment before they stand where they should
  const stands = async (fen, v, what) => { const want = expected(fen, v); let got; for (let k = 0; k < 60; k++) { got = await shown(); if (got === want) return; await page.waitForTimeout(25); } assert.equal(got, want, what); };
  for (let i = 0; i < raw.chapters.length; i++) {
    const c = raw.chapters[i], tree = c.game.tree;
    await page.click('#chapters'); await page.click(`#sheet .list button:nth-child(${i + 1})`);
    assert.equal(await page.textContent('#title b'), c.name);
    const paths = await page.$$eval('.mv', a => a.map(e => e.dataset.path)), all = n => (n.children || []).reduce((t, x) => t + 1 + all(x), 0);
    assert.equal(paths.length, all(tree), c.name + ': every move is in the list'); assert.equal(new Set(paths).size, paths.length);
    const texts = await page.$$eval('.mv', a => a.map(e => e.firstChild.textContent));
    paths.forEach((p, k) => assert.equal(texts[k], look(tree, p.split(',')).san));
    for (const p of paths.filter((_, k) => k % 6 === 0)) {
      await page.evaluate(q => document.querySelector(`.mv[data-path="${q}"]`).click(), p);
      await stands(look(tree, p.split(',')).fen, c.game.variant, c.name + ' after ' + p);
      assert(await page.evaluate(() => { const r = document.querySelector('.mv.cur').getBoundingClientRect(), b = document.querySelector('#side').getBoundingClientRect(), f = document.querySelector('#fork').offsetHeight; return r.top >= b.top - 1 && r.bottom <= b.bottom - f + 1; }), c.name + ': the move is in view ' + p);
    }
    await page.click('#first'); await stands(tree.fen, c.game.variant, c.name + ' at the start'); assert.equal(await page.isVisible('#fork'), tree.children.length > 1);
    for (let k = 0; k < 10; k++) await page.click('#next');
    await page.waitForTimeout(700); await shot('v-' + String(i).padStart(2, '0') + '-' + c.game.variant);
  }
  await page.click('#first'); await page.click('#next'); await page.waitForTimeout(400); await shot('2-arrow'); await page.click('#prev'); assert(await page.isDisabled('#prev'));
  await page.dispatchEvent('#next', 'pointerdown'); await page.waitForTimeout(1200); await page.dispatchEvent('#next', 'pointerup');
  assert(await page.evaluate(() => document.querySelector('.mv.cur').dataset.path.split(',').length) > 3, 'holding the button goes on');
  // options, back button, places are remembered
  await page.click('#menu'); await page.click('text=Turn the board'); await page.click('#menu'); await page.click('text=Numbers on every square'); await page.waitForTimeout(100); await shot('2-turned');
  assert.equal(await page.$$eval('fieldnumber', a => a.length), 50); await page.click('#menu'); await page.click('text=Numbers at the edge');
  const at = await page.getAttribute('.mv.cur', 'data-path');
  await page.click('#menu'); assert(await page.evaluate('App.back()')); assert(await page.isVisible('#study')); assert(await page.evaluate('App.back()')); assert(!await page.evaluate('App.back()'));
  await page.goto('about:blank').catch(() => {}); await page.goto(HOST + '/index.html');
  await page.click('.file .go'); await page.waitForSelector('.mv.cur'); assert.equal(await page.getAttribute('.mv.cur', 'data-path'), at);
  await page.goto('about:blank').catch(() => {}); await page.goto(HOST + '/index.html#again'); await page.waitForSelector('.mv.cur');
  // several files at once, a file that is no study, the other real files
  const bad = files.length; await page.evaluate(() => App.back());
  for (let i = 1; i < files.length; i++) {
    const t = Date.now(); await page.evaluate(n => give(n), i);
    if (!files[i].endsWith('.lstudy')) { await page.waitForSelector('#toast:not([hidden])'); assert.equal(await page.$$eval('.file', a => a.length), i); await shot('3-no-study'); continue; }
    await page.waitForSelector('#study:not([hidden])'); console.log(path.basename(files[i]), 'opened in', Date.now() - t, 'ms'); await page.waitForTimeout(300); await shot('4-real-' + i);
    if (i === 1) { await page.click('#title'); await shot('5-chapters'); await page.click('#sheet .list button:nth-child(20)'); }
    await page.click('#last'); await page.waitForTimeout(400); await shot('4-real-' + i + '-end'); await page.evaluate(() => App.back());
  }
  await shot('6-list');
  await page.evaluate(() => { window.dark = 1; App.night(); }); await page.click('.file .go'); await page.waitForTimeout(400); await shot('7-dark');
  await page.setViewportSize({ width: 860, height: 390 }); await page.waitForTimeout(500); await shot('8-landscape');
  await page.setViewportSize({ width: 360, height: 640 }); await page.waitForTimeout(500); await shot('9-small');
  assert.deepEqual(errors, []); await browser.close(); console.log('phone pages ok');
})().catch(e => { console.error(e); process.exit(1); });
