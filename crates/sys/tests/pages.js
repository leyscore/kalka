// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// What we copy pasted in a real Chrome, and the other way: `xvfb-run -a node crates/sys/tests/pages.js <the test program>`,
// the one that `cargo test -p kalka-sys --lib --no-run` names.
const {chromium}=require('playwright'),{spawn,execFileSync}=require('child_process');
const bin=process.argv[2];
(async()=>{const b=await chromium.launch({headless:false}),p=await b.newPage();
await p.setContent(`<body contenteditable>x</body><script>window.got=null;addEventListener('paste',e=>{got=[e.clipboardData.types.join(','),e.clipboardData.getData('application/json').length,e.clipboardData.getData('application/json').slice(0,9),e.clipboardData.getData('text/plain').length];e.preventDefault()});
addEventListener('copy',e=>{e.clipboardData.setData('application/json','{"é":"'+'z'.repeat(window.n)+'"}');e.clipboardData.setData('text/plain','hi');e.preventDefault()})</script>`);
await p.click('body');
const k=spawn(bin,['a_page_and_us','--nocapture'],{env:{...process.env,KALKA_PAGES:'copy'}});await new Promise(r=>setTimeout(r,1200));
await p.keyboard.press('Control+V');await p.waitForTimeout(800);console.log('we copy, the page pastes:',await p.evaluate('got'));
for(const n of [10,900000]){await p.evaluate('n='+n);await p.keyboard.press('Control+C');await p.waitForTimeout(500);
console.log('the page copies',n,', we paste:',execFileSync(bin,['a_page_and_us','--nocapture'],{env:{...process.env,KALKA_PAGES:'paste'}}).toString().match(/\[(.*)\]/)?.[1])}
k.kill();await b.close()})().catch(e=>{console.log(e);process.exit(1)})
