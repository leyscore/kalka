// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Kalka made with Electron, up to 0.3: what a person had set there, for them to find it here. Its folder is only
//! read. A setting that was never touched is left out, so that the usual values are those of this app; one that cannot
//! be read does not cost the others.
mod cloned;
mod shelf;
mod talks;
mod vault;

use crate::links::{Auth, LIBRARIES, Link, link_address};
use crate::models::{Maker, Served, Speech};
use crate::prefs::*;
use crate::skills::{OwnSkill, slug};
use base64::{Engine, prelude::BASE64_STANDARD};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Where its pages were, for Chromium.
const PAGES: &str = "kalka-app://app";
/// The same, as the folder of its databases says it.
const ORIGIN: &str = "kalka-app_app_0";
/// A photo larger than this was not written by Kalka.
const MOST_PHOTO: usize = 8 << 20;
const MOST_KEYS: u64 = 4 << 20;

pub struct Former {
    folder: PathBuf,
    /// What its pages kept, by name.
    kept: BTreeMap<String, String>,
}

/// A key it had, as the system sealed it.
pub struct SealedKey {
    /// Whose it is, as the person knows it.
    pub of: String,
    /// What this app keeps it under.
    pub names: Vec<String>,
    /// Several are written one under the other.
    pub sealed: Vec<Vec<u8>>,
}

/// A version of a library it had, its layers under the names they had there.
pub struct FormerVersion {
    /// What it says of itself: `libraryId`, `revisionId`, `assets` and so on.
    pub manifest: Value,
    /// When, in seconds since 1970.
    pub at: u64,
    pub graph: Value,
    /// The bytes the layers name, each by `{"$bytes": n}`.
    pub bytes: Vec<Vec<u8>>,
}
/// What was made there, beside the documents.
pub struct FormerWork(vault::Vault);
impl FormerWork {
    /// Something was kept there, without reading it.
    pub fn is_in(folder: &Path) -> bool {
        kalka_here::is_dir(&folder.join("IndexedDB").join(format!("{ORIGIN}.indexeddb.leveldb")))
    }
    /// `None` when nothing was kept. It reads files, some of them long: for a thread.
    pub fn open(folder: &Path) -> Option<FormerWork> {
        vault::Vault::open(folder, ORIGIN).map(FormerWork)
    }
    /// The conversations about each document that is a file, the oldest first, as this app writes its own: the last
    /// `most` of each. `goes` says whether to go on.
    pub fn talks(&self, most: usize, goes: &dyn Fn() -> bool) -> BTreeMap<PathBuf, Vec<Value>> {
        talks::read(&self.0, most, goes)
    }
    /// Each version of the libraries published on this computer. They come one at a time, as each has its pictures.
    /// `each` says whether to go on; `has`, by library and version, passes over one without opening it. Says how many
    /// could not be read.
    pub fn libraries(&self, has: &dyn Fn(&str, &str) -> bool, each: &mut dyn FnMut(FormerVersion) -> bool) -> usize {
        let skip = |k: &[String]| matches!(k, [library, id] if has(library, id));
        self.0.each("kalka-libraries", "revisions", &skip, &mut |_, mut v, bytes| {
            let of = &mut v["revision"];
            let (manifest, graph) = (of["manifest"].take(), of["graph"].take());
            let at = word(&manifest["publishedAt"]).and_then(seconds).and_then(|s| s.try_into().ok()).unwrap_or(0);
            each(FormerVersion { manifest, at, graph, bytes })
        })
        .unwrap_or(0)
    }
}

/// A value that is there and not empty.
fn word(v: &Value) -> Option<&str> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty())
}
fn list(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}
fn words(v: &Value) -> Vec<String> {
    list(v).filter_map(word).map(Into::into).collect()
}
/// `set` is given what `v` stands for, unless it is the usual value there or none this app knows.
fn choose<T: Copy>(v: &Value, all: &[(&str, T)], set: &mut T) {
    if let Some((_, t)) = all.iter().find(|(n, _)| Some(*n) == v.as_str()) {
        *set = *t
    }
}
fn differs(v: &Value, usual: bool, set: &mut bool) {
    if v.as_bool() == Some(!usual) {
        *set = !usual
    }
}

/// `2026-12-25T08:30:00.000Z`, in seconds.
fn seconds(date: &str) -> Option<i64> {
    let n = |a: usize, b: usize| date.get(a..b)?.parse::<i64>().ok();
    let (y, m, d) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    // Years begin in March: the day that comes and goes is their last.
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    let days = y * 365 + y.div_euclid(4) - y.div_euclid(100) + y.div_euclid(400) + (m * 153 + 2) / 5 + d - 1 - 719_468;
    Some(days * 86_400 + n(11, 13)? * 3600 + n(14, 16)? * 60 + n(17, 19)?)
}

impl Former {
    /// It reads files: for a thread, or before the window opens. `None` when it was never used here.
    pub fn read(folder: &Path) -> Option<Former> {
        let kept = shelf::read(&folder.join("Local Storage").join("leveldb"), PAGES)?;
        (!kept.is_empty()).then(|| Former { folder: folder.into(), kept })
    }
    fn text(&self, name: &str) -> Option<&str> {
        self.kept.get(name).map(|s| s.trim()).filter(|s| !s.is_empty())
    }
    fn json(&self, name: &str) -> Value {
        self.text(name).and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default()
    }

    /// Everything but the keys, in the settings of someone who has none here.
    pub fn give(&self, p: &mut Prefs) {
        self.person(p);
        self.preferences(p);
        self.around(p);
        self.models(p);
        self.agents(p);
        self.links(p);
        self.files(p)
    }

    fn person(&self, p: &mut Prefs) {
        let s = |n: &str| Value::from(self.text(n).unwrap_or_default());
        choose(&s("kalka:theme"), &[("dark", Theme::Dark), ("light", Theme::Light), ("auto", Theme::Auto)], &mut p.theme);
        if let Some(l) = self.text("kalka-locale").and_then(|l| l.split('-').next()).filter(|l| l.len() == 2) {
            p.language = l.into()
        }
        if let Some(n) = self.text("op-collab-name") {
            p.name = n.chars().filter(|c| !c.is_control()).take(40).collect()
        }
        // The creature and its colour go together.
        if let Some(seed) = self.text("kalka:avatar-seed").filter(|s| s.len() <= 64) {
            p.seed = seed.into();
            p.color = self.json("kalka:collab-color").as_u64().map_or(0, |n| (n % 8) as u32)
        }
        let a = self.json("kalka:server:account");
        if let (Some(url), Some(id)) = (word(&a["url"]), word(&a["user"]["id"])) {
            let s = |v: &Value| word(v).unwrap_or_default().to_string();
            let u = &a["user"];
            p.account = Account { url: url.trim_end_matches('/').into(), server: s(&a["serverName"]), id: id.into(), name: s(&u["name"]), email: s(&u["email"]), role: s(&u["role"]) }
        }
    }

    fn preferences(&self, p: &mut Prefs) {
        let all = self.json("kalka:preferences:v1");
        let (flow, looks, chat) = (&all["workflow"], &all["appearance"], &all["chat"]);
        choose(&flow["focus"], &[("design", WithAi::Without), ("ai", WithAi::First)], &mut p.with_ai);
        differs(&flow["agentBreakpoints"], false, &mut p.add_small_screens);
        differs(&flow["autoPrototype"], true, &mut p.add_links);
        choose(&looks["animations"], &[("off", Animations::Off)], &mut p.animations);
        differs(&looks["reduceAgentAnimations"], false, &mut p.still_agents);

        choose(&chat["access"], &[("read", Access::Look), ("auto", Access::Auto), ("full", Access::Full)], &mut p.access);
        choose(&chat["web"], &[("off", Web::Off), ("on", Web::On)], &mut p.web);
        if let Some(n @ 2..=6) = chat["agentsAtOnce"].as_u64() {
            p.agents_at_once = n as u32
        }
        differs(&chat["agentOwnSkills"], false, &mut p.computer_skills);
        if let Some(l) = chat["firstLibrary"].as_str().and_then(|n| LIBRARIES.iter().skip(1).find(|l| l.name.eq_ignore_ascii_case(n))) {
            p.first_library = l.name.into()
        }
        choose(&chat["reasoningDisplay"], &[("while-thinking", Reasoning::WhileThinking), ("expanded", Reasoning::Open)], &mut p.reasoning);
        if let Some(n @ 1..=1000) = chat["maxAgentSteps"].as_u64() {
            p.agent_steps = n as u32
        }
        choose(&chat["changePreviewSize"], &[("off", Pictures::Off), ("small", Pictures::Small), ("large", Pictures::Large)], &mut p.change_pictures);
        choose(&chat["runTimeLimit"], &[("2m", 2), ("10m", 10)], &mut p.agent_minutes);

        let mut hears = "";
        choose(&all["dictation"]["engine"], &[("computer", "computer"), ("openai", "model-openai"), ("elevenlabs", "elevenlabs"), ("groq", "groq")], &mut hears);
        p.dictation = hears.into();
        differs(&all["recovery"]["enabled"], true, &mut p.keep_unsaved);

        let edit = &all["editing"];
        differs(&edit["snapping"]["geometry"], true, &mut p.snap_points);
        differs(&edit["snapping"]["objects"], true, &mut p.snap_objects);
        differs(&edit["snapping"]["pixelGrid"], true, &mut p.snap_pixels);
        differs(&edit["keepToolSelected"], false, &mut p.keep_tool);
        differs(&edit["renameDuplicates"], false, &mut p.number_copies);
        for (name, set) in [("small", &mut p.nudge), ("large", &mut p.big_nudge)] {
            if let Some(n) = edit["nudge"][name].as_f64().filter(|n| (0.01..=1000.0).contains(n)) {
                *set = n as f32
            }
        }
        choose(&all["rendering"]["canvasBackground"], &[("document", true)], &mut p.page_background);

        let check = &all["designCheck"];
        differs(&check["showOnCanvas"], false, &mut p.issue_marks);
        if let Some(n @ ("strict" | "accessibility")) = check["preset"].as_str() {
            p.issue_rules = n.into()
        }
        p.issue_rules_off = words(&check["disabledRules"]);

        let mut code = "";
        choose(&all["code"]["defaultSource"], &[("design-jsx", "jsx"), ("tailwind-jsx", "tailwind")], &mut code);
        p.code = code.into();

        let who = &all["onboarding"]["profile"];
        let s = |v: &Value| word(v).unwrap_or_default().to_string();
        (p.job, p.team_size, p.heard_from) = (s(&who["job"]), s(&who["teamSize"]), s(&who["source"]))
    }

    /// Where things were, and what this computer did.
    fn around(&self, p: &mut Prefs) {
        let l = self.json("kalka:workspace-layout");
        choose(&l["toolbar"], &[("top", Edge::Top), ("left", Edge::Left), ("right", Edge::Right)], &mut p.tools);
        for (side, stand, boxed, card) in [("left", &mut p.left, "leftBox", &mut p.left_card), ("right", &mut p.right, "rightBox", &mut p.right_card)] {
            choose(&l[side], &[("floating", Stand::Floating), ("hidden", Stand::Hidden)], stand);
            let n = |n: &str| l[boxed][n].as_f64().filter(|n| (0.0..=8000.0).contains(n)).map(|n| n as f32);
            if let (Some(x), Some(y), Some(w), Some(h)) = (n("x"), n("y"), n("width"), n("height"))
                && *stand == Stand::Floating
            {
                *card = Card { x, y, w: w.max(220.0), h: h.max(200.0) }
            }
        }
        differs(&l["islands"], false, &mut p.wide);
        p.home_rows = self.text("kalka:home-files-view") == Some("list");
        differs(&self.json("kalka:diagnostics-enabled"), true, &mut p.keep_events);
        differs(&self.json("kalka:usage-enabled"), true, &mut p.keep_usage);
        differs(&self.json("op-online-fonts-enabled"), true, &mut p.online_fonts);
        differs(&self.json("op-font-providers")["google"], true, &mut p.google_fonts);
        p.icon_set = self.text("kalka:icon-set").unwrap_or_default().into();
        p.icons_used = words(&self.json("kalka:recent-icons"));
        p.draw_image = self.text("kalka:generate-image:model").filter(|m| *m != "nano-banana-3").unwrap_or_default().into();
        p.draw_svg = self.text("kalka:generate-svg:model").filter(|m| *m != "arrow-2.5").unwrap_or_default().into();
        let s = &self.json("kalka:storage:preferences")["s3-compatible"];
        if let (Some(at), Some(bucket)) = (word(&s["endpoint"]), word(&s["bucket"])) {
            p.storage = if at.contains("://") { at.trim_end_matches('/').into() } else { format!("https://{}", at.trim_end_matches('/')) };
            p.storage_bucket = bucket.into();
            p.storage_region = word(&s["region"]).unwrap_or_default().into()
        }
    }

    /// The way to a service, before its model is known. `None` for what this app does not have.
    fn way(connection: &Value) -> Option<Served> {
        let (by, address) = (word(&connection["providerID"])?, word(&connection["customBaseURL"]));
        let speech = match by {
            "anthropic" | "anthropic-compatible" => Speech::Messages,
            _ if connection["customAPIType"].as_str() == Some("responses") => Speech::Responses,
            _ => Speech::Completions,
        };
        let server = |a: &str| Served { address: a.into(), speech, ..Served::default() };
        match (Maker::of(by), address) {
            (Some(m), None) => Some(Served { maker: m.id.into(), ..Served::default() }),
            // A maker reached by another door is a server of the person's: its key goes nowhere else.
            (Some(_), Some(a)) => Some(server(a)),
            (None, Some(a)) if by.ends_with("-compatible") => Some(server(a)),
            _ => None,
        }
        .filter(|s| s.maker().is_some() || crate::base_of(&s.address).is_some())
    }

    fn models(&self, p: &mut Prefs) {
        let all = self.json("kalka:ai-model-settings");
        let chosen = self.json("kalka:agent-choices");
        // What this app calls each of them, and how much it was asked to think.
        let mut ids: BTreeMap<&str, (String, &str)> = BTreeMap::new();
        for m in list(&all["models"]) {
            let Some(id) = word(&m["id"]) else { continue };
            let Some(c) = list(&all["connections"]).find(|c| word(&c["id"]).is_some() && c["id"] == m["connectionId"]) else { continue };
            let agent = |name: &str| chosen[name]["effort"].as_str().unwrap_or_default();
            match c["providerID"].as_str() {
                Some("acp:claude-code") => {
                    // It was told by a full name there, or a short one.
                    let was = chosen["claude-code"]["model"].as_str().unwrap_or_default();
                    let model = ["opus", "sonnet", "haiku", "fable"].into_iter().find(|f| was.contains(f)).unwrap_or_default();
                    ids.insert(id, (format!("claude:{model}"), agent("claude-code")));
                }
                Some("acp:codex") => _ = ids.insert(id, ("codex:".into(), agent("codex"))),
                _ => {
                    let (Some(way), Some(model)) = (Self::way(c), word(&m["customModelID"]).or(word(&m["modelID"]))) else { continue };
                    let sees = list(&m["capabilities"]).any(|c| c == "vision");
                    let most = m["maxOutputTokens"].as_u64().filter(|n| *n != 16_384).and_then(|n| n.try_into().ok()).unwrap_or(0);
                    let mut s = Served { id: id.into(), model: model.into(), sees, most, ..way };
                    // Its usual name follows the language and the versions of the app.
                    if let Some(name) = word(&m["name"]).filter(|n| *n != s.shown()) {
                        s.name = name.into()
                    }
                    p.served.push(s);
                    ids.insert(id, (format!("key:{id}"), m["thinkingLevel"].as_str().unwrap_or_default()));
                }
            }
        }
        let of = |role: &str| all["assignments"][role].as_str().and_then(|id| ids.get(id));
        if let Some((id, effort)) = of("design") {
            p.design_model = id.clone();
            if let "low" | "medium" | "high" | "xhigh" | "max" = *effort {
                p.effort = (*effort).into()
            }
        }
        for (role, set) in [("team", &mut p.team_model), ("review", &mut p.review_model), ("fast", &mut p.small_model), ("vision", &mut p.reading_model)] {
            *set = of(role).map(|o| o.0.clone()).unwrap_or_default()
        }

        for a in list(&self.json("kalka:automatic-agents")) {
            let (Some(id), Some(name), Some(task)) = (word(&a["id"]), word(&a["name"]), word(&a["task"])) else { continue };
            let mut web = OwnWeb::Chat;
            choose(&a["web"], &[("off", OwnWeb::Off), ("on", OwnWeb::On)], &mut web);
            p.automatic.push(Automatic {
                id: id.into(),
                name: name.into(),
                // One of the morning worked in the document that was opened. Here it would begin by itself, at an hour
                // nobody chose: it waits to be asked.
                when: if a["when"].as_str() == Some("ready") { When::Ready } else { When::Asked },
                draws: a["access"].as_str() == Some("draw"),
                model: a["modelId"].as_str().and_then(|m| ids.get(m)).map(|o| o.0.clone()).unwrap_or_default(),
                web,
                task: task.into(),
                ..Automatic::default()
            })
        }
    }

    fn agents(&self, p: &mut Prefs) {
        let s = self.json("kalka:skills:v1");
        for (name, text) in s["own"].as_object().into_iter().flatten() {
            let name = slug(name);
            if let (false, Some(text)) = (name.is_empty() || p.own_skills.iter().any(|s| s.name == name), word(text)) {
                p.own_skills.push(OwnSkill { name, text: text.into() })
            }
        }
        p.skills_off = words(&s["disabled"]);
        let tools = self.json("kalka:ai:tool-access");
        p.tools_off = tools.as_object().into_iter().flatten().filter(|(_, on)| on.as_bool() == Some(false)).map(|(n, _)| n.clone()).collect()
    }

    fn links(&self, p: &mut Prefs) {
        for c in list(&self.json("kalka:mcp-connections")["connections"]) {
            let (Some(id), Some(name), how) = (word(&c["id"]), word(&c["name"]), &c["transport"]) else { continue };
            let auth = c["authentication"]["type"].as_str();
            let mut l = Link { id: id.into(), name: name.into(), on: c["enabled"].as_bool() == Some(true), ..Link::default() };
            if let Some(url) = word(&how["url"]).and_then(link_address) {
                l.url = url;
                choose(&c["authentication"]["type"], &[("bearer", Auth::Token), ("oauth", Auth::Browser)], &mut l.auth)
            } else if let Some(program) = word(&how["command"]) {
                let all = std::iter::once(program).chain(list(&how["args"]).filter_map(Value::as_str));
                l.command = all.map(quoted).collect::<Vec<_>>().join(" ");
                if auth == Some("env") {
                    l.auth = Auth::Env
                }
            } else {
                continue;
            }
            p.links.push(l)
        }
    }

    fn files(&self, p: &mut Prefs) {
        for f in list(&self.json("kalka:recent-documents")) {
            let path = f["path"].as_str().filter(|p| f["kind"] == "local" && Path::new(p).is_absolute());
            if let (Some(path), Some(at)) = (path, f["updatedAt"].as_str().and_then(seconds)) {
                p.recent.push(Recent { path: path.into(), at })
            }
        }
    }

    /// The picture the person chose, as a file.
    pub fn photo(&self) -> Option<Vec<u8>> {
        let (head, data) = self.text("kalka:avatar-photo")?.split_once(',')?;
        (head.starts_with("data:image/") && head.ends_with(";base64") && data.len() < MOST_PHOTO).then(|| BASE64_STANDARD.decode(data).ok())?
    }

    /// The keys it has that would be of use here and are not here yet. They stay sealed.
    pub fn keys(&self, p: &Prefs) -> Vec<SealedKey> {
        let file = self.folder.join("credentials.json");
        let small = kalka_here::fs::metadata(&file).is_ok_and(|m| m.len() < MOST_KEYS);
        let all: Map<String, Value> = small.then(|| kalka_here::fs::read(file).ok()).flatten().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let sealed = |of: &str, profile: &str, field: &str| BASE64_STANDARD.decode(all.get(&format!("v1:{of}:{profile}:{field}"))?.as_str()?).ok().filter(|b| !b.is_empty());
        let mut found: Vec<SealedKey> = vec![];
        let mut add = |of: &str, names: &[String], sealed: Option<Vec<Vec<u8>>>| {
            let new: Vec<String> = names.iter().filter(|n| !p.keys.contains(n) && !found.iter().any(|k| k.names.contains(n))).cloned().collect();
            if let (false, Some(sealed)) = (new.is_empty(), sealed) {
                found.push(SealedKey { of: of.into(), names: new, sealed })
            }
        };
        let one = |of: &str, profile: &str, field: &str| sealed(of, profile, field).map(|k| vec![k]);

        for c in list(&self.json("kalka:ai-model-settings")["connections"]) {
            let (Some(by), Some(profile), Some(way)) = (word(&c["providerID"]), word(&c["credentialProfileId"]), Self::way(c)) else { continue };
            let name = way.key_name();
            // Kept for a model there is; OpenAI's also hears, and OpenRouter's also draws.
            let mut names = vec![];
            if p.served.iter().any(|s| s.key_name() == name) || name == "model-openai" {
                names.push(name.clone())
            }
            // It stands in for one given for drawing.
            if name == "model-openrouter" && !all.contains_key("v1:vectorize-openrouter:default:api-key") {
                names.push("openrouter".into())
            }
            let host = way.address.split("://").last().and_then(|a| a.split('/').next()).unwrap_or_default();
            add(way.maker().map_or(host, |m| m.name), &names, one(by, profile, "api-key"))
        }
        for (id, name) in [("openrouter", "OpenRouter"), ("fal", "fal.ai"), ("recraft", "Recraft"), ("quiver", "Quiver")] {
            add(name, &[id.into()], one(&format!("vectorize-{id}"), "default", "api-key"))
        }
        for (id, name) in [("elevenlabs", "ElevenLabs"), ("groq", "Groq"), ("pexels", "Pexels")] {
            add(name, &[id.into()], one(id, "default", "api-key"))
        }
        add("Unsplash", &["unsplash".into()], one("unsplash", "default", "access-key"));
        for l in &p.links {
            // A sign-in in the browser is made again: this app is another one for the service.
            let field = match l.auth {
                Auth::Token => "bearer-token",
                Auth::Env => "env",
                _ => continue,
            };
            add(&l.name, &[l.key_name()], one("mcp", &l.id, field))
        }
        // A key goes to the server and the bucket it was given for.
        if !p.account.url.is_empty() && self.json("kalka:server:account")["url"].as_str().is_some_and(|u| u.trim_end_matches('/') == p.account.url) {
            add(if p.account.server.is_empty() { "Kalka" } else { &p.account.server }, &[p.account.key_name()], one("kalka-server", "default", "token"))
        }
        let mut there = Prefs::default();
        self.around(&mut there);
        if !p.storage.is_empty() && p.storage == there.storage {
            let both = sealed("s3-compatible", "default", "access-key-id").zip(sealed("s3-compatible", "default", "secret-access-key"));
            add(&p.storage_bucket, &["storage".into()], both.map(|(id, secret)| vec![id, secret]))
        }
        found
    }
}

/// A word as [`crate::command_words`] reads it back.
fn quoted(word: &str) -> String {
    let plain = !word.is_empty() && !word.contains(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '\\'));
    match word {
        w if plain => w.into(),
        w if !w.contains('\'') => format!("'{w}'"),
        w => format!("\"{}\"", w.replace('\\', "\\\\").replace('"', "\\\"")),
    }
}

#[cfg(test)]
mod tests;
