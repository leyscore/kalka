// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// The body of an async function, run in a world of its own: it sees the page, the page does not see it.
// Waits until the page stands still, then writes it as HTML without scripts. Returns JSON, or
// `nothing`. Given `OWN`: the page is not a site, see `read_own`.
const LONGEST_PAGE = 30000;
const root = document.documentElement;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const within = (promise, ms) => Promise.race([promise.catch(() => {}), sleep(ms)]);

/** Until nothing has changed for `calm` milliseconds, `most` at the longest. */
async function still(calm, most) {
  let last = performance.now();
  const start = last;
  const watch = new MutationObserver(() => (last = performance.now()));
  watch.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  while (performance.now() - last < calm && performance.now() - start < most) await sleep(50);
  watch.disconnect();
}

/** Until the page has been drawn where it now is, and has had time to answer. */
async function shown() {
  await within(new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), 500);
  await sleep(60);
}

/** Canvases as they were when most of them was in view: many are wiped once out of it. */
const looked = new Map();
function look() {
  for (const c of document.querySelectorAll("canvas")) {
    const r = c.getBoundingClientRect();
    const seen = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    if (seen > 0 && seen > (looked.get(c)?.seen ?? 0)) looked.set(c, { seen, src: drawn(c, c.width, c.height) });
  }
}
function blank(src, w, h) {
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  return src === c.toDataURL();
}

/** Down the page and back, for what only loads or shows once in view. */
async function visit() {
  const tall = innerHeight;
  const first = root.scrollHeight;
  for (let y = 0; y < Math.min(root.scrollHeight, LONGEST_PAGE, first * 3); y += tall * 0.5) {
    scrollTo({ top: y, behavior: "instant" });
    await shown();
    look();
  }
  // Those still waiting to come close are asked for now.
  for (const i of document.images) if (i.loading === "lazy") i.loading = "eager";
  await sleep(50);
  const pictures = [...document.images].filter((i) => !i.complete);
  await within(Promise.all(pictures.map((i) => new Promise((done) => (i.addEventListener("load", done), i.addEventListener("error", done))))), 5000);
  scrollTo({ top: 0, behavior: "instant" });
}

// ---- What covers the page: cookies, newsletters, chats

const COVERS = [
  "#onetrust-consent-sdk", "#CybotCookiebotDialog", "#CybotCookiebotDialogBodyUnderlay", "#didomi-host", ".fc-consent-root", "#usercentrics-root", "#usercentrics-cmp-ui",
  ".osano-cm-window", "#cookie-law-info-bar", "#hs-eu-cookie-confirmation", ".cc-window", "#truste-consent-track", "#iubenda-cs-banner", "#axeptio_overlay", "#tarteaucitronRoot",
  ".cky-consent-container", ".cky-overlay", "#termly-code-snippet-support", "#cmpbox", "#cmpbox2", "[id^=sp_message_container]",
  "#intercom-container", ".intercom-lightweight-app", "#hubspot-messages-iframe-container", "#drift-widget-container", ".crisp-client", "#launcher[title]", "#chat-widget-container",
];
const ABOUT = /cookie|consent|gdpr|rgpd|privacy choices|traceurs|datenschutz|galletas/i;

function uncover() {
  let gone = 0;
  const remove = (e) => (e.remove(), gone++);
  document.querySelectorAll(COVERS.join()).forEach(remove);
  for (const e of document.querySelectorAll("body *")) {
    if (!e.isConnected || !/^(fixed|sticky)$/.test(getComputedStyle(e).position)) continue;
    const words = e.innerText ?? "";
    const covers = words.length < 1500 && ABOUT.test(words) && e.querySelector("button,[role=button],a,input") && !e.querySelector("nav,main,h1");
    if (covers && !e.matches("header,nav")) remove(e);
  }
  if (!gone) return;
  // The page could not scroll under it.
  for (const e of [root, document.body]) if (/hidden|clip/.test(getComputedStyle(e).overflowY)) e.style.setProperty("overflow", "visible", "important");
}

// ---- Movement: where each layer ended

/** What the movements that are over have left on an element, and on its ::before and ::after. */
function ended() {
  const left = new Map();
  for (const a of document.getAnimations()) {
    const { target, pseudoElement } = a.effect ?? {};
    if (!target) continue;
    const scrolled = a.timeline !== document.timeline;
    // One that goes round for ever stays one: it is part of the design.
    if (!scrolled && a.effect.getComputedTiming().endTime === Infinity) continue;
    if (!left.has(target)) left.set(target, new Map());
    const parts = left.get(target);
    if (!parts.has(pseudoElement)) parts.set(pseudoElement, new Map([["animation", "none"]]));
    if (scrolled) continue;
    const now = getComputedStyle(target, pseudoElement);
    for (const frame of a.effect.getKeyframes())
      for (const p of Object.keys(frame)) {
        if (/^(offset|computedOffset|easing|composite)$/.test(p)) continue;
        const name = p.startsWith("--") ? p : p === "cssFloat" ? "float" : p.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
        const v = now.getPropertyValue(name);
        if (v) parts.get(pseudoElement).set(name, v);
      }
  }
  return left;
}
const styled = (e, more) => [e.getAttribute("style")?.replace(/;\s*$/, ""), more].filter(Boolean).join(";");
const written = (props) => [...props].map(([n, v]) => `${n}:${v}!important`).join(";");

// ---- Writing

const text = (s) => s.replace(/[&<>\u00a0]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\u00a0": "&nbsp;" })[c]);
const value = (s) => s.replace(/[&"\u00a0]/g, (c) => ({ "&": "&amp;", '"': "&quot;", "\u00a0": "&nbsp;" })[c]);
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
const NEVER = /^(script|noscript|template|base|param|track)$/;
/** Attributes that run something, or that mean nothing without the network they came through. */
const DROPPED = /^(on.*|nonce|integrity|crossorigin|srcset|sizes|loading|decoding|fetchpriority|ping|autofocus|autoplay|srcdoc|http-equiv)$/i;
/** Addresses only this page knows, and what they hold. */
const held = new Map();
const extra = [];
/** Shadow trees and the number of their host. */
const owners = new Map();
let count = 0;

async function hold(address) {
  if (held.has(address)) return;
  held.set(address, "");
  try {
    const blob = await (await fetch(address)).blob();
    held.set(address, await new Promise((done, no) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = no; r.readAsDataURL(blob); }));
  } catch {}
}

function rules(sheet) {
  try { return [...sheet.cssRules]; } catch { return null; }
}

/** The words of a `<style>`: its own, unless scripts have added rules that are not in them. */
function words(style) {
  const now = style.sheet && rules(style.sheet);
  if (!now) return style.textContent;
  try {
    const own = new CSSStyleSheet();
    own.replaceSync(style.textContent);
    if (style.textContent.includes("@import") || own.cssRules.length === now.length) return style.textContent;
  } catch {}
  return now.map((r) => r.cssText).join("\n");
}
const defined = (css) => css.replaceAll(":not(:defined)", ":not(*)").replace(/<\/(?=style)/gi, "<\\/");

/** The sheets of a shadow tree, for a page that has none: they hold inside its host only. */
function scoped(shadow, n) {
  const inside = [];
  const outside = [];
  for (const s of [...shadow.styleSheets, ...(shadow.adoptedStyleSheets ?? [])])
    for (const r of rules(s) ?? []) {
      let css = r.cssText;
      if (/^@(font-face|keyframes|-webkit-keyframes|property|import)/.test(css)) { outside.push(css); continue; }
      if (css.includes("::slotted(")) { outside.push(css.replace(/[^{},]*::slotted\(([^()]*(?:\([^()]*\))*[^()]*)\)/g, `:where([data-live-in~="${n}"]):is($1)`)); continue; }
      css = css.replace(/:host-context\(([^()]*(?:\([^()]*\))*[^()]*)\)/g, ":is($1) :scope").replace(/:host\(([^()]*(?:\([^()]*\))*[^()]*)\)/g, ":scope:is($1)").replace(/:host(?![-\w(])/g, ":scope");
      inside.push(css);
    }
  if (inside.length) outside.push(`@scope ([data-live-host="${n}"]) to ([data-live-in~="${n}"]){${inside.join("\n")}}`);
  return outside.length ? `<style>${defined(outside.join("\n"))}</style>` : "";
}

/** A box as large as what stood there. */
function box(e) {
  const s = getComputedStyle(e);
  const at = `display:${s.display === "inline" ? "inline-block" : s.display};width:${s.width};height:${s.height}`;
  return `<div${attributes(e, { style: styled(e, at) }, /^(src|width|height|poster|allow.*)$/)}></div>`;
}

function picture(e, src) {
  const s = getComputedStyle(e);
  const fit = `width:${s.width};height:${s.height};object-fit:${e.localName === "canvas" ? "fill" : s.objectFit}`;
  return `<img${attributes(e, { src, style: styled(e, fit) }, /^(width|height|poster|controls|loop|muted|playsinline|preload)$/)}>`;
}

function drawn(e, w, h) {
  if (!w || !h) return null;
  try {
    if (e.localName === "canvas") return e.toDataURL();
    const c = document.createElement("canvas");
    [c.width, c.height] = [w, h];
    c.getContext("2d").drawImage(e, 0, 0);
    return c.toDataURL("image/jpeg", 0.9);
  } catch {
    return null; // From another site: the browser does not let it be read.
  }
}

/** Videos of another site as they are now: asked for again, so that they can be read, where it allows. */
const frames = new Map();
async function frame(v) {
  const again = document.createElement("video");
  again.crossOrigin = "anonymous";
  again.muted = true;
  again.preload = "auto";
  const once = (name) => new Promise((done, no) => (again.addEventListener(name, done, { once: true }), again.addEventListener("error", no, { once: true })));
  try {
    const here = once("loadeddata");
    again.src = v.currentSrc;
    await here;
    if (v.currentTime > 0) {
      const there = once("seeked");
      again.currentTime = v.currentTime;
      await there;
    }
    const src = drawn(again, again.videoWidth, again.videoHeight);
    if (src) frames.set(v, src);
  } catch {}
  again.removeAttribute("src");
  again.load();
}

function attributes(e, set = {}, without) {
  const all = new Map();
  for (const a of e.attributes) if (!DROPPED.test(a.name) && !without?.test(a.name)) all.set(a.name, a.value);
  for (const k in set) all.set(k, set[k]);
  const moved = left.get(e);
  if (moved) {
    if (moved.has(null)) all.set("style", [all.get("style"), written(moved.get(null))].filter(Boolean).join(";"));
    for (const [pseudo, props] of moved)
      if (pseudo) {
        if (!all.has("data-live-at")) all.set("data-live-at", String(++count));
        extra.push(`[data-live-at="${all.get("data-live-at")}"]${pseudo}{${written(props)}}`);
      }
  }
  let out = "";
  for (let [n, v] of all) {
    if (/^(href|src|action|formaction|xlink:href)$/i.test(n) && /^[\s\x00-\x1f]*(javascript|vbscript|file):/i.test(v)) v = "#";
    if (v.includes("blob:")) for (const [a, d] of held) v = v.replaceAll(a, d);
    out += ` ${n}="${value(v)}"`;
  }
  return out;
}

function children(e) {
  let out = "";
  for (const c of e.childNodes) out += node(c);
  return out;
}

function node(n) {
  if (n.nodeType === Node.TEXT_NODE) return text(n.data);
  if (n.nodeType !== Node.ELEMENT_NODE) return "";
  const e = n;
  const tag = e.localName;
  const html = e.namespaceURI === "http://www.w3.org/1999/xhtml";
  if (!html && tag === "script") return "";
  if (html) {
    if (NEVER.test(tag)) return "";
    const owner = tag === "slot" && owners.get(e.getRootNode());
    if (owner) {
      // What fills it keeps the styles of where it was written, not those of the tree it shows in.
      const given = e.assignedNodes();
      const around = slotted;
      const filled = given.map((g) => ((slotted = g.nodeType === Node.ELEMENT_NODE ? [...around, owner] : []), node(g))).join("");
      slotted = [];
      return given.length ? filled : children(e);
    }
    if (tag === "title") return "";
    // Those of a shadow tree are with its host already, unless they could not be read.
    if (/^(style|link)$/.test(tag) && owners.has(e.getRootNode()) && (!e.sheet || rules(e.sheet))) return "";
    if (tag === "style") return `<style${attributes(e)}>${defined(words(e))}</style>`;
    if (tag === "link") {
      if (!/\bstylesheet\b/i.test(e.rel)) return /\bicon\b/i.test(e.rel) ? `<link${attributes(e)}>` : "";
      if (e.disabled || /\balternate\b/i.test(e.rel) || !e.sheet) return "";
      if (e.href.startsWith("blob:") || e.href.startsWith("data:")) return `<style${attributes(e, {}, /^(rel|href|as|type)$/)}>${defined((rules(e.sheet) ?? []).map((r) => r.cssText).join("\n"))}</style>`;
      // One that waits for a script to be used, as `media="print"` until it is there, is used by now.
      return `<link${attributes(e, { rel: "stylesheet", href: e.href })}>`;
    }
    if (tag === "meta" && (e.httpEquiv || !/^(viewport|description|theme-color)$/i.test(e.name))) return "";
    if (tag === "source" && e.parentElement?.localName === "picture") return "";
    if (/^(iframe|frame|object|embed)$/.test(tag)) return box(e);
    if (tag === "canvas") {
      const now = drawn(e, e.width, e.height);
      const src = now && blank(now, e.width, e.height) ? (looked.get(e)?.src ?? now) : now;
      return src ? picture(e, src) : box(e);
    }
    if (tag === "video") {
      const src = (e.readyState >= 2 && drawn(e, e.videoWidth, e.videoHeight)) || frames.get(e) || (e.poster && (held.get(e.poster) || e.poster));
      return src ? picture(e, src) : box(e);
    }
    if (tag === "audio" && !e.controls) return "";
  }
  const set = {};
  if (slotted.length) {
    set["data-live-in"] = slotted.join(" ");
    slotted = [];
  }
  if (tag === "img" && e.currentSrc) {
    set.src = held.get(e.currentSrc) || e.currentSrc;
    // Without `srcset`, a picture for a sharper screen would show at its full size.
    if (e.hasAttribute("srcset") || e.parentElement?.localName === "picture") {
      const s = getComputedStyle(e);
      if (!e.hasAttribute("width") && !e.hasAttribute("height") && e.naturalWidth) {
        set.width = String(Math.round(e.naturalWidth));
        set.height = String(Math.round(e.naturalHeight));
        set.style = styled(e, `width:${s.width};height:${s.height}`);
      }
    }
  }
  if (tag === "input" && !/^(password|file|hidden)$/.test(e.type)) {
    if (/^(checkbox|radio)$/.test(e.type)) return `<input${attributes(e, e.checked ? { checked: "" } : {}, /^checked$/)}>`;
    if (e.value) set.value = e.value;
  }
  if (tag === "option") return `<option${attributes(e, e.selected ? { selected: "" } : {}, /^selected$/)}>${children(e)}</option>`;
  if (tag === "textarea") return `<textarea${attributes(e)}>\n${text(e.value)}</textarea>`;
  const shadow = e.shadowRoot;
  if (shadow) {
    const n = String(++count);
    owners.set(shadow, n);
    set["data-live-host"] = n;
    return `<${tag}${attributes(e, set)}>${scoped(shadow, n)}${children(shadow)}</${tag}>`;
  }
  const name = e.tagName === e.localName.toUpperCase() ? tag : e.tagName;
  return VOID.test(tag) && html ? `<${name}${attributes(e, set)}>` : `<${name}${attributes(e, set)}>${children(e)}</${name}>`;
}

// ----

await still(400, 5000);
// A page of the app's own, run for what its scripts write: as it stands.
if (OWN) return JSON.stringify({ address: location.href, base: document.baseURI, title: document.title, width: innerWidth, height: root.scrollHeight, html: root.outerHTML });
uncover();
await visit();
await within(document.fonts.ready, 4000);
await still(500, 4000);
uncover();

/** The hosts whose slot the next element fills. */
let slotted = [];
// An answer with nothing in it, as the gate gives for an address it keeps closed.
if (!document.body?.childNodes.length) return "nothing";
const left = ended();
const known = [...document.querySelectorAll("*")].flatMap((e) => [e.currentSrc, e.src, e.poster, e.getAttribute("style")]);
for (const s of known) if (typeof s === "string") for (const m of s.matchAll(/blob:[^\s"')]+/g)) await within(hold(m[0]), 3000);

const videos = [...document.querySelectorAll("video")].filter((v) => /^https?:/.test(v.currentSrc) && !(v.readyState >= 2 && drawn(v, v.videoWidth, v.videoHeight)));
await within(Promise.all(videos.slice(0, 12).map(frame)), 5000);

const body = node(document.body);
const head = [...document.head.children].map((e) => node(e)).join("\n");
const late = (document.adoptedStyleSheets ?? []).map((s) => (rules(s) ?? []).map((r) => r.cssText).join("\n")).concat(extra).filter(Boolean);
const doctype = document.compatMode === "BackCompat" ? "" : "<!doctype html>";
return JSON.stringify({
  address: location.href,
  base: document.baseURI,
  title: document.title,
  // That asked for: a few pixels let out to the side do not make a page wider.
  width: innerWidth,
  height: Math.min(Math.max(root.scrollHeight, document.body.scrollHeight), LONGEST_PAGE),
  html: `${doctype}<html${attributes(root)}><head><meta charset="utf-8"><title>${text(document.title)}</title>\n${head}${late.length ? `<style>${defined(late.join("\n"))}</style>` : ""}</head>${body}</html>`,
});
