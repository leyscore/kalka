// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// node editor.js <address of the site> <number of a page>…: opens pages in the editor of WordPress, which says if a
// block is not written as it writes it itself, then looks at how the first one, made by look.php, shows in a browser;
// not with --valid.
const { chromium } = require('playwright');
(async () => {
  const [home, ...ids] = process.argv.slice(2).filter(a => a !== '--valid');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  let bad = 0;
  const ok = (what, good, more) => { if (!good) { bad++; console.log('WRONG', what, JSON.stringify(more ?? '').slice(0, 1500)); } };
  await p.goto(home + '/wp-login.php');
  await p.fill('#user_login', 'admin'); await p.fill('#user_pass', 'admin'); await p.click('#wp-submit'); await p.waitForLoadState();
  for (const id of ids) {
    await p.goto(`${home}/wp-admin/post.php?post=${id}&action=edit`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.wp?.data?.select('core/block-editor')?.getBlocks().length > 0, null, { timeout: 60000 });
    const r = await p.evaluate(async () => {
      const all = [];
      const walk = bs => bs.forEach(b => { all.push({ name: b.name, valid: b.isValid, why: (b.validationIssues || []).map(i => i.args?.map(String).join(' ')).join(' | '), html: b.originalContent }); walk(b.innerBlocks); });
      const s = wp.data.select('core/block-editor');
      walk(s.getBlocks());
      const before = wp.data.select('core/editor').getCurrentPost().content;
      // As the editor writes it when a person saves.
      const after = wp.blocks.serialize(s.getBlocks());
      return { all, kept: (after.match(/"kalka":/g) || []).length, had: ((before.raw ?? before).match(/"kalka":/g) || []).length };
    });
    ok(`${id}: the editor knows its blocks`, r.all.every(b => b.valid), r.all.filter(b => !b.valid));
    ok(`${id}: and keeps our rules`, r.kept === r.had, r);
  }
  if (process.argv.includes('--valid')) { console.log(`editor: ${bad} wrong`); await b.close(); process.exit(bad ? 1 : 0); }
  const look = async (width, f) => { await p.setViewportSize({ width, height: 900 }); await p.goto(`${home}/?p=${ids[0]}`); return p.evaluate(f); };
  const wide = await look(1200, () => {
    const g = (s, ...k) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return k.map(x => c[x]); };
    const by = t => [...document.querySelectorAll('p,li,h2')].find(e => e.textContent.trim() === t);
    const of = (e, ...k) => { const c = getComputedStyle(e); return k.map(x => c[x]); };
    const keys = ['color', 'backgroundColor', 'paddingTop', 'paddingLeft', 'borderTopLeftRadius', 'borderTopWidth', 'borderTopColor', 'fontSize', 'fontWeight', 'textTransform', 'boxShadow', 'opacity'];
    return { p: of(by('Plain'), ...keys), li: of(by('One'), ...keys), group: of(by('In a group').closest('.wp-block-group'), ...keys), a: g('.wp-block-button__link', ...keys), img: g('.wp-block-image img', 'borderTopLeftRadius'), second: of(by('Second'), 'fontSize', 'textAlign') };
  });
  const want = ['rgb(17, 34, 51)', 'rgb(250, 240, 230)', '10px', '20px', '12px', '2px', 'rgb(68, 85, 102)', '21px', '700', 'uppercase', 'rgba(0, 0, 0, 0.5) 0px 2px 4px 0px', '0.9'];
  for (const k of ['p', 'li', 'group', 'a']) ok(`${k} looks as asked`, JSON.stringify(wide[k]) === JSON.stringify(want), wide[k]);
  ok('the picture is round', wide.img?.[0] === '40px', wide.img);
  ok('nothing on a wide screen', wide.second[0] !== '11px', wide.second);
  await p.hover('.wp-block-button__link'); await p.waitForTimeout(400);
  const over = await p.evaluate(() => getComputedStyle(document.querySelector('.wp-block-button__link')).backgroundColor);
  ok('the mouse over it', over === 'rgb(255, 0, 0)', over);
  const small = await look(400, () => { const e = [...document.querySelectorAll('p')].find(e => e.textContent === 'Second'); const c = getComputedStyle(e); return [c.fontSize, c.textAlign]; });
  ok('a phone has its own', small.join() === '11px,center', small);
  await p.setViewportSize({ width: 1200, height: 900 }); await p.goto(`${home}/?p=${ids[0]}`); await p.screenshot({ path: `/tmp/look-${new URL(home).port}.png` });
  console.log(`editor: ${bad} wrong`);
  await b.close();
  process.exit(bad ? 1 : 0);
})();
