// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the agent does by itself once a frame is ready to be built: copies for other sizes and other
//! languages, a check of the brand, something of the team's own. Kept with the document for everyone, as the
//! official app does, and out of undo.
use kalka_doc::Doc;
use kalka_files::ROOT_PROPS;
use kalka_style::props::{Members, text_of};
use serde_json::{Value, json};

/// The key of each size in the file, its name, how wide and how high.
pub const SIZES: [(&str, &str, u32, u32); 7] = [
    ("square", "Square post", 1080, 1080),
    ("portrait", "Portrait post", 1080, 1350),
    ("story", "Story", 1080, 1920),
    ("landscape", "Link preview", 1200, 628),
    ("rectangle", "Medium rectangle", 300, 250),
    ("leaderboard", "Leaderboard", 728, 90),
    ("skyscraper", "Skyscraper", 160, 600),
];
/// Each language in its own words, and in those agents are spoken to.
pub const LANGUAGES: [(&str, &str, &str); 13] = [
    ("en", "English", "English"),
    ("fr", "Français", "French"),
    ("es", "Español", "Spanish"),
    ("de", "Deutsch", "German"),
    ("it", "Italiano", "Italian"),
    ("pt", "Português", "Portuguese"),
    ("nl", "Nederlands", "Dutch"),
    ("pl", "Polski", "Polish"),
    ("ru", "Русский", "Russian"),
    ("ja", "日本語", "Japanese"),
    ("zh", "中文", "Chinese"),
    ("ko", "한국어", "Korean"),
    ("ar", "العربية", "Arabic"),
];
/// The most letters the team's own instruction has.
const LONGEST: usize = 2000;
const KEY: &str = "readyAutomations";

/// Sizes and languages are places in the lists above, in their order.
#[derive(Clone, PartialEq, Debug)]
pub struct Auto {
    pub resizes: bool,
    pub sizes: Vec<usize>,
    pub translates: bool,
    pub languages: Vec<usize>,
    pub checks: bool,
    pub does_own: bool,
    pub own: String,
}
impl Default for Auto {
    fn default() -> Auto {
        Auto { resizes: false, sizes: vec![0, 2, 3], translates: false, languages: vec![0], checks: false, does_own: false, own: String::new() }
    }
}
impl Auto {
    /// How many have something to do.
    pub fn count(&self) -> usize {
        [self.resizes && !self.sizes.is_empty(), self.translates && !self.languages.is_empty(), self.checks, self.does_own && !self.own.trim().is_empty()].iter().filter(|x| **x).count()
    }
}

fn is_ours(v: &Value) -> bool {
    v["pluginId"] == "kalka" && v["key"] == KEY
}
pub fn automations(d: &Doc) -> Auto {
    let root: Value = serde_json::from_str(&d.text_file(ROOT_PROPS)).unwrap_or_default();
    let said = root["pluginData"].as_array().and_then(|a| a.iter().find(|v| is_ours(v))?["value"].as_str());
    let Some(v) = said.and_then(|s| serde_json::from_str::<Value>(s).ok()) else { return Auto::default() };
    let on = |k: &str| v[k]["on"] == Value::Bool(true);
    let has = |k: &str, l: &str, key: &str| v[k][l].as_array().is_some_and(|a| a.iter().any(|x| x == key));
    Auto {
        resizes: on("adSizes"),
        sizes: (0..SIZES.len()).filter(|i| has("adSizes", "sizes", SIZES[*i].0)).collect(),
        translates: on("translate"),
        languages: (0..LANGUAGES.len()).filter(|i| has("translate", "languages", LANGUAGES[*i].0)).collect(),
        checks: on("brandCheck"),
        does_own: on("custom"),
        own: v["custom"].as_object().map_or("", |m| text_of(m, "text")).chars().take(LONGEST).collect(),
    }
}
pub fn set_automations(d: &mut Doc, a: &Auto) {
    if automations(d) == *a {
        return;
    }
    let value = json!({
        "adSizes": { "on": a.resizes, "sizes": a.sizes.iter().map(|i| SIZES[*i].0).collect::<Vec<_>>() },
        "translate": { "on": a.translates, "languages": a.languages.iter().map(|i| LANGUAGES[*i].0).collect::<Vec<_>>() },
        "brandCheck": { "on": a.checks },
        "custom": { "on": a.does_own, "text": a.own.chars().take(LONGEST).collect::<String>() },
    });
    let mut root: Members = serde_json::from_str(&d.text_file(ROOT_PROPS)).unwrap_or_default();
    let mut all = root.get("pluginData").and_then(Value::as_array).cloned().unwrap_or_default();
    all.retain(|v| !is_ours(v));
    all.push(json!({ "pluginId": "kalka", "key": KEY, "value": value.to_string() }));
    root.insert("pluginData".into(), all.into());
    d.read_text_file(ROOT_PROPS, &Value::Object(root).to_string());
    d.mark_unsaved()
}

#[test]
fn they_are_kept_as_the_official_app_does_beside_the_rest() {
    let mut d = Doc::new();
    d.read_text_file(ROOT_PROPS, r#"{"z":1,"pluginData":[{"pluginId":"kalka","key":"other","value":"x"},{"pluginId":"kalka","key":"readyAutomations","value":"{\"adSizes\":{\"on\":true,\"sizes\":[\"story\",\"gone\"]},\"translate\":{\"on\":true,\"languages\":[]},\"brandCheck\":{\"on\":true},\"custom\":{\"on\":true,\"text\":\" \"}}"}]}"#);
    let mut a = automations(&d);
    assert!(a.resizes && a.sizes == [2] && a.translates && a.count() == 2, "{a:?}");
    (a.languages, a.own) = (vec![1], "Dark".into());
    set_automations(&mut d, &a);
    assert!(automations(&d) == a && a.count() == 4 && !d.is_saved());
    let said = d.text_file(ROOT_PROPS);
    assert!(said.starts_with(r#"{"z":1,"pluginData":[{"pluginId":"kalka","key":"other","value":"x"},"#) && said.matches(KEY).count() == 1, "{said}");
    d.read_text_file(ROOT_PROPS, r#"{"pluginData":[{"pluginId":"kalka","key":"readyAutomations","value":"nonsense"}]}"#);
    assert_eq!(automations(&d), Auto::default())
}
