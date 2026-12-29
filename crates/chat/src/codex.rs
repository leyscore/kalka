// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Codex, with the subscription of the person: started for each turn, going on with the same
//! conversation. It says what it calls once it is whole, so nothing is drawn while it writes.
//!
//! None of the person's own settings are read, only who they are: with them, Codex could use tools that
//! take the mouse.
//!
//! It also makes pictures, which the subscription covers: `picture` asks it for one, and nothing else.
use crate::program::{Line, Program};
use crate::service::{self, Vars};
use crate::{Acts, Ask, Halt, How, News, Tell, Turn, Used, Why};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use kalka_here::Instant;
use std::time::Duration;

/// What it could do that is no part of a design. One version refuses to start at a name that another knows:
/// that name is then left out.
const OFF: &[&str] = &["shell_tool", "unified_exec", "apps", "plugins", "browser_use", "browser_use_external", "computer_use", "image_generation", "multi_agent", "goals", "memories"];

/// Where it keeps what is its own.
fn home() -> Option<PathBuf> {
    let var = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from);
    var("CODEX_HOME").or_else(|| Some(var(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?.join(".codex")))
}
/// The models this computer's Codex offers, as it keeps them for itself: what each is asked by, and its name.
/// None when it never ran, or keeps them in another way. It reads the disk.
pub fn models() -> Vec<(String, String)> {
    let file = home().map(|f| f.join("models_cache.json")).filter(|f| f.metadata().is_ok_and(|m| m.is_file() && m.len() < 8 << 20));
    file.and_then(|f| std::fs::read(f).ok()).map_or(vec![], |b| offered(&b))
}
fn offered(bytes: &[u8]) -> Vec<(String, String)> {
    let v: Value = serde_json::from_slice(bytes).unwrap_or_default();
    let mut all: Vec<(String, String)> = vec![];
    for m in v["models"].as_array().into_iter().flatten().filter(|m| m["visibility"] != "hide") {
        let Some(id) = m["slug"].as_str() else { continue };
        // It goes on a command line: nothing there may look like an option.
        let plain = id.len() < 80 && id.starts_with(|c: char| c.is_ascii_alphanumeric()) && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_./:".contains(c));
        if plain && all.len() < 40 && all.iter().all(|a| a.0 != id) {
            let name = m["display_name"].as_str().map(str::trim).filter(|n| !n.is_empty() && n.chars().count() < 60).unwrap_or(id);
            all.push((id.into(), name.into()))
        }
    }
    all
}

pub struct Codex {
    program: PathBuf,
    model: String,
    how: How,
    turns: u64,
    /// The names of `OFF` that this one does not know.
    unknown: Vec<&'static str>,
    /// What the conversation took up to now: Codex tells it whole each time. Not known for one of before.
    took: Option<[i64; 3]>,
}

/// A tool by its name, with the server's before it when it is not the app's.
fn named(i: &Value) -> String {
    let word = |k: &str| i[k].as_str().unwrap_or("");
    if matches!(word("server"), "" | "kalka") { word("tool").into() } else { format!("mcp__{}__{}", word("server"), word("tool")) }
}
/// A text or a list, as TOML writes it: the same as JSON for these.
fn toml(v: impl Into<Value>) -> String {
    v.into().to_string()
}

/// Why it ended without a word of its own.
fn gone(p: &Program) -> String {
    let why = p.trouble();
    match () {
        _ if why.contains("unexpected argument") && why.contains(WEB) => why,
        _ if why.is_empty() => "Codex stopped before the end.".into(),
        _ if why.contains("Not logged in") => "Codex does not know who you are. Open it once in a terminal and sign in.".into(),
        _ if why.contains("unexpected argument") => OLD.into(),
        _ => why,
    }
}
const OLD: &str = "This Codex is too old for Kalka. Update it, then try again.";
/// How it is told whether it may look on the web. Codex before the end of 2026 only knows it as a setting, and stops
/// at the option; the later ones warn at the setting.
const WEB: &str = "--web-search";
fn web(how: &str, unknown: &[&str]) -> [String; 2] {
    if unknown.contains(&WEB) { ["-c".into(), format!("web_search={}", toml(how))] } else { [WEB.into(), how.into()] }
}
/// The name of `OFF`, or the option, it stopped at because it does not know it.
fn not_known(why: &str, before: &[&str]) -> Option<&'static str> {
    if why.contains("unexpected argument") && why.contains(WEB) && !before.contains(&WEB) {
        return Some(WEB);
    }
    OFF.iter().find(|f| !before.contains(f) && why.contains("unknown") && why.contains(&format!("features.{f}`"))).copied()
}

/// The longest a picture is waited for.
const LONGEST: Duration = Duration::from_secs(600);
/// The largest picture taken.
const MOST: u64 = 40 << 20;
const MAKES: &str = "You make one picture for a design app, with your image generation tool (image_gen), called once. Nothing else: no file, no code, no search, no question. Give the tool the words you are given as they are, and the proportions. When it has made the picture, answer only: Done. If you cannot make it, say why in one short sentence.";

/// One picture made by the person's own Codex, on their subscription, from words and from other pictures: a
/// PNG. Never on the window's thread: it takes a minute or two. `folder` is where it starts. The error is for
/// the person.
pub fn picture(program: &Path, words: &str, ratio: &str, after: &[Vec<u8>], folder: &Path, stop: &AtomicBool) -> Result<Vec<u8>, String> {
    static NUMBER: AtomicU64 = AtomicU64::new(1);
    let failed = |e: std::io::Error| format!("Codex did not start: {e}");
    std::fs::create_dir_all(folder).map_err(failed)?;
    let n = NUMBER.fetch_add(1, Ordering::Relaxed);
    let kind = |b: &[u8]| if b.starts_with(b"\xff\xd8") { "jpg" } else if b.starts_with(b"RIFF") { "webp" } else { "png" };
    let given: Vec<PathBuf> = after.iter().enumerate().map(|(i, b)| folder.join(format!("after-{}-{n}-{i}.{}", std::process::id(), kind(b)))).collect();
    let mut unknown = vec![];
    let end = given.iter().zip(after).try_for_each(|(at, b)| std::fs::write(at, b)).map_err(failed).and_then(|()| {
        loop {
            let end = make(program, words, ratio, &given, folder, &unknown, stop);
            let Some(f) = end.as_ref().err().and_then(|w| not_known(w, &unknown)) else { break end };
            unknown.push(f)
        }
    });
    for f in given {
        let _ = std::fs::remove_file(f);
    }
    end
}
fn make(program: &Path, words: &str, ratio: &str, after: &[PathBuf], folder: &Path, unknown: &[&str], stop: &AtomicBool) -> Result<Vec<u8>, String> {
    let mut a: Vec<String> = ["exec", "-s", "read-only", "-C"].map(Into::into).into();
    a.push(folder.to_string_lossy().into());
    // Nothing of it stays among the person's conversations.
    a.extend(["--ephemeral", "--json", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check"].map(Into::into));
    a.extend(web("disabled", unknown));
    let mut set = |k: &str, v: String| a.extend(["-c".into(), format!("{k}={v}")]);
    set("developer_instructions", toml(MAKES));
    set("model_reasoning_effort", toml("low"));
    for f in OFF.iter().filter(|f| !unknown.contains(f)) {
        set(&format!("features.{f}"), (*f == "image_generation").to_string())
    }
    a.extend(after.iter().map(|p| format!("--image={}", p.to_string_lossy())));
    a.push("-".into());
    let p = Program::start(program, &a, &[], folder).map_err(|e| format!("Codex did not start: {e}"))?;
    let from = if after.is_empty() { String::new() } else { format!("\nStart from these pictures (referenced_image_paths): {}", toml(after.iter().map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>())) };
    let _ = p.say(&format!("Proportions: {ratio}{from}\nWhat to see:\n{words}"));
    p.no_more();
    let (until, mut kept, mut said) = (Instant::now() + LONGEST, None, String::new());
    let end = loop {
        let v = match p.line(Duration::from_millis(50)) {
            Line::Said(v) => v,
            _ if stop.load(Ordering::SeqCst) => {
                p.kills().now();
                break Err("Stopped.".into());
            }
            _ if Instant::now() > until => {
                p.kills().now();
                break Err("Codex takes too long to answer.".into());
            }
            Line::Quiet => continue,
            Line::Gone => break Err(if said.is_empty() { gone(&p) } else { std::mem::take(&mut said) }),
        };
        let word = |w: &Value| w.as_str().unwrap_or("").trim().chars().take(400).collect::<String>();
        match v["type"].as_str().unwrap_or("") {
            // It names a folder: nothing there may lead elsewhere.
            "thread.started" => kept = v["thread_id"].as_str().filter(|t| !t.is_empty() && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')).and_then(|t| Some(home()?.join("generated_images").join(t))),
            "item.completed" if v["item"]["type"] == "agent_message" => said = word(&v["item"]["text"]),
            "error" => said = word(&v["message"]),
            "turn.failed" => break Err(word(&v["error"]["message"])),
            "turn.completed" => break Ok(()),
            _ => {}
        }
    };
    // What was made is taken even if it stopped after.
    let made = kept.as_deref().and_then(taken);
    match (made, end) {
        (Some(b), _) => Ok(b),
        (None, Err(why)) if !why.is_empty() => Err(why),
        // It says why it could not, unless it believes it did.
        _ if said.is_empty() || said.starts_with("Done") => Err("Codex answered without a picture.".into()),
        _ => Err(said),
    }
}
/// The last picture of a folder of Codex, which had it for this alone: it does not keep it.
fn taken(folder: &Path) -> Option<Vec<u8>> {
    let mut all: Vec<_> = folder.read_dir().ok()?.flatten().filter_map(|f| Some((f.metadata().ok().filter(|m| m.is_file() && m.len() < MOST)?.modified().ok()?, f.path()))).collect();
    all.sort();
    let found = all.last().and_then(|f| std::fs::read(&f.1).ok());
    for f in all {
        let _ = std::fs::remove_file(f.1);
    }
    let _ = std::fs::remove_dir(folder);
    found
}

impl Codex {
    pub fn new(program: PathBuf, model: String, how: How) -> Codex {
        Codex { program, model, took: how.resume.is_none().then_some([0; 3]), how, turns: 0, unknown: vec![] }
    }
    /// What it is started with, and the variables that hold the keys.
    fn args(&self, pictures: &[PathBuf]) -> (Vec<String>, Vars) {
        let h = &self.how.hands;
        // It cannot ask on the way: what the person wants to be asked about, it does not get.
        let (acts, folder) = (h.acts, h.folder.as_ref().filter(|_| h.acts == Acts::Safe || h.acts == Acts::All));
        let bounds = match folder {
            None => "read-only",
            Some(_) if acts == Acts::All => "danger-full-access",
            Some(_) => "workspace-write",
        };
        let mut a: Vec<String> = ["exec", "-s", bounds].map(Into::into).into();
        if let Some(f) = folder {
            a.extend(["--add-dir".into(), f.to_string_lossy().into()])
        }
        a.push("-C".into());
        a.push(self.how.folder.to_string_lossy().into());
        if let Some(r) = &self.how.resume {
            a.extend(["resume".into(), r.clone()])
        }
        a.extend(["--json", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check"].map(Into::into));
        a.extend(web(if h.web && h.web_free { "live" } else { "disabled" }, &self.unknown));
        let mut set = |k: &str, v: String| a.extend(["-c".into(), format!("{k}={v}")]);
        if !self.how.tools.is_null() {
            set("mcp_servers.kalka.command", toml(self.how.kalka.to_string_lossy().into_owned()));
            set("mcp_servers.kalka.args", toml(vec!["--mcp"]));
            set("mcp_servers.kalka.env.KALKA_TALK", toml(self.how.talk.to_string()));
            set("mcp_servers.kalka.default_tools_approval_mode", toml("approve"));
            // It gives up after a minute otherwise: a picture takes longer.
            set("mcp_servers.kalka.tool_timeout_sec", "900".into())
        }
        let mut vars = vec![];
        service::codex(&self.how.services, acts == Acts::All, &mut set, &mut vars);
        set("developer_instructions", toml(self.how.system.clone()));
        let commands = |f: &str| folder.is_some() && matches!(f, "shell_tool" | "unified_exec");
        for f in OFF.iter().filter(|f| !self.unknown.contains(f) && !commands(f)) {
            set(&format!("features.{f}"), "false".into())
        }
        if !self.how.effort.is_empty() {
            set("model_reasoning_effort", toml(if self.how.effort == "max" { "xhigh" } else { &self.how.effort }))
        }
        if !self.model.is_empty() {
            a.extend(["-m".into(), self.model.clone()])
        }
        for p in pictures {
            a.push(format!("--image={}", p.to_string_lossy()))
        }
        a.push("-".into());
        (a, vars)
    }

    fn once(&mut self, words: &str, pictures: &[PathBuf], halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let (args, keys) = self.args(pictures);
        let vars: Vec<(&str, String)> = keys.iter().map(|v| (&*v.0, v.1.clone())).collect();
        let p = Program::start(&self.program, &args, &vars, &self.how.folder).map_err(|e| Why::Failed(format!("Codex did not start: {e}")))?;
        if let Ok(mut i) = halt.program.lock() {
            *i = Some(p.kills())
        }
        let _ = p.say(words);
        p.no_more();
        let end = self.listen(&p, halt, tell);
        if let Ok(mut i) = halt.program.lock() {
            *i = None
        }
        end
    }
    fn listen(&mut self, p: &Program, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let mut wrong = String::new();
        loop {
            let v = match p.line(Duration::from_millis(50)) {
                Line::Said(v) => v,
                _ if halt.asked() => return Err(Why::Stopped),
                Line::Quiet => continue,
                Line::Gone => {
                    return Err(Why::Failed(if wrong.is_empty() { gone(p) } else { wrong }));
                }
            };
            let i = &v["item"];
            let call = || i["id"].as_str().unwrap_or("").to_string();
            match (v["type"].as_str().unwrap_or(""), i["type"].as_str().unwrap_or("")) {
                ("thread.started", _) => {
                    if let Some(id) = v["thread_id"].as_str()
                        && self.how.resume.as_deref() != Some(id)
                    {
                        self.how.resume = Some(id.into());
                        tell.say(News::Named(id.into()))
                    }
                }
                ("item.started", "mcp_tool_call") => tell.say(News::Calling { call: call(), tool: named(i) }),
                ("item.completed", "mcp_tool_call") => {
                    let text = i["result"]["content"].as_array().into_iter().flatten().filter_map(|t| t["text"].as_str()).collect::<Vec<_>>().join("\n");
                    let said = i["error"]["message"].as_str().unwrap_or("");
                    tell.say(News::Did { call: call(), failed: i["status"] == "failed" || i["result"]["is_error"] == true || i["result"]["isError"] == true, text: if text.is_empty() { said.into() } else { text } })
                }
                ("item.completed", "agent_message") => tell.say(News::Said(format!("{}\n\n", i["text"].as_str().unwrap_or("").trim()))),
                ("item.completed", "reasoning") => tell.say(News::Thought(format!("{}\n\n", i["text"].as_str().unwrap_or("").trim()))),
                ("error", _) => wrong = v["message"].as_str().unwrap_or("").chars().take(600).collect(),
                ("turn.failed", _) => {
                    let said = v["error"]["message"].as_str().unwrap_or("");
                    return Err(Why::Failed(if said.is_empty() { "Codex stopped before the end.".into() } else { said.chars().take(600).collect() }));
                }
                ("turn.completed", _) => {
                    let now = ["input_tokens", "cached_input_tokens", "output_tokens"].map(|k| v["usage"][k].as_i64().unwrap_or(0));
                    if let Some(was) = self.took.replace(now) {
                        let [read, cached, written] = std::array::from_fn(|i| (now[i] - was[i]).max(0));
                        tell.say(News::Used(Used { read, cached, written, cost: None }))
                    }
                    return Ok(());
                }
                _ => {}
            }
        }
    }
}

impl Turn for Codex {
    fn warm(&mut self, _: &Halt, _: &Tell) {}
    fn turn(&mut self, ask: Ask, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        self.turns += 1;
        let failed = |e: std::io::Error| Why::Failed(format!("Codex did not start: {e}"));
        std::fs::create_dir_all(&self.how.folder).map_err(failed)?;
        let mut pictures = vec![];
        for (n, p) in ask.pictures.iter().enumerate() {
            let at = self.how.folder.join(format!("{}-{}-{n}.{}", self.how.talk, self.turns, p.kind.rsplit('/').next().unwrap_or("png")));
            std::fs::write(&at, &p.bytes).map_err(failed)?;
            pictures.push(at)
        }
        let around = if ask.around.is_empty() { String::new() } else { format!("<kalka>\n{}\n</kalka>\n\n", ask.around.trim()) };
        let words = format!("{around}{}", ask.text);
        let end = loop {
            let end = self.once(&words, &pictures, halt, tell);
            let Err(Why::Failed(w)) = &end else { break end };
            let Some(f) = not_known(w, &self.unknown) else { break end };
            self.unknown.push(f)
        };
        for f in pictures {
            let _ = std::fs::remove_file(f);
        }
        end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_models_it_keeps_are_offered_but_those_it_hides() {
        let kept = br#"{"models":[{"slug":"gpt-9","display_name":"GPT-9"},{"slug":"gpt-9"},{"slug":"old","visibility":"hide"},{"slug":"--bad"},{"slug":"a b"},{"slug":"mini","display_name":" "},{"name":"x"}]}"#;
        assert_eq!(offered(kept), [("gpt-9".into(), "GPT-9".into()), ("mini".into(), "mini".into())]);
        assert!(offered(b"no").is_empty() && offered(b"{\"models\":3}").is_empty());
    }
}
