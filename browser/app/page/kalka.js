// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// What the page does for the app: the functions of `window.kalka` that `browser/sys/src/page.rs` names, and the events
// that the app does not hear by itself.
import { tie } from "./tasks.js";
const canvas = document.getElementById("kalka");
const word = document.getElementById("word");
const words = document.getElementById("words");
let loads;
const loaded = new Promise((done) => { loads = done; });
let app, came, stopped = false, turn = 0, writing = false, ready = false;

const say = (words) => { word.textContent = words; word.hidden = !words; };

// The page of a Kalka Cloud says so, and has its own ways in.
const cloud = document.querySelector('meta[name="kalka-cloud"]') && (await import("./cloud.js"));

window.kalka = {
  ...cloud?.ways,
  came: (read) => came?.(read),
  visit: (address) => {
    // Asked with "noopener", a browser does not say whether it opened: the page is let go by hand.
    const w = window.open(address, "_blank");
    if (w) w.opener = null;
    return !!w;
  },
  fails: (words) => { console.error(words); stopped = true; came?.(false); say("Kalka stopped. Reload the page to start again."); },
  wants: (letters, tongue) => void lend(letters, tongue).catch(console.error),
  copy: (words) => void navigator.clipboard?.writeText(words).catch(() => {}),
  copyPicture: async (w, h, pixels) => {
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), 0, 0);
    const blob = await c.convertToBlob();
    navigator.clipboard?.write([new ClipboardItem({ [blob.type]: blob })]).catch(() => {});
  },
  language: () => navigator.language || "en",
  wantsCalm: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  pick: (number, ends, many) => {
    const i = Object.assign(document.createElement("input"), { type: "file", accept: ends, multiple: many });
    i.onchange = async () => app.picked(number, await kept(i.files));
    i.oncancel = () => app.picked(number, []);
    i.click();
  },
  writes: (x, y, w, h) => {
    writing = h > 0;
    if (writing) Object.assign(words.style, { left: `${x}px`, top: `${y}px`, fontSize: `${h}px` });
    if (document.activeElement === (writing ? canvas : words)) (writing ? words : canvas).focus({ preventScroll: true });
  },
  give: (name, bytes) => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([bytes])), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  },
};

// A page is not told the fonts of the computer, and the app only brings those of the West. The others are in `letters/`, cut in
// small files: `letters.json` has, for each language, what each file holds. Only those a text needs are fetched.
let read;
const shelves = () => read ??= fetch("./letters/letters.json").then((r) => r.ok ? r.json() : {}).catch(() => ({})).then((all) =>
  Object.entries(all).map(([tongue, files]) => [tongue, files.flatMap((f, i) => f.split(" ").map((r) => {
    const [from, to = from] = r.split("-").map((n) => parseInt(n, 16));
    return [from, to, i];
  }))]));
const lent = new Map();
let lending;
// The letters these languages share are not drawn the same: that of the text goes first, else that of the person.
async function lend(letters, tongue) {
  const own = /[\u3040-\u30ff]/.test(letters) ? "ja" : /[\uac00-\ud7a3]/.test(letters) ? "ko" : "";
  const order = [tongue, own, ...navigator.languages, "zh"].map((l) => l.slice(0, 2).toLowerCase());
  const rank = ([t]) => (order.indexOf(t) + 1) || order.length + 1;
  const all = (await shelves()).sort((a, b) => rank(a) - rank(b));
  const wanted = new Set();
  for (const c of new Set(letters)) {
    const n = c.codePointAt(0);
    for (const [t, held] of all) {
      const at = held.find(([from, to]) => from <= n && n <= to);
      if (at) { wanted.add(`${t}-${at[2]}`); break; }
    }
  }
  const fresh = [...wanted].filter((at) => !lent.has(at)).map((at) => {
    lent.set(at, fetch(`./letters/${at}.woff2`).then(async (r) => r.ok ? new Uint8Array(await r.arrayBuffer()) : null).catch(() => null));
    return at;
  });
  const before = lending;
  lending = (async () => {
    const fonts = await Promise.all(fresh.map((at) => lent.get(at)));
    // One answer after the other: a file may have been asked for by the one before.
    await before;
    await loaded;
    const came = fresh.flatMap((at, i) => fonts[i] ? [[fonts[i], at.split("-")[0]]] : []);
    app.letters(came.map((c) => c[0]), came.map((c) => c[1]), letters);
  })();
  return lending;
}
// Those of a page that is handed over are fetched before it opens: it is never seen without them.
async function lendFor(file) {
  if (!/\.html?$/i.test(file.name)) return;
  const text = await file.text(), letters = [...new Set(text.match(/[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/g) ?? [])].join("");
  if (letters) await lend(letters, text.match(/<html[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? "");
}

// Puts files on the app's disk, and gives their places there.
async function kept(files) {
  const n = ++turn, all = [];
  for (const f of files) {
    const at = app.keep(n, f.name, new Uint8Array(await f.arrayBuffer()));
    if (/\.(zip|dc\.html)$/i.test(f.name) && at) await scripts(at);
    all.push(at);
  }
  return all.filter(Boolean);
}

// The screens of a Claude Design project are made by their scripts. They run in a frame of their own, that has neither this
// page nor the network. When they do not end, the screens are shown as they are without them.
async function scripts(file) {
  for (const logic of [true, false]) {
    const page = app.scripts(file, logic);
    if (!page) return;
    const answer = await apart(page);
    if (answer) return app.ran(file, answer);
  }
}
function apart(page) {
  const rules = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:";
  const tells = `const o = new MutationObserver(() => { const a = document.getElementById("answer"); if (a) { o.disconnect(); parent.postMessage({ answer: a.textContent }, "*"); } }); o.observe(document, { childList: true, subtree: true });`;
  const frame = Object.assign(document.createElement("iframe"), { sandbox: "allow-scripts", tabIndex: -1, ariaHidden: "true" });
  frame.style.cssText = "position: fixed; left: -3000px; top: 0; width: 1440px; height: 900px; border: 0";
  frame.srcdoc = page.replace("<head>", () => `<head><meta http-equiv="Content-Security-Policy" content="${rules}"><script>${tells}</script>`);
  return new Promise((done) => {
    const end = (answer) => { removeEventListener("message", hears); clearTimeout(late); frame.remove(); done(answer); };
    const hears = (e) => e.source === frame.contentWindow && typeof e.data?.answer === "string" && end(e.data.answer);
    const late = setTimeout(end, 15_000);
    addEventListener("message", hears);
    document.body.append(frame);
  });
}

addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => {
  e.preventDefault();
  if (!e.dataTransfer?.files.length) return;
  const files = await kept(e.dataTransfer.files);
  // The app hears nothing of the pointer while something is dragged from elsewhere: it has to know where this falls.
  canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: e.clientX, clientY: e.clientY, pointerId: 1, pointerType: "mouse", bubbles: true }));
  app?.dropped(files);
});

// The app hears of the keys of a paste once the page has what is pasted: the browser only gives it then.
const mac = /^(Mac|iP)/.test(navigator.platform);
let paste = null;
addEventListener("keydown", (e) => {
  if (e.isTrusted && e.code !== undefined && e.key.toLowerCase() === "v" && (mac ? e.metaKey : e.ctrlKey)) {
    paste = e;
    e.stopImmediatePropagation();
  }
}, true);
addEventListener("paste", async (e) => {
  e.preventDefault();
  const d = e.clipboardData, keys = paste;
  paste = null;
  const text = d.getData("text/plain") || undefined, html = d.getData("text/html") || undefined;
  const file = [...d.files].find((f) => f.type.startsWith("image/"));
  let w = 0, h = 0, pixels = new Uint8Array();
  if (file && !html) {
    const b = await createImageBitmap(file).catch(() => null);
    if (b) {
      const c = new OffscreenCanvas(b.width, b.height).getContext("2d");
      c.drawImage(b, 0, 0);
      [w, h, pixels] = [b.width, b.height, new Uint8Array(c.getImageData(0, 0, b.width, b.height).data.buffer)];
    }
  }
  app?.pasted(text, html, w, h, pixels);
  if (!keys) return;
  for (const type of ["keydown", "keyup"]) hear(type, keys);
});

function hear(type, e) {
  const { key, code, location, repeat, metaKey, shiftKey } = e;
  // The key that gives the third sign of the others is Control and Alt on Windows: neither is meant.
  const third = e.getModifierState("AltGraph");
  canvas.dispatchEvent(new KeyboardEvent(type, { key, code, location, repeat, metaKey, shiftKey, ctrlKey: e.ctrlKey && !third, altKey: e.altKey && !third, bubbles: true, cancelable: true }));
}

// A canvas cannot receive an accent made of two keys, nor a method of input. While the person writes, a field that is not
// seen has the keyboard: it keeps what takes several keys, and hands the rest to the canvas.
for (const type of ["keydown", "keyup"]) words.addEventListener(type, (e) => {
  if (e.isComposing || e.keyCode === 229 || e.key === "Dead" || e.key === "Process") return;
  hear(type, e);
  // What the browser does by itself with a key, it does in the field: never here.
  if (type === "keydown") e.preventDefault();
});
words.addEventListener("compositionupdate", (e) => app.typed(e.data, false));
words.addEventListener("compositionend", (e) => {
  app.typed("", false);
  if (e.data) app.typed(e.data, true);
  words.value = "";
});
// Signs that come without a key: the panel of emoji, a phone.
words.addEventListener("input", (e) => {
  if (e.isComposing || e.inputType === "insertCompositionText") return;
  if (e.data) app.typed(e.data, true);
  words.value = "";
});
// For the app, the canvas has the keyboard as long as one of the two has it.
for (const type of ["focus", "blur"]) {
  canvas.addEventListener(type, (e) => {
    if (e.relatedTarget !== words) return;
    e.stopImmediatePropagation();
    if (type === "focus" && writing) queueMicrotask(() => writing && words.focus({ preventScroll: true }));
  }, true);
  words.addEventListener(type, (e) => {
    if (e.relatedTarget !== canvas) canvas.dispatchEvent(new FocusEvent(type));
  });
}

const fit = () => { canvas.width = Math.round(canvas.clientWidth * devicePixelRatio); canvas.height = Math.round(canvas.clientHeight * devicePixelRatio); };

// The program, packed: the page says how much of it is there.
async function program() {
  const got = await fetch("./kalka_browser_bg.wasm.gz");
  if (!got.ok) throw new Error(`The program did not come: ${got.status}`);
  const whole = Number(got.headers.get("content-length"));
  let have = 0;
  const count = new TransformStream({
    transform(part, on) {
      have += part.byteLength;
      if (whole) say(`Opening Kalka, ${Math.min(99, Math.floor((have / whole) * 100))}%`);
      on.enqueue(part);
    },
  });
  const plain = got.body.pipeThrough(count).pipeThrough(new DecompressionStream("gzip"));
  return new Response(plain, { headers: { "content-type": "application/wasm" } });
}

// A document of the page's own folder, or of a site that lets others read it: `?file=` is in the links of kalka.design.
async function fetched(address) {
  try {
    const at = new URL(address, location.href);
    const got = await fetch(at, { credentials: "omit" });
    if (!got.ok) throw new Error(`${at} did not come: ${got.status}`);
    return (await kept([new File([await got.blob()], decodeURIComponent(at.pathname.split("/").pop()))]))[0];
  } catch (e) {
    console.error(e);
  }
}

// kalka.design can hand a file over, to the page in a frame or to the tab it opened: `?handoff=1`.
const SITE = /^https:\/\/kalka\.design$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const site = window.parent !== window ? window.parent : window.opener;
let from;
const tell = (type) => site?.postMessage({ type: `kalka:${type}` }, from ?? "*");
const handed = site && new URLSearchParams(location.search).has("handoff") && new Promise((done) => {
  addEventListener("message", function hears(e) {
    if (e.source !== site || !SITE.test(e.origin) || e.data?.type !== "kalka:open-file" || !(e.data.file instanceof File)) return;
    removeEventListener("message", hears);
    from = e.origin;
    done(e.data);
  });
  tell("ready");
});

async function start() {
  say("Opening Kalka");
  const inside = cloud && (await cloud.begin(word));
  if (cloud && !inside) return;
  say("Opening Kalka");
  const lends = handed && handed.then((g) => lendFor(g.file));
  app = await import("./kalka_browser.js");
  tie(await app.default({ module_or_path: await program() }));
  ready = true;
  loads();
  cloud?.tie(app);
  const asked = new URLSearchParams(location.search).get("file");
  const given = handed && (await handed);
  await lends;
  const document = cloud ? undefined : given ? (await kept([given.file]))[0] : (asked && (await fetched(asked))) || (await fetched("welcome.kalka"));
  if (document && Number.isFinite(given?.width)) app.wide(document, given.width);
  fit();
  // Two frames later, it is on screen.
  if (given) came = (read) => {
    came = null;
    requestAnimationFrame(() => requestAnimationFrame(() => tell(read && !stopped ? "opened" : "open-failed")));
  };
  await app.open(canvas, document, !!given, ...(inside ?? []));
  canvas.focus();
  say("");
}
start().catch((e) => { console.error(e); if (from) tell("open-failed"); say(ready ? "This browser cannot open Kalka: it needs WebGL 2." : "Kalka did not come. Reload the page to try again."); });
