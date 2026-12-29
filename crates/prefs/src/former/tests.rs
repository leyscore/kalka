// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! On a folder written by Electron 45 itself, for these tests: no person's, and its keys are none.
use super::*;

fn folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/former/Kalka")
}
fn given() -> (Former, Prefs) {
    let f = Former::read(&folder()).unwrap();
    let mut p = Prefs::default();
    f.give(&mut p);
    (f, p)
}

#[test]
fn what_the_person_set_is_found() {
    let (f, p) = given();
    // Said in the table, then again in the log; the other one was erased there.
    assert_eq!(p.theme, Theme::Light);
    assert!(!f.kept.contains_key("to-forget"));
    assert_eq!((&*p.language, &*p.name, &*p.seed, p.color), ("fr", "Zoé 漢", "5f0c9a1be2d37784", 4));
    assert_eq!((p.with_ai, p.add_small_screens, p.add_links), (WithAi::First, true, true));
    assert_eq!((p.access, p.web, p.agents_at_once, p.agent_steps, p.agent_minutes), (Access::Auto, Web::On, 5, 120, 10));
    assert_eq!((&*p.first_library, p.reasoning, p.change_pictures, &*p.dictation), ("Mobbin", Reasoning::Open, Pictures::Large, "model-openai"));
    assert_eq!((p.keep_unsaved, p.snap_objects, p.keep_tool, p.page_background, p.nudge), (false, false, true, true, 2.0));
    assert_eq!((p.issue_marks, &*p.issue_rules, &*p.issue_rules_off, &*p.code), (true, "strict", &["no-groups".to_string()][..], "tailwind"));
    assert_eq!((&*p.job, &*p.team_size, &*p.heard_from), ("designer", "small", ""));
    assert_eq!((p.tools, p.left, p.right, p.right_card.w), (Edge::Top, Stand::Docked, Stand::Floating, 300.0));
    assert_eq!((p.home_rows, p.keep_usage, p.keep_events, &*p.icon_set, &*p.icons_used), (true, false, true, "lucide", &["lucide:sun".to_string()][..]));
    assert_eq!((&*p.draw_image, &*p.draw_svg), ("", "recraft-v4.1-vector"));
    assert_eq!((&*p.account.url, &*p.account.name, &*p.account.role), ("https://kalka.example", "Zoé", "editor"));
    assert_eq!((&*p.storage, &*p.storage_bucket, &*p.storage_region), ("https://s3.example", "studio", "eu"));
    assert_eq!((p.own_skills.len(), &*p.own_skills[0].name, &*p.skills_off, &*p.tools_off), (1, "mon-style", &["polish".to_string()][..], &["get_comments".to_string()][..]));
    // The one on this system: the other is no path here.
    assert_eq!((p.recent.len(), p.recent[0].at), (1, 1_766_651_400 + 365 * 86_400));
    assert!(f.photo().unwrap().starts_with(b"\x89PNG"));
    // They still answer the first questions.
    assert!(!p.welcomed && p.keys.is_empty())
}

#[test]
fn a_setting_that_makes_no_sense_costs_no_other() {
    let (_, p) = given();
    assert_eq!((p.still_agents, p.big_nudge, p.follow_agents), (false, 10.0, false));
    assert_eq!((p.automatic.len(), &*p.automatic[0].name, p.automatic[0].when, p.automatic[0].web, &*p.automatic[0].model), (1, "Relecture", When::Asked, OwnWeb::Off, "key:model-b"));
    // One without encryption, away from this computer, is left out.
    assert_eq!(p.links.iter().map(|l| (&*l.name, l.auth, l.on)).collect::<Vec<_>>(), [("Mobbin", Auth::Browser, true), ("Stock", Auth::Token, true), ("Ici", Auth::Env, false)]);
    assert_eq!(crate::command_words(&p.links[2].command).unwrap(), ["npx", "-y", "my server", "it's \"me\""])
}

#[test]
fn the_models_and_who_does_what_are_found() {
    let (_, p) = given();
    assert_eq!((&*p.design_model, &*p.effort, &*p.team_model, &*p.review_model, &*p.small_model, &*p.reading_model), ("claude:opus", "high", "", "key:model-b", "key:model-c", ""));
    let [a, b] = &p.served[..] else { panic!("{:?}", p.served) };
    assert_eq!((a.shown(), &*a.name, &*a.maker, a.sees, a.most), ("GPT-6.1 Sol", "", "openrouter", true, 0));
    assert_eq!((b.shown(), &*b.url(), b.most), ("Chez moi", "http://localhost:1234/v1/responses", 8000))
}

#[test]
fn keys_go_where_they_are_of_use_and_stay_sealed() {
    let (f, mut p) = given();
    let all = |p: &Prefs| f.keys(p).into_iter().map(|k| (k.of, k.names.join(" "), k.sealed.len())).collect::<Vec<_>>();
    let is = |a: &str, b: &str, n: usize| (a.to_string(), b.to_string(), n);
    assert_eq!(
        all(&p),
        [
            is("OpenRouter", "model-openrouter openrouter", 1),
            is("localhost:1234", "model-server-http://localhost:1234/v1", 1),
            is("fal.ai", "fal", 1),
            is("Groq", "groq", 1),
            is("Unsplash", "unsplash", 1),
            is("Stock", "link-mcp-b", 1),
            is("Ici", "link-mcp-c", 1),
            is("Studio", "kalka-server-https://kalka.example", 1),
            is("studio", "storage", 2),
        ]
    );
    // Those that are here stay, and one leads only where it led there.
    p.keys = ["fal", "groq", "model-openrouter"].map(Into::into).into();
    p.account.url = "https://other.example".into();
    p.storage = "https://other.example".into();
    assert_eq!(all(&p).iter().map(|k| &*k.1).collect::<Vec<_>>(), ["openrouter", "model-server-http://localhost:1234/v1", "unsplash", "link-mcp-b", "link-mcp-c"]);
    assert!(f.keys(&p).iter().all(|k| k.sealed.iter().all(|s| s.starts_with(b"v10"))))
}

#[test]
fn a_folder_that_is_not_there_or_is_broken_says_nothing() {
    let at = std::env::temp_dir().join(format!("kalka-former-{}", std::process::id()));
    assert!(Former::read(&at).is_none());
    let inner = at.join("Local Storage/leveldb");
    std::fs::create_dir_all(&inner).unwrap();
    assert!(Former::read(&at).is_none());
    // Cut anywhere, or with a wrong byte anywhere, a file is passed over: it stops nothing.
    let from = folder().join("Local Storage/leveldb");
    for name in ["000005.ldb", "000006.log"] {
        let whole = std::fs::read(from.join(name)).unwrap();
        for i in (0..whole.len()).step_by(7) {
            std::fs::write(inner.join(name), &whole[..i]).unwrap();
            _ = shelf::read(&inner, PAGES);
            let mut bad = whole.clone();
            bad[i] ^= 0xff;
            std::fs::write(inner.join(name), bad).unwrap();
            if let Some(f) = Former::read(&at) {
                f.give(&mut Prefs::default())
            }
        }
        std::fs::remove_file(inner.join(name)).unwrap()
    }
    std::fs::remove_dir_all(&at).unwrap()
}

#[test]
fn a_date_is_in_seconds() {
    assert_eq!((seconds("1970-01-01T00:00:00.000Z"), seconds("2000-02-29T12:00:01Z")), (Some(0), Some(951_825_601)));
    assert_eq!((seconds("2026"), seconds("ééééééééééééé")), (None, None))
}

/// `KALKA_SHELF=folder cargo test -p kalka-prefs a_large_shelf -- --nocapture`, on what a page really filled.
#[test]
fn a_large_shelf() {
    if let Some(at) = std::env::var_os("KALKA_SHELF") {
        let (t, all) = (kalka_here::Instant::now(), shelf::read(Path::new(&at), PAGES).unwrap());
        println!("{} values in {:?}: {:?}", all.len(), t.elapsed(), all.iter().map(|(k, v)| (k, v.len(), v.chars().take(12).collect::<String>())).collect::<Vec<_>>())
    }
}

/// Conversations and libraries kept by Electron, some in the log and one so long that it has a file of its own.
#[test]
fn what_was_said_and_made_there_is_found() {
    let w = FormerWork::open(&folder()).unwrap();
    let talks = w.talks(40, &|| true);
    // That of a server and that of a document never saved have nowhere to go; one was deleted.
    assert_eq!(talks.keys().collect::<Vec<_>>(), [Path::new("/tmp/maison.kalka")]);
    let [one, two] = &talks[Path::new("/tmp/maison.kalka")][..] else { panic!("{talks:?}") };
    assert_eq!((&one["name"], one["at"].as_i64(), one["turns"].as_array().map(Vec::len)), (&"Page d’accueil".into(), seconds("2026-12-20T09:05:00.000Z"), Some(2)));
    let first = &one["turns"][0];
    // What the model was sent beside the words is not what the person wrote.
    assert_eq!((&first["asked"], &first["pictures"]), (&"Dessine une page d’accueil 漢 😀".into(), &1.into()));
    let is = |v: &str| serde_json::from_str::<Value>(v).unwrap();
    let parts = r#"[{"thought":"Le hero d’abord."},{"words":"Je commence."},{"tool":"render","on":"","failed":false},{"tool":"get_page","on":"","failed":true},{"words":"C’est **fait**."}]"#;
    assert_eq!((&first["parts"], &one["turns"][1]["parts"]), (&is(parts), &is(r#"[{"words":"Voilà."}]"#)));
    assert!(two["turns"][0]["parts"][0]["words"].as_str().unwrap().len() > 100_000 && two["id"] != one["id"]);

    let mut all = vec![];
    w.libraries(&|_, _| false, &mut |v| {
        all.push((v.manifest["name"].clone(), v.at, v.manifest["assets"].as_array().map(Vec::len), v.graph["nodes"].as_array().map(Vec::len), v.bytes.iter().map(Vec::len).collect::<Vec<_>>()));
        true
    });
    all.sort_by_key(|a| a.1);
    assert_eq!(all, [("Kit".into(), 1_797_760_800, Some(2), Some(18), vec![258]), ("Kit".into(), 1_797_847_200, Some(2), Some(18), vec![258])])
}

#[test]
fn a_broken_store_stops_nothing() {
    let at = std::env::temp_dir().join(format!("kalka-vault-{}", std::process::id()));
    let inner = at.join("IndexedDB/kalka-app_app_0.indexeddb.leveldb");
    std::fs::create_dir_all(&inner).unwrap();
    assert!(FormerWork::open(&at).is_none_or(|w| w.talks(40, &|| true).is_empty()));
    let whole = std::fs::read(folder().join("IndexedDB/kalka-app_app_0.indexeddb.leveldb/000003.log")).unwrap();
    for i in (0..whole.len()).step_by(whole.len() / 60) {
        let mut bad = whole.clone();
        bad[i] ^= 0xff;
        for b in [&whole[..i], &bad] {
            std::fs::write(inner.join("000003.log"), b).unwrap();
            if let Some(w) = FormerWork::open(&at) {
                w.talks(40, &|| true);
                w.libraries(&|_, _| false, &mut |_| true);
            }
        }
    }
    std::fs::remove_dir_all(&at).unwrap()
}
