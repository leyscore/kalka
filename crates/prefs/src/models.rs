// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The models the person connected with a key or on a server of theirs, and the makers the app knows.
//! What is said to a model is not here, only where it is, and what signs in.
use crate::kept::{Kept, kept, words};
use serde_json::{Map, Value};

words! {
    /// The ways services are spoken to: OpenAI's two, and Anthropic's.
    pub enum Speech { Completions = "completions", Responses = "responses", Messages = "messages", }
}

/// A model a maker is known for.
#[derive(PartialEq, Debug)]
pub struct Offered {
    pub id: &'static str,
    pub name: &'static str,
    /// A word on what it is good at, or nothing.
    pub tag: &'static str,
    /// It can look at pictures.
    pub sees: bool,
}

/// A company that answers to a key.
#[derive(PartialEq, Debug)]
pub struct Maker {
    /// Kept in the settings: it never changes.
    pub id: &'static str,
    pub name: &'static str,
    pub speech: Speech,
    pub base: &'static str,
    /// How its keys begin.
    pub hint: &'static str,
    /// Where the person gets a key.
    pub page: &'static str,
    /// The usual one first.
    pub models: &'static [Offered],
}

const fn m(id: &'static str, name: &'static str, tag: &'static str, sees: bool) -> Offered {
    Offered { id, name, tag, sees }
}
pub const MAKERS: &[Maker] = &[
    Maker {
        id: "anthropic",
        name: "Anthropic",
        speech: Speech::Messages,
        base: "https://api.anthropic.com/v1",
        hint: "sk-ant-…",
        page: "https://console.anthropic.com/settings/keys",
        models: &[
            m("claude-sonnet-5-6", "Claude Sonnet 5.6", "Best for design", true),
            m("claude-opus-5-6", "Claude Opus 5.6", "Deep reasoning", true),
            m("claude-fable-5-2", "Claude Fable 5.2", "Most capable", true),
        ],
    },
    Maker {
        id: "openai",
        name: "OpenAI",
        speech: Speech::Responses,
        base: "https://api.openai.com/v1",
        hint: "sk-…",
        page: "https://platform.openai.com/api-keys",
        models: &[m("gpt-6.1-sol", "GPT-6.1 Sol", "Best", true), m("gpt-6-astra", "GPT-6 Astra", "Smartest", true), m("gpt-6-luna", "GPT-6 Luna", "Fast", true)],
    },
    Maker {
        id: "google",
        name: "Google AI",
        speech: Speech::Completions,
        base: "https://generativelanguage.googleapis.com/v1beta/openai",
        hint: "AIza…",
        page: "https://aistudio.google.com/apikey",
        models: &[
            m("gemini-3.8-flash", "Gemini 3.8 Flash", "Latest", true),
            m("gemini-3.7-flash", "Gemini 3.7 Flash", "", true),
            m("gemini-flash-latest", "Gemini Flash Latest", "Alias", true),
            m("gemini-3.1-pro-preview", "Gemini 3.1 Pro", "Pro", true),
        ],
    },
    Maker {
        id: "openrouter",
        name: "OpenRouter",
        speech: Speech::Completions,
        base: "https://openrouter.ai/api/v1",
        hint: "sk-or-…",
        page: "https://openrouter.ai/keys",
        models: &[
            m("anthropic/claude-sonnet-5.6", "Claude Sonnet 5.6", "Best for design", true),
            m("anthropic/claude-opus-5.6", "Claude Opus 5.6", "Deep reasoning", true),
            m("anthropic/claude-fable-5.2", "Claude Fable 5.2", "Most capable", true),
            m("openai/gpt-6.1-sol", "GPT-6.1 Sol", "Latest OpenAI", true),
            m("google/gemini-3.8-flash", "Gemini 3.8 Flash", "Fast", true),
            m("z-ai/glm-5.3", "GLM-5.3", "", false),
            m("deepseek/deepseek-v4-pro", "DeepSeek V4 Pro", "Reasoning", false),
            m("moonshotai/kimi-k3", "Kimi K3", "Vision + code", true),
            m("qwen/qwen3.8-27b:free", "Qwen3.8 27B", "Free", true),
            m("google/gemma-4-31b-it:free", "Gemma 4 31B", "Free", true),
        ],
    },
    Maker {
        id: "deepseek",
        name: "DeepSeek",
        speech: Speech::Completions,
        base: "https://api.deepseek.com",
        hint: "sk-…",
        page: "https://platform.deepseek.com/api_keys",
        models: &[m("deepseek-v4-flash", "DeepSeek V4 Flash", "Fast", false), m("deepseek-v4-pro", "DeepSeek V4 Pro", "Reasoning", false)],
    },
    Maker {
        id: "zai",
        name: "Z.ai",
        speech: Speech::Messages,
        base: "https://api.z.ai/api/anthropic/v1",
        hint: "",
        page: "https://docs.z.ai/devpack/quick-start",
        models: &[
            m("glm-5.3", "GLM-5.3", "Best", false),
            m("glm-5.3-flash", "GLM-5.3-Flash", "Fast", false),
            m("glm-5.2", "GLM-5.2", "", false),
            m("glm-5v-turbo", "GLM-5V-Turbo", "Vision", true),
            m("glm-5.1", "GLM-5.1", "", false),
            m("glm-5", "GLM-5", "", false),
            m("glm-5-code", "GLM-5-Code", "", false),
            m("glm-4.7", "GLM-4.7", "", false),
            m("glm-4.7-flash", "GLM-4.7-Flash", "Free", false),
            m("glm-4.5-flash", "GLM-4.5-Flash", "Free", false),
        ],
    },
    Maker {
        id: "minimax",
        name: "MiniMax",
        speech: Speech::Completions,
        base: "https://api.minimax.io/v1",
        hint: "",
        page: "https://platform.minimax.io/user-center/basic-information/interface-key",
        models: &[
            m("MiniMax-M3", "MiniMax-M3", "Best", false),
            m("MiniMax-M2.7", "MiniMax-M2.7", "", false),
            m("MiniMax-M2.7-highspeed", "MiniMax-M2.7-highspeed", "Fast", false),
            m("MiniMax-M2.5", "MiniMax-M2.5", "", false),
        ],
    },
];
impl Maker {
    pub fn of(id: &str) -> Option<&'static Maker> {
        MAKERS.iter().find(|m| m.id == id)
    }
    pub fn model(&self, id: &str) -> Option<&'static Offered> {
        self.models.iter().find(|m| m.id == id)
    }
}

kept! {
    /// A model the person connected.
    pub struct Served {
        /// Its name in the settings, unlike any other's.
        pub id: String = String::new(),
        /// As the person calls it; empty for its usual name.
        pub name: String = String::new(),
        /// One of `MAKERS`, or empty for a server of the person's own, which has an address and a speech.
        pub maker: String = String::new(),
        pub address: String = String::new(),
        pub speech: Speech = Speech::Completions,
        /// What its service calls it.
        pub model: String = String::new(),
        pub sees: bool = false,
        /// The most it may write in one go, in tokens; 0 leaves it to the app.
        pub most: u32 = 0,
    }
}

/// A header, and whether it is a key, which must go nowhere else.
#[derive(PartialEq, Debug)]
pub struct Header {
    pub name: &'static str,
    pub value: String,
    pub secret: bool,
}

impl Served {
    pub fn maker(&self) -> Option<&'static Maker> {
        Maker::of(&self.maker)
    }
    /// What the person reads.
    pub fn shown(&self) -> &str {
        match self.maker().and_then(|m| m.model(&self.model)) {
            _ if !self.name.is_empty() => &self.name,
            Some(m) => m.name,
            None => &self.model,
        }
    }
    pub fn speech(&self) -> Speech {
        self.maker().map_or(self.speech, |m| m.speech)
    }
    fn base(&self) -> String {
        match self.maker() {
            Some(m) => m.base.into(),
            None => base_of(&self.address).unwrap_or_default(),
        }
    }
    /// Where its service answers.
    pub fn url(&self) -> String {
        let end = match self.speech() {
            Speech::Messages => "messages",
            Speech::Completions => "chat/completions",
            Speech::Responses => "responses",
        };
        format!("{}/{end}", self.base())
    }
    /// What its key is kept under. A server's is named after its address, so that a key never goes to
    /// another server than the one it was given for.
    pub fn key_name(&self) -> String {
        match self.maker() {
            Some(m) => format!("model-{}", m.id),
            None => format!("model-server-{}", self.base()),
        }
    }
    /// A server may do without a key, a maker never does.
    pub fn needs_key(&self) -> bool {
        self.maker().is_some()
    }
    /// What signs in.
    pub fn headers(&self, key: Option<&str>) -> Vec<Header> {
        let mut all = vec![];
        let says = self.speech() == Speech::Messages;
        if says {
            // Those who only speak as Anthropic does know its first version.
            let v = if self.maker == "anthropic" { "2026-10-21" } else { "2023-06-01" };
            all.push(Header { name: "anthropic-version", value: v.into(), secret: false })
        }
        if let Some(key) = key.filter(|k| !k.is_empty()) {
            all.push(match says {
                true => Header { name: "x-api-key", value: key.into(), secret: true },
                false => Header { name: "authorization", value: format!("Bearer {key}"), secret: true },
            })
        }
        all
    }
}

/// The address of a server as it is typed, made whole: `localhost:1234` is `http://localhost:1234/v1`,
/// as such servers answer there. `None` for what is no address of the web.
pub fn base_of(typed: &str) -> Option<String> {
    let t = typed.trim();
    let here = ["localhost", "127.0.0.1", "[::1]"].iter().any(|h| t.starts_with(h));
    let (scheme, rest) = match t.split_once("://") {
        Some((s, rest)) => (s.to_ascii_lowercase(), rest),
        None => (if here { "http" } else { "https" }.into(), t),
    };
    let rest = rest.trim_end_matches('/');
    let (host, path) = rest.split_once('/').unwrap_or((rest, "v1"));
    // A name before the machine's is there to mislead.
    let good = matches!(scheme.as_str(), "http" | "https") && !host.is_empty() && !rest.contains(|c: char| c.is_whitespace() || c.is_control() || "@?#\"\\".contains(c));
    good.then(|| format!("{scheme}://{}/{path}", host.to_ascii_lowercase()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_typed_address_is_made_whole_or_refused() {
        for (typed, whole) in [
            ("localhost:1234", "http://localhost:1234/v1"),
            (" http://localhost:1234/ ", "http://localhost:1234/v1"),
            ("AI.example.com", "https://ai.example.com/v1"),
            ("https://ai.example.com/api/v3/", "https://ai.example.com/api/v3"),
        ] {
            assert_eq!(base_of(typed).as_deref(), Some(whole))
        }
        for bad in ["", "ftp://a.b", "https://", "https://me@evil.com", "a b", "https://a.b/v1?x=1", "file:///etc"] {
            assert_eq!(base_of(bad), None, "{bad}")
        }
    }

    #[test]
    fn each_service_is_asked_in_its_own_way() {
        let of = |maker: &str| Served { maker: maker.into(), address: "http://10.0.0.2:8080/v1".into(), ..Default::default() };
        assert_eq!(of("anthropic").url(), "https://api.anthropic.com/v1/messages");
        assert_eq!(of("openai").url(), "https://api.openai.com/v1/responses");
        assert_eq!(of("").url(), "http://10.0.0.2:8080/v1/chat/completions");
        assert_eq!((of("openai").key_name().as_str(), of("").key_name().as_str()), ("model-openai", "model-server-http://10.0.0.2:8080/v1"));
        assert_eq!(of("anthropic").headers(Some("k"))[1], Header { name: "x-api-key", value: "k".into(), secret: true });
        assert_eq!(of("openai").headers(Some("k")), [Header { name: "authorization", value: "Bearer k".into(), secret: true }]);
        assert!(of("").headers(None).is_empty());
    }

    #[test]
    fn makers_have_a_usual_model_and_names_of_their_own() {
        for (i, m) in MAKERS.iter().enumerate() {
            assert!(!m.models.is_empty() && m.base.starts_with("https://") && !m.base.ends_with('/'), "{}", m.id);
            assert!(MAKERS[..i].iter().all(|o| o.id != m.id))
        }
    }
}
