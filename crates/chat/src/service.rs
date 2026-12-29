// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The servers a person connected, as a program is told of them. An address, a command or a key is never
//! written on the program's command line, which others on the computer can read: it goes in the environment.
use serde_json::{Map, Value, json};

/// A server an agent can call.
#[derive(Clone, Debug, PartialEq)]
pub struct Service {
    /// A few plain signs, never `kalka` nor one given twice: its tools are called `mcp__<key>__<tool>`.
    pub key: String,
    pub reach: Reach,
    /// Its tools can be called without asking.
    pub free: bool,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Reach {
    /// Its address, and what goes after `Bearer` in the header `Authorization`.
    Web { url: String, token: Option<String> },
    /// A program and what it is given; it speaks on its standard input and output.
    Program { words: Vec<String>, variables: Vec<(String, String)> },
}
pub(crate) type Vars = Vec<(String, String)>;

/// On Windows, `npx` and its like are scripts that only its shell can start.
fn run(words: &[String]) -> Vec<String> {
    let script = cfg!(windows) && words.first().is_some_and(|w| ["npx", "npm", "pnpm", "yarn", "bunx", "uvx"].contains(&w.as_str()));
    let shell = if script { vec!["cmd".to_string(), "/c".into()] } else { vec![] };
    shell.into_iter().chain(words.iter().cloned()).collect()
}

/// For Claude Code: each value is the name of a variable, which it replaces by what it holds.
pub(crate) fn claude(all: &[Service], to: &mut Map<String, Value>, vars: &mut Vars) {
    for (i, s) in all.iter().enumerate() {
        let mut keep = |name: String, value: &str| {
            let name = format!("KALKA_{i}_{name}");
            vars.push((name.clone(), value.into()));
            format!("${{{name}}}")
        };
        let v = match &s.reach {
            Reach::Web { url, token } => {
                let mut v = json!({ "type": "http", "url": keep("URL".into(), url) });
                if let Some(t) = token {
                    v["headers"] = json!({ "Authorization": keep("PASS".into(), &format!("Bearer {t}")) })
                }
                v
            }
            Reach::Program { words, variables } => {
                let words: Vec<String> = run(words).iter().enumerate().map(|(n, w)| keep(format!("WORD_{n}"), w)).collect();
                let env: Map<String, Value> = variables.iter().map(|(k, v)| (k.clone(), keep(format!("SET_{k}"), v).into())).collect();
                json!({ "command": words[0], "args": words[1..], "env": env })
            }
        };
        to.insert(s.key.clone(), v);
    }
}

/// For Pi, which is told of them in a variable. It runs a value that begins with `!`, and looks for the variables one
/// names: a server that has such a value is left out.
pub(crate) fn plain(s: &Service) -> Option<Value> {
    let odd = |v: &String| v.starts_with('!') || v.contains("${");
    Some(match &s.reach {
        Reach::Web { token: Some(t), .. } if odd(t) => return None,
        Reach::Program { variables, .. } if variables.iter().any(|v| odd(&v.1)) => return None,
        Reach::Web { url, token } => {
            let mut v = json!({ "url": url });
            if let Some(t) = token {
                v["headers"] = json!({ "Authorization": format!("Bearer {t}") })
            }
            v
        }
        Reach::Program { words, variables } => {
            let words = run(words);
            json!({ "command": words[0], "args": words[1..], "env": variables.iter().cloned().collect::<std::collections::BTreeMap<_, _>>() })
        }
    })
}
/// For a program that speaks the Agent Client Protocol.
pub(crate) fn acp(s: &Service) -> Value {
    let named = |all: Vec<(&str, &str)>| all.into_iter().map(|(name, value)| json!({ "name": name, "value": value })).collect::<Vec<_>>();
    match &s.reach {
        Reach::Web { url, token } => {
            let pass = token.as_ref().map(|t| format!("Bearer {t}"));
            json!({ "type": "http", "name": s.key, "url": url, "headers": named(pass.iter().map(|p| ("Authorization", &**p)).collect()) })
        }
        Reach::Program { words, variables } => {
            let words = run(words);
            json!({ "name": s.key, "command": words[0], "args": words[1..], "env": named(variables.iter().map(|(k, v)| (&**k, &**v)).collect()) })
        }
    }
}

/// For Codex: its settings, by their names. It cannot ask on the way, so without `all` it has only the free
/// ones. It has no way to be told an address or a command out of sight: one that could hold a key is left out.
pub(crate) fn codex(all: &[Service], whole: bool, mut set: impl FnMut(&str, String), vars: &mut Vars) {
    for (i, s) in all.iter().enumerate().filter(|(_, s)| s.free || whole) {
        let mut set = |k: &str, v: Value| set(&format!("mcp_servers.{}.{k}", s.key), v.to_string());
        match &s.reach {
            Reach::Web { url, .. } if url.contains(['?', '#']) => continue,
            Reach::Web { url, token } => {
                set("url", json!(url));
                if let Some(t) = token {
                    let name = format!("KALKA_{i}_PASS");
                    set("bearer_token_env_var", json!(name));
                    vars.push((name, t.clone()))
                }
            }
            Reach::Program { words, variables } => {
                let holds = |w: &String| ["key", "token", "secret", "pass", "auth", "://"].iter().any(|k| w.to_ascii_lowercase().contains(k));
                // What it needs is set for Codex as well, whose own ways must not change.
                let own = |n: &str| ["PATH", "HOME"].contains(&n) || ["CODEX_", "OPENAI_", "LD_", "DYLD_"].iter().any(|k| n.starts_with(k));
                if words.iter().any(holds) || variables.iter().any(|v| own(&v.0.to_ascii_uppercase())) {
                    continue;
                }
                let words = run(words);
                set("command", json!(words[0]));
                set("args", json!(words[1..]));
                set("env_vars", variables.iter().map(|v| v.0.clone()).collect());
                vars.extend(variables.iter().cloned())
            }
        }
        set("default_tools_approval_mode", json!("approve"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all() -> Vec<Service> {
        let web = |key: &str, url: &str, free| Service { key: key.into(), reach: Reach::Web { url: url.into(), token: Some("sesame".into()) }, free };
        let program = |key: &str, words: &[&str]| Service { key: key.into(), reach: Reach::Program { words: words.iter().map(|w| w.to_string()).collect(), variables: vec![("NOTE_KEY".into(), "sesame".into())] }, free: false };
        vec![web("inspo", "https://a.b/mcp", true), web("other", "https://a.b/mcp?k=sesame", false), program("notes", &["npx", "-y", "notes"]), program("told", &["x", "--api-key=sesame"])]
    }

    #[test]
    fn no_key_is_on_the_command_line() {
        let (mut to, mut vars) = (Map::new(), vec![]);
        claude(&all(), &mut to, &mut vars);
        let said = Value::Object(to.clone()).to_string();
        assert!(to.len() == 4 && !said.contains("sesame") && !said.contains("a.b"), "{said}");
        assert!(vars.contains(&("KALKA_0_PASS".into(), "Bearer sesame".into())) && vars.contains(&("KALKA_2_SET_NOTE_KEY".into(), "sesame".into())));

        for (whole, there) in [(false, vec!["inspo"]), (true, vec!["inspo", "notes"])] {
            let (mut said, mut vars) = (vec![], vec![]);
            codex(&all(), whole, |k, v| said.push(format!("{k}={v}")), &mut vars);
            let mut names: Vec<&str> = said.iter().filter_map(|s| s.split('.').nth(1)).collect();
            names.dedup();
            assert_eq!(names, there);
            assert!(!said.concat().contains("sesame"), "{said:?}");
            assert_eq!(vars.len(), there.len())
        }
    }
}
