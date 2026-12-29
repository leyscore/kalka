// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_prefs::{Event, Own, Reply, Theme};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// A folder of its own for each test, gone after it.
struct Temp(PathBuf);
impl Temp {
    fn new(name: &str) -> Temp {
        let p = std::env::temp_dir().join(format!("kalka-prefs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        Temp(p)
    }
    fn open(&self) -> Own {
        Own::open(self.0.clone(), 1_000_000_000, Arc::new(|| {}))
    }
    fn text(&self, f: &str) -> String {
        std::fs::read_to_string(self.0.join(f)).unwrap_or_default()
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn settings_come_back() {
    let t = Temp::new("back");
    let mut o = t.open();
    assert!(!t.0.exists(), "reading makes nothing");
    o.prefs.set(|p| (p.theme, p.nudge) = (Theme::Auto, 0.5));
    o.prefs.set(|p| p.events_kept = 80);
    o.prefs.opened("/a.kalka", 5);
    o.prefs.opened("/b.kalka", 6);
    o.prefs.opened("/a.kalka", 7);
    drop(o);
    let o = t.open();
    assert_eq!((o.prefs.theme, o.prefs.nudge, o.prefs.events_kept), (Theme::Auto, 0.5, 80));
    assert_eq!(o.prefs.recent.iter().map(|r| (&*r.path, r.at)).collect::<Vec<_>>(), [("/a.kalka", 7), ("/b.kalka", 6)]);
    assert!(!t.text("settings.json").contains("snap_objects"), "only what was changed is written");
}

#[test]
fn two_windows_keep_what_each_changed() {
    let t = Temp::new("two");
    let (mut a, mut b) = (t.open(), t.open());
    a.prefs.set(|p| p.name = "Ana".into());
    a.disk.finish();
    b.prefs.set(|p| p.theme = Theme::Light);
    b.disk.finish();
    let c = t.open();
    assert_eq!((&*c.prefs.name, c.prefs.theme), ("Ana", Theme::Light));
}

#[test]
fn what_is_not_understood_costs_only_itself() {
    let t = Temp::new("odd");
    std::fs::create_dir_all(&t.0).unwrap();
    let file = t.0.join("settings.json");
    std::fs::write(&file, r#"{"theme":"purple","nudge":3,"color":-4,"recent":[{"path":"/x"},7],"later":{"a":1}}"#).unwrap();
    let mut o = t.open();
    assert_eq!((o.prefs.theme, o.prefs.nudge, o.prefs.color, o.prefs.recent.len()), (Theme::Dark, 3.0, 0, 1));
    o.prefs.set(|p| p.nudge = 4.0);
    o.disk.finish();
    assert!(t.text("settings.json").contains("later"), "a newer app's setting stays");

    std::fs::write(&file, "{ broken").unwrap();
    let mut o = t.open();
    assert_eq!(o.prefs.nudge, 1.0);
    o.prefs.set(|p| p.nudge = 2.0);
    o.disk.finish();
    assert_eq!(t.text("settings.json.broken"), "{ broken");
    assert_eq!(t.open().prefs.nudge, 2.0);
}

#[test]
fn what_cannot_be_written_is_told() {
    let t = Temp::new("full");
    std::fs::write(&t.0, "a file where the folder goes").unwrap();
    let mut o = t.open();
    o.prefs.set(|p| p.nudge = 2.0);
    o.disk.finish();
    assert!(o.disk.problem().is_some() && o.disk.problem().is_none());
    std::fs::remove_file(&t.0).unwrap();
}

fn event(n: i64) -> Event {
    Event { at: n, kind: "App".into(), label: format!("Event {n}"), ..Event::default() }
}

#[test]
fn the_diary_keeps_the_last_events() {
    let t = Temp::new("diary");
    let mut o = t.open();
    o.prefs.set(|p| p.events_kept = 100);
    o.diary.keep(100);
    (0..1000).for_each(|n| o.log(event(n)));
    assert!((100..=125).contains(&o.diary.list().len()));
    o.disk.finish();
    assert_eq!(o.diary.bytes(), t.text("diary.jsonl").len());
    drop(o);
    let mut o = t.open();
    assert_eq!((o.diary.list().len(), o.diary.list().back().unwrap().at), (100, 999));
    assert!(o.diary.export("1.0").contains("Event 999"));
    o.prefs.set(|p| p.keep_events = false);
    o.log(event(1000));
    assert_eq!(o.diary.list().len(), 100);
    o.diary.clear();
    o.disk.finish();
    assert!(!Path::new(&t.0.join("diary.jsonl")).exists());
}

#[test]
fn replies_are_counted_by_local_day() {
    const DAY: i64 = 86_400;
    let mut o = Own::nowhere();
    let now = 20_000 * DAY + 1800;
    let r = |at, agent: &str, cost| Reply { at, agent: agent.into(), tokens: 100, cached: 40, cost };
    o.count(r(now, "Claude", 0.5));
    o.count(r(now - 3600, "Codex", -1.0));
    o.count(r(now - 3600, "Codex", -1.0));
    o.count(r(now - 7 * DAY, "Codex", 1.0));
    let tokens = |d: usize, offset| o.usage.days(d, now, offset).iter().map(|d| d.tokens).collect::<Vec<_>>();
    assert_eq!(tokens(2, 0), [200, 100]);
    assert_eq!(tokens(2, 3600), [0, 300], "an hour ahead, it is the same day");
    let a = o.usage.agents(7, now, 0);
    assert_eq!((a[0].0, a[0].1.replies, a[0].1.cost), ("Codex", 2, None));
    assert_eq!((a[1].0, a[1].1.cost), ("Claude", Some(0.5)));
}
