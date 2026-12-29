// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// The body of an async function, given `have`: the addresses of the files that already came. WebKit's
// archive leaves some out, a font loaded ahead or a picture not yet shown. Returns the others, those
// their site lets be read, as JSON: address, type, base64.
const wanted = new Set([...document.images].map((i) => i.currentSrc || i.src));
for (const r of performance.getEntriesByType("resource"))
  if (/^(img|image|css|link|other)$/.test(r.initiatorType) && !/\.m?js(\?|$)/.test(r.name)) wanted.add(r.name);
const list = [...wanted].filter((a) => /^https?:/.test(a) && !have.has(a)).slice(0, 300);
const out = [];
let room = 40e6;
const stop = new AbortController();
async function next() {
  for (let a; (a = list.shift()); ) {
    try {
      const r = await fetch(a, { cache: "force-cache", signal: stop.signal });
      if (!r.ok || !/^(image|font|text\/css)|font/.test(r.headers.get("content-type") ?? "")) continue;
      const blob = await r.blob();
      if ((room -= blob.size) < 0) return;
      const url = await new Promise((done, no) => { const f = new FileReader(); f.onload = () => done(f.result); f.onerror = no; f.readAsDataURL(blob); });
      out.push([a, blob.type.split(";")[0], url.slice(url.indexOf(",") + 1)]);
    } catch {}
  }
}
await Promise.race([Promise.all([next(), next(), next(), next(), next(), next()]), new Promise((done) => setTimeout(done, 6000))]);
const all = JSON.stringify(out);
stop.abort();
return all;
