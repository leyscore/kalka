// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// The page of a Kalka Cloud: signs the app in to a workspace with the session the Cloud gave this browser, and keeps the
// address, the title and the person's settings. `crates/app/src/cloud.rs` is the other side.
//
// The Cloud opens the page with `#kalka-server=<address>/w/<workspace>&code=<one-time code>&open=<document|new>`, and
// `&frame=1440x900&name=Desktop` for a new one. A document that is open is in the address as `#w=<workspace>&open=<document>`.
const WORKSPACE = /^[a-z0-9]{16}$/, DOCUMENT = /^[\w-]{1,64}$/, SETTINGS = "kalka-settings", CONSOLE = "/console";
const base = document.title;
let app, at, unsaved = false;

const post = (to, what, headers = {}) =>
  fetch(to, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(what) });

async function enter(server, code) {
  const r = await post(`${server}/api/auth/exchange`, { code });
  if (!r.ok) return null;
  const { token, user } = await r.json();
  return { url: server, token, user };
}
/** A session of a workspace, or of the one the Cloud chooses. `null` when nobody is signed in. */
async function open(workspace) {
  const r = await post("/api/cloud/app/session", workspace ? { workspace } : {}, { "x-kalka-app": "1" });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Kalka Cloud did not open the workspace.");
  const s = await r.json();
  const got = await enter(`${location.origin}/w/${s.workspace}`, s.code);
  if (!got) throw new Error("Kalka Cloud did not open the workspace.");
  return { ...got, workspace: s.workspace, server: s.workspaces.find((w) => w.id === s.workspace)?.name ?? "Kalka Cloud" };
}

/** Asks before a link signs the person in where their own account cannot go: anyone can send one. */
function agrees(place, words) {
  place.hidden = false;
  place.style.pointerEvents = "auto";
  place.textContent = "";
  return new Promise((done) => {
    const box = document.createElement("div"), end = (yes) => { place.textContent = ""; place.style.pointerEvents = ""; done(yes); };
    const said = Object.assign(document.createElement("p"), { textContent: words });
    const press = (textContent, yes) => {
      const b = Object.assign(document.createElement("button"), { textContent });
      b.style.cssText = "margin: 0 4px; padding: 8px 14px; border: 0; border-radius: 8px; font: inherit; cursor: pointer; background: #2b2d33; color: #fff";
      b.addEventListener("click", () => end(yes));
      return b;
    };
    box.append(said, press("Open it", true), press("Stay in my workspace", false));
    place.append(box);
  });
}

/** What the app opens with. `null` when the person has to sign in first: the page is leaving. */
export async function begin(place) {
  if (!WebAssembly.Suspending) {
    // Without it the page can wait for nothing: no live room, and what others do in a file meanwhile would be lost.
    place.hidden = false;
    place.textContent = "Kalka Cloud needs a newer browser: Chrome or Edge 137, Firefox 153, Safari 27, or later. The desktop app opens the same files.";
    return null;
  }
  const asked = new URLSearchParams(location.hash.slice(1));
  // The code works once, and is nobody else's business.
  history.replaceState(null, "", "/");
  const link = asked.get("kalka-server"), code = asked.get("code") ?? "";
  const of = link ? /^\/w\/([a-z0-9]{16})\/?$/.exec(URL.canParse(link) && new URL(link).origin === location.origin ? new URL(link).pathname : "")?.[1] : asked.get("w");
  const wanted = WORKSPACE.test(of ?? "") ? of : undefined;
  let s = await open(wanted);
  if (link && wanted && s?.workspace !== wanted && /^[a-f0-9]{64}$/.test(code)) {
    const yes = !s || await agrees(place, "This link opens a workspace your account is not in. Open it only if you trust who sent it.");
    const got = yes && await enter(`${location.origin}/w/${wanted}`, code);
    if (got) s = { ...got, workspace: wanted, server: "Kalka Cloud" };
  }
  if (!s) {
    location.replace(CONSOLE);
    return null;
  }
  at = s.workspace;
  const what = asked.get("open") ?? "", size = /^(\d{1,5})x(\d{1,5})$/.exec(asked.get("frame") ?? "");
  const how = { ...s };
  if (DOCUMENT.test(what) && (!wanted || at === wanted)) how.open = what;
  if (how.open && how.open !== "new") {
    const r = await fetch(`${s.url}/api/documents/${how.open}`, { credentials: "omit", headers: { authorization: `Bearer ${s.token}` } }).catch(() => null);
    how.name = (r?.ok && (await r.json()).name) || "";
  }
  if (how.open === "new" && size) Object.assign(how, { frame: [+size[1], +size[2]], name: (asked.get("name") ?? "").trim().slice(0, 60) });
  // Words for the AI cost credits: only the Cloud's own page may send them, which shows by its code for this person.
  const words = how.open === "new" && link && at === wanted && /^[a-f0-9]{64}$/.test(code) ? (asked.get("prompt") ?? "").trim().slice(0, 4000) : "";
  if (words && (await enter(s.url, code))?.user?.id === s.user.id) how.prompt = words;
  // Kalka AI is the workspace's, for those who may change its files.
  const ai = s.user?.role === "viewer" ? null : await fetch(`/api/cloud/workspaces/${at}/ai`, { credentials: "same-origin", headers: { "x-kalka-app": "1" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (ai?.ready) how.ai = { url: `${location.origin}/api/cloud/workspaces/${at}/ai`, models: ai.models };
  // Build asks sites through the Cloud, for those who may change files, on a paid plan.
  const build = await fetch(`/api/cloud/workspaces/${at}/build`, { credentials: "same-origin", headers: { "x-kalka-app": "1" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (s.user?.role === "viewer") how.build = { closed: "role" };
  else if (build?.ready) how.build = { url: `${location.origin}/api/cloud/workspaces/${at}/build`, sites: build.sites, machine: build.machine };
  else if (build?.plan === "free") how.build = { closed: "plan" };
  let settings;
  try { settings = localStorage.getItem(SETTINGS) ?? undefined; } catch { /* This browser keeps nothing. */ }
  how.fresh = !settings;
  return [JSON.stringify(how), settings];
}

export function tie(program) {
  app = program;
}
addEventListener("beforeunload", (e) => { if (unsaved) e.preventDefault(); });

let asking = false, waits = false;
async function again() {
  if (asking) return;
  asking = true;
  try {
    const s = await open(at);
    if (s && s.workspace === at) {
      removeEventListener("focus", again);
      waits = false;
      app.signed_in(JSON.stringify(s));
    } else {
      // Signed in again in another tab, the person comes back to this one, with what they were doing.
      if (!waits) app.signed_in("");
      waits = true;
      addEventListener("focus", again);
    }
  } catch {
    setTimeout(again, 15_000);
  } finally {
    asking = false;
  }
}

export const ways = {
  unsaved: (some) => { unsaved = some; },
  shows: (id, name) => {
    document.title = name ? `${name} | ${base}` : base;
    history.replaceState(null, "", id ? `/#w=${at}&open=${id}` : "/");
  },
  signIn: () => void again(),
  toConsole: () => void window.open(CONSOLE, "_blank", "noopener"),
  keeps: (settings) => {
    // The keys of services are never among them, nor whose documents were open.
    try {
      const { account, copied, recent, keys, served, ...mine } = JSON.parse(settings);
      localStorage.setItem(SETTINGS, JSON.stringify(mine));
    } catch { /* This browser keeps nothing. */ }
  },
};
