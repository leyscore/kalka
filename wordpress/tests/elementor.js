// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// node elementor.js <address of the site> <number of a page>…: looks at how the first page, made by elementor.php,
// shows in a browser, then opens the pages in the editor of Elementor and saves them there.
const { chromium } = require('playwright');
(async () => {
  const [home, ...ids] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  let bad = 0;
  const ok = (what, good, more) => { if (!good) { bad++; console.log('WRONG', what, JSON.stringify(more ?? '').slice(0, 1500)); } };
  const look = async (width) => {
    await p.setViewportSize({ width, height: 900 });
    await p.goto(`${home}/?p=${ids[0]}`);
    return p.evaluate(() => {
      const of = (id, ...k) => { const c = getComputedStyle(document.querySelector(`[data-interaction-id="${id}"]`)); return k.map(x => c[x]); };
      return {
        title: of('bbb1111', 'color', 'backgroundColor', 'paddingLeft', 'marginTop', 'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderTopLeftRadius', 'borderTopRightRadius', 'fontSize', 'fontWeight', 'textTransform', 'textAlign', 'opacity', 'order', 'boxShadow'),
        font: of('bbb1111', 'fontFamily', 'filter', 'transform', 'lineHeight'),
        box: of('aaa1111', 'paddingTop', 'paddingLeft', 'columnGap', 'backgroundImage'),
        words: of('bbb2222', 'fontSize', 'letterSpacing'),
      };
    });
  };
  const wide = await look(1200);
  ok('the title', wide.title.join('|') === 'rgb(170, 0, 17)|rgb(250, 240, 230)|10px|-3px|2px|solid|rgb(68, 85, 102)|4px|8px|21px|700|uppercase|end|0.9|2|rgba(0, 0, 0, 0.5) 0px 2px 4px 0px, rgb(255, 0, 0) 0px 1px 0px 0px inset', wide.title);
  ok('its letters', /Roboto/.test(wide.font[0]) && wide.font[1] === 'blur(1px) brightness(0.8)' && wide.font[2] !== 'none' && Math.abs(parseFloat(wide.font[3]) - 35.7) < 0.1, wide.font);
  ok('the box', wide.box.join('|') === '44px|20px|12px|linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 80%)', wide.box);
  ok('the class of the site', wide.words[1] === '3px' && wide.words[0] !== '11px', wide.words);
  await p.hover('[data-interaction-id="bbb2222"]'); await p.waitForTimeout(400);
  const over = await p.evaluate(() => getComputedStyle(document.querySelector('[data-interaction-id="bbb2222"]')).color);
  ok('the mouse over it', over === 'rgb(1, 2, 3)', over);
  ok('a phone has its own', (await look(400)).words[0] === '11px');
  await look(1200);
  await p.screenshot({ path: `/tmp/elementor-${new URL(home).port}.png` });

  await p.goto(home + '/wp-login.php');
  await p.fill('#user_login', 'admin'); await p.fill('#user_pass', 'admin'); await p.click('#wp-submit'); await p.waitForLoadState();
  await p.setViewportSize({ width: 1400, height: 900 });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  for (const id of ids) {
    errors.length = 0;
    await p.goto(`${home}/wp-admin/post.php?post=${id}&action=elementor`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.elementor?.documents?.getCurrent?.()?.container?.children?.length, null, { timeout: 60000 });
    await p.waitForTimeout(3000);
    const r = await p.evaluate(async () => {
      const read = () => JSON.stringify(elementor.elements.toJSON({ remove: ['default', 'editSettings', 'defaultEditSettings'] }));
      const count = c => (c.children || []).reduce((n, x) => n + 1 + count(x), 0);
      const d = elementor.documents.getCurrent();
      const drawn = [...elementor.$previewContents[0].querySelectorAll('[data-interaction-id],[data-id]')].length;
      const before = read();
      $e.internal('document/save/set-is-modified', { status: true });
      await $e.run('document/save/publish', { force: true }).catch(e => { throw new Error(JSON.stringify(e?.responseJSON ?? e?.message ?? e)); });
      return { count: count(d.container), drawn, same: before === read() };
    }).catch(e => ({ error: e.message }));
    ok(`${id}: the editor of Elementor opens it and saves it`, !r.error && r.count > 2 && r.drawn >= r.count && r.same, r);
    ok(`${id}: without an error`, !errors.length, errors);
    await p.screenshot({ path: `/tmp/elementor-editor-${id}.png` });
  }
  console.log(`elementor: ${bad} wrong`);
  await b.close();
  process.exit(bad ? 1 : 0);
})();
