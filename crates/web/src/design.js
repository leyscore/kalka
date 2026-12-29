// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Runs in the system's web view, out of sight and without the web. Turns the components of a Claude
// Design project into plain HTML: a component is markup with `{{holes}}`, and a script whose
// `renderVals()` fills them. What the scripts are is a stranger's: the answer is read as such.
//
// #project is { components: { name: html }, boards: [{ name, w, h }], logic }. The answer, in #answer, is
// a list, for each board: { html, head, lang, title, size, still }.
(async () => {
  const project = JSON.parse(document.getElementById("project").textContent);
  const NESTED = 8;
  let left = 200000;
  let still = new Set();

  // ---- The time of the scripts: it goes at once to five seconds after a board opened

  const OPENED = 5000;
  const born = Date.now();
  let now = 0;
  let timers = [];
  let ids = 0;
  const later = (f, ms, again) => {
    if (typeof f === "function") timers.push({ id: ++ids, f, at: now + Math.max(+ms || 0, again ? 1 : 0), every: again && Math.max(+ms || 0, 1) });
    return ids;
  };
  const forget = (id) => void (timers = timers.filter((t) => t.id !== id));
  const frame = document.body.appendChild(document.createElement("iframe"));
  Object.assign(window, {
    setTimeout: (f, ms, ...a) => later(() => f(...a), ms),
    setInterval: (f, ms, ...a) => later(() => f(...a), ms, true),
    requestAnimationFrame: (f) => later(() => f(now), 16),
    clearTimeout: forget,
    clearInterval: forget,
    cancelAnimationFrame: forget,
    fetch: () => Promise.reject(new TypeError("There is no network here.")),
    matchMedia: (query) => frame.contentWindow.matchMedia(query),
    alert() {},
    confirm: () => false,
    prompt: () => null,
  });
  Date.now = () => born + now;
  performance.now = () => now;
  for (const side of ["innerWidth", "innerHeight"]) Object.defineProperty(window, side, { get: () => frame.contentWindow[side] });

  async function pass() {
    for (let i = 0; i < 5000; i++) {
      // Promises answer between two timers.
      for (let k = 0; k < 5; k++) await null;
      const next = timers.reduce((a, b) => (a && a.at <= b.at ? a : b), null);
      if (!next || next.at > OPENED) return;
      now = next.at;
      if (next.every) next.at += next.every;
      else forget(next.id);
      try {
        next.f();
      } catch {}
    }
  }

  class DCLogic {
    constructor(props) {
      this.props = props ?? {};
      this.state = {};
    }
    setState(change, done) {
      const next = typeof change === "function" ? change(this.state, this.props) : change;
      this.state = { ...this.state, ...next };
      done?.();
    }
    forceUpdate(done) {
      done?.();
    }
  }

  async function values(script, props) {
    [now, timers] = [0, []];
    const Component = new Function("DCLogic", `${script.replace(/^\s*export\s+(default\s+)?/, "")}\nreturn Component`)(DCLogic);
    const it = new Component(props);
    try {
      it.componentDidMount?.();
    } catch {}
    await pass();
    return it.renderVals() ?? {};
  }

  // ---- Components

  const read = new Map();
  function component(called) {
    const name = String(called ?? "").replace(/^\.\//, "").replace(/\.dc\.html$/, "");
    if (!Object.hasOwn(project.components, name)) return null;
    if (read.has(name)) return read.get(name);
    const page = new DOMParser().parseFromString(project.components[name], "text/html");
    const holder = page.querySelector("x-dc") ?? page.body;
    const script = page.querySelector('script[type="text/x-dc"], script[data-dc-script]');
    let tweaks = {};
    try {
      tweaks = JSON.parse(script.dataset.props) ?? {};
    } catch {}
    const sheets = [...page.head.querySelectorAll("style, link"), ...holder.querySelectorAll("helmet style, helmet link")];
    const c = {
      name,
      holder,
      script: script?.textContent.trim() ?? "",
      head: sheets.filter((s) => s.localName === "style" || /\bstylesheet\b/i.test(s.rel)).map((s) => s.outerHTML),
      usual: Object.fromEntries(Object.entries(tweaks).filter(([k, v]) => k[0] !== "$" && v && "default" in Object(v)).map(([k, v]) => [k, v.default])),
      size: [tweaks.$preview?.width, tweaks.$preview?.height],
      lang: page.documentElement.lang,
      title: page.title.trim(),
    };
    read.set(name, c);
    return c;
  }

  // ---- Holes

  /** The name in a text that is one hole and nothing else. */
  const whole = (text) => /^\s*\{\{([^{}]*)\}\}\s*$/.exec(text)?.[1].trim();

  function value(name, scope) {
    if (name === "" || name === "null" || name === "undefined") return null;
    const text = /^(["'])(.*)\1$/s.exec(name);
    if (text) return text[2];
    if (/^(true|false|-?\d+(\.\d+)?)$/.test(name)) return JSON.parse(name);
    const [first, ...rest] = name.split(".").map((p) => p.trim());
    const from = scope.locals.findLast((l) => l[0] === first);
    return rest.reduce((v, k) => v?.[k], from ? from[1] : scope.values[first]);
  }
  const written = (v) => (Array.isArray(v) ? v.map(written).join("") : typeof v === "string" || typeof v === "number" ? String(v) : "");
  const filled = (text, scope) => text.replace(/\{\{([^{}]*)\}\}/g, (_, name) => written(value(name.trim(), scope)));
  const meant = (text, scope) => (whole(text) === undefined ? filled(text, scope) : value(whole(text), scope));

  function css(look) {
    const all = [];
    for (const [k, v] of Object.entries(look)) {
      const name = k.startsWith("--") ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      const text = written(v);
      // A bare number is in pixels, where the property takes no number.
      if (text) all.push(`${name}: ${text}${typeof v === "number" && !k.startsWith("--") && !CSS.supports(name, text) ? "px" : ""}`);
    }
    return all.join("; ");
  }

  /** What an attribute says, `null` to leave it out. */
  function said(name, text, scope) {
    let v = meant(text, scope);
    // These hold as soon as they are there, whatever they say.
    if (whole(text) !== undefined && /^(hidden|disabled|checked|selected|open|required|readonly|multiple|inert)$/.test(name)) v = !!v;
    if (typeof v === "boolean") return /^(aria-|data-|draggable$|spellcheck$|contenteditable$)/.test(name) ? String(v) : v ? "" : null;
    if (typeof v === "object" && v && name === "style") return css(v);
    return typeof v === "string" || typeof v === "number" ? String(v) : null;
  }

  // ---- Drawing

  const inert = document.implementation.createHTMLDocument("");

  /** The room kept for a component that cannot be drawn. */
  function room(n) {
    const box = inert.createElement("div");
    const [w, h] = (n.getAttribute("hint-size") ?? "").split(",").map((v) => v.trim().replace(/^[\d.]+$/, "$&px"));
    if (w) box.style.width = w;
    if (h) box.style.height = h;
    return box;
  }

  async function all(nodes, scope, into, around) {
    for (const n of nodes) {
      if (left-- <= 0) return;
      if (n.nodeType === Node.TEXT_NODE) into.append(filled(n.data, scope));
      else if (n.nodeType === Node.ELEMENT_NODE) await one(n, scope, into, around);
    }
  }

  async function one(n, scope, into, around) {
    const hint = (name) => (scope.ran ? null : n.getAttribute(name));
    switch (n.localName) {
      case "helmet":
      case "script":
      case "template":
        return;
      case "sc-if": {
        const v = meant(n.getAttribute("value") ?? "", scope) ?? (hint("hint-placeholder-val") && meant(hint("hint-placeholder-val"), scope));
        if (v && v !== "false") await all(n.childNodes, scope, into, around);
        return;
      }
      case "sc-for": {
        let list = meant(n.getAttribute("list") ?? "", scope);
        if (list == null && !scope.ran) list = Array(Math.min(+(hint("hint-placeholder-count") ?? 3) || 0, 50)).fill({});
        if (typeof list !== "object" || !list?.[Symbol.iterator]) return;
        let i = 0;
        for (const item of list) {
          if (left <= 0) return;
          await all(n.childNodes, { ...scope, locals: [...scope.locals, [n.getAttribute("as") ?? "item", item], ["$index", i++]] }, into, around);
        }
        return;
      }
      case "dc-import": {
        const c = component(meant(n.getAttribute("name") ?? "", scope));
        if (!c || around.names.includes(c.name) || around.names.length >= NESTED) return into.append(room(n));
        const props = { ...c.usual };
        for (const a of n.attributes) {
          if (a.name === "name" || a.name.startsWith("hint-")) continue;
          const v = meant(a.value, scope);
          if (v !== undefined) props[a.name.replace(/-([a-z])/g, (_, l) => l.toUpperCase())] = v;
        }
        return draw(c, props, into, around);
      }
    }
    // A design system's own component, whose code is not here: what it holds, in a box of its place.
    const foreign = n.localName === "x-import";
    const to = foreign ? inert.createElement("div") : inert.importNode(n, false);
    for (const { name, value: text } of [...n.attributes]) {
      const gone = /^(on|hint-)|^(key|ref)$/.test(name) || (foreign && name !== "style");
      const v = gone ? null : said(name, text, scope);
      if (v !== null) to.setAttribute(name, v);
      else to.removeAttribute(name);
    }
    await all(n.childNodes, scope, to, around);
    into.append(to);
  }

  async function draw(c, props, into, around) {
    for (const s of c.head) around.head.add(s);
    const scope = { values: props, locals: [], ran: !c.script };
    if (c.script && project.logic) {
      try {
        scope.values = await values(c.script, props);
        scope.ran = true;
      } catch {}
    }
    if (!scope.ran) still.add(c.name);
    await all(c.holder.childNodes, scope, into, { ...around, names: [...around.names, c.name] });
  }

  const answer = [];
  for (const b of project.boards) {
    const c = component(b.name);
    const size = [b.w ?? c.size[0], b.h ?? c.size[1]].map((v, i) => (v >= 1 ? +v : [1440, 900][i]));
    [frame.style.width, frame.style.height] = size.map((v) => `${v}px`);
    left = 200000;
    still = new Set();
    const [body, head] = [inert.createElement("div"), new Set()];
    await draw(c, { ...c.usual }, body, { names: [], head });
    answer.push({ html: body.innerHTML, head: [...head].join(""), lang: c.lang, title: c.title, size, still: [...still] });
  }
  const pre = document.createElement("pre");
  pre.id = "answer";
  // Letters that HTML would write in another way are given by their number.
  pre.textContent = JSON.stringify(answer).replace(/[^ -~]|[<>&]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  document.documentElement.replaceChildren(document.createElement("body"));
  document.body.append(pre);
})();
