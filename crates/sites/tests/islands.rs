// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page of the real Astro with pieces of React, Vue, Svelte, Solid and Preact. `KALKA_ISLANDS` is what
//! `islands/make.sh` makes: each trial works on a copy of it. Without it, nothing is tried.
mod code;
use code::*;
use kalka_net::Net;
use kalka_sites::Trouble;
use kalka_sites::code::Project;
use kalka_sites::forms;
use kalka_sites::model::*;
use std::path::PathBuf;
use std::time::Instant;

fn trial(name: &str) -> Option<Trial> {
    Trial::of(name, &PathBuf::from(std::env::var_os("KALKA_ISLANDS")?))
}
fn look(name: &str, value: &str, size: Size, state: State) -> What {
    What::Style { style: vec![(name.into(), value.into())], size, state, reach: Reach::Here }
}
/// The page without what a browser is told of the pieces: it says their words too.
fn seen(p: &Page) -> String {
    body(html(p)).split("<astro-island").enumerate().map(|(i, x)| if i == 0 { x } else { x.split_once('>').map_or("", |x| x.1) }).collect()
}

#[test]
fn pieces_of_each_kind_change_in_their_own_files() {
    let Some(mut t) = trial("kinds") else { return };
    let before = t.all();
    let p = t.site.open(None).unwrap();
    // A list of each says how many it draws.
    let count = |file: &str, at: &str| p.parts[&format!("file:src/components/{file}")].pieces[at].repeats.as_ref().map(|r| r.count);
    assert_eq!([count("react/Hero.tsx", "0.4"), count("vue/Team.vue", "1.4"), count("svelte/Faq.svelte", "2.6"), count("solid/Counter.tsx", "0.1")], [Some(6), Some(2), Some(3), Some(2)]);
    let mut edits = vec![];
    // What each says: given by the page, by a list, by what it is made with, written there.
    for (was, now) in [("A hero of React", "One of \"mine\""), ("Quick", "Swift & sure"), ("A team of Vue", "Two"), ("Today&#39;s", "It's late"), ("Second of two", "Vue {{ a }} <"), ("Questions of Svelte", "Three"), ("And it is open", "Svelte {b}"), ("Is it far?", "Is it \"near\"?"), ("Solid as rock", "Four"), ("Not counted yet", "Solid {c}"), ("Said by Preact", "Five"), ("Only in the browser", "Six")] {
        edits.push(edit(&origin(&p, was).0, What::Words(now.replace('&', "&amp;").replace('<', "&lt;"))))
    }
    for (of, name, size, state) in [("A link of React", "10px", Size::All, State::Always), ("Someone", "11px", Size::All, State::Hover), ("A link of Vue", "12px", Size::Phone, State::Always), ("A link of Svelte", "13px", Size::All, State::Hover), ("Solid counts", "14px", Size::Tablet, State::Always)] {
        edits.push(edit(&origin(&p, of).1, look("padding-left", name, size, state)))
    }
    for of in ["A link of React", "A link of Vue"] {
        edits.push(edit(&origin(&p, of).1, What::Link("/new".into())))
    }
    let planned = t.site.plan(&p, &edits);
    assert!(planned.iter().all(Result::is_ok), "{planned:#?}");
    let start = Instant::now();
    let q = t.send(&p, &edits);
    println!("sent in {:?}", start.elapsed());
    let (h, all) = (seen(&q), html(&q).to_string());
    for now in ["Swift &amp; sure", "Vue {{ a }} &lt;", "Svelte {b}", "Solid {c}", ">Two<", ">Three<", ">Four<", ">Five<", ">Six<", "href=\"/new\""] {
        assert!(h.contains(now) || h.contains(&now.replace('{', "&#123;").replace('}', "&#125;")), "{now}\n{h}")
    }
    for now in ["10px", "11px", "12px", "13px", "14px"] {
        assert!(all.contains(&format!("padding-left: {now}")), "{now}")
    }
    assert_eq!(t.all(), before);
    t.publish();
    assert!(t.real("src/data/faq.json").contains("Is it \\\"near\\\"?"));
    assert!(t.real("src/components/vue/Team.vue").contains("It\\'s late") || t.real("src/components/vue/Team.vue").contains("\"It's late\""));
    // What goes to a browser alone was read there.
    assert!(t.real("src/pages/index.astro").contains("client:only=\"react\" title=\"Six\""));
    t.undo();
    assert_eq!(t.all(), before);
    assert_eq!(seen(&t.again(&p)), seen(&p));
}
#[test]
fn elements_are_copied_moved_and_taken_away() {
    let Some(mut t) = trial("order") else { return };
    let before = t.all();
    let p = t.site.open(None).unwrap();
    for (words, before) in [("A link of React", "Count is"), ("A link of Vue", "More of them"), ("A link of Svelte", "Show more")] {
        let (of, near) = (origin(&p, words).1, origin(&p, before).1);
        let q = t.send(&p, &[edit(&of, What::Move { near: near.clone(), side: Side::Before })]);
        let h = seen(&q);
        assert!(h.find(words) < h.find(before) && seen(&p).find(words) > seen(&p).find(before), "{words}");
        t.site.changes(false).unwrap().iter().for_each(|c| t.site.discard(&c.id).unwrap());
        let p = t.again(&p);
        let q = t.send(&p, &[edit(&of, What::Copy)]);
        assert!(seen(&q).matches("<a ").count() > seen(&p).matches("<a ").count());
        t.site.changes(false).unwrap().iter().for_each(|c| t.site.discard(&c.id).unwrap());
    }
    // An entry of a list of each.
    let p = t.again(&p);
    let entry = |words: &str| {
        let h = html(&p);
        let at = body(h).find(&format!(">{words}<")).unwrap();
        let tag = &body(h)[..at];
        let from = tag.rfind(&format!("{ENTRY}=\"")).unwrap() + ENTRY.len() + 2;
        Origin::of(None, Some(tag[from..].split('"').next().unwrap()))
    };
    let edits: Vec<Edit> = ["Calm", "Today&#39;s", "Wait"].iter().map(|w| edit(&entry(w), What::Remove)).collect();
    let q = t.send(&p, &edits);
    let h = seen(&q);
    assert!(!h.contains(">Calm<") && !h.contains(">Today&#39;s<") && !h.contains(">Wait<") && h.contains(">Quick<") && h.contains(">Read<"));
    t.publish();
    t.undo();
    assert_eq!(t.all(), before);
}
#[test]
fn a_form_only_changes_its_looks() {
    let Some(mut t) = trial("form") else { return };
    let p = t.site.open(None).unwrap();
    let h = html(&p).to_string();
    let (label, note, send) = (origin(&p, "Your address").1, origin(&p, "We only write").1, origin(&p, "Send it").1);
    let whole = Origin::of(Some("file:src/pages/index.astro@0.1.11"), None);
    assert_eq!(forms::lost(&h, &label), ["email"]);
    assert!(forms::lost(&h, &note).is_empty() && forms::lost(&h, &send).is_empty());
    assert_eq!(forms::lost(&h, &whole), ["email", "message"]);
    let q = t.send(&p, &[edit(&send, What::Words("Go".into())), edit(&send, look("color", "rgb(1, 2, 3)", Size::All, State::Hover)), edit(&note, What::Remove)]);
    assert!(seen(&q).contains(">Go<") && !seen(&q).contains("We only write"));
    t.publish();
    let now = t.real("src/components/vue/Ask.vue");
    for kept in ["@submit.prevent=\"sent = true\"", "v-model=\"mail\" type=\"email\" name=\"email\" required", "name=\"message\" placeholder=\"Say hello\"", "const sent = ref(false);"] {
        assert!(now.contains(kept), "{now}")
    }
}
#[test]
fn nothing_someone_else_wrote_is_lost() {
    let Some(mut t) = trial("others") else { return };
    for (file, words, theirs, other) in [("src/components/vue/Team.vue", "Second of two", "First of two", "Theirs"), ("src/components/svelte/Faq.svelte", "And it is open", "Closed, big", "Theirs"), ("src/components/react/Hero.tsx", "A link of React", "New in React", "Theirs")] {
        let p = t.site.open(None).unwrap();
        let first = t.real(file);
        let e = [edit(&origin(&p, words).0, What::Words("Mine".into()))];
        t.write(file, &first.replace(theirs, other));
        assert_eq!(refused(t.site.send(&p, &e)), "version");
        let p = t.again(&p);
        t.send(&p, &e);
        t.write(file, &first.replace(theirs, "Theirs again"));
        t.publish();
        assert_eq!(t.real(file), first.replace(theirs, "Theirs again").replace(words, "Mine"));
        t.write(file, &t.real(file).replace("Theirs again", "Theirs still"));
        t.undo();
        assert_eq!(t.real(file), first.replace(theirs, "Theirs still"));
    }
}
#[test]
fn a_cut_is_taken_up_again() {
    let Some(mut t) = trial("cut") else { return };
    let before = t.all();
    let p = t.site.open(None).unwrap();
    let e = [edit(&origin(&p, "Second of two").0, What::Words("Mine".into())), edit(&origin(&p, "And it is open").1, look("color", "rgb(1, 2, 3)", Size::All, State::Always))];
    t.send(&p, &e);
    // The computer stopped, one of the two files being written.
    let file = "src/components/vue/Team.vue";
    t.write(file, &t.real(file).replace("Second of two", "Mine"));
    t.site = Project::new(&Net::new(), &t.folder(), &t.at.join("room"), &node()).unwrap();
    assert_eq!(t.site.changes(false).unwrap().len(), 2);
    assert!(html(&t.again(&p)).contains(">Mine<"));
    t.publish();
    t.undo();
    assert_eq!(t.all(), before);
}
#[test]
fn what_breaks_a_piece_is_said() {
    let Some(mut t) = trial("broken") else { return };
    let p = t.site.open(None).unwrap();
    for (file, was, now) in [("src/components/vue/Team.vue", "<ul>", "<ul><b>"), ("src/components/svelte/Faq.svelte", "{/each}", "{/if}"), ("src/components/react/Hero.tsx", "<ul>", "<ul><b>")] {
        let good = t.real(file);
        t.write(file, &good.replacen(was, now, 1));
        match t.site.open(None) {
            Err(Trouble::Refused(c, why)) => {
                println!("{file}: {why}\n");
                assert!(c == "tool" && !why.is_empty(), "{c} {why}")
            }
            r => panic!("{file} {r:?}"),
        }
        t.write(file, &good);
        assert_eq!(seen(&t.again(&p)), seen(&p));
    }
}
#[test]
fn a_large_page_stays_quick() {
    let Some(mut t) = trial("large") else { return };
    let page = "src/pages/index.astro";
    let many: String = (0..70).map(|i| format!("\t\t<Badge>React {i}</Badge><Quote by=\"P{i}\">Preact {i}</Quote>\n\t\t<Old client:load title=\"Svelte {i}\" />\n")).collect();
    t.write(page, &t.real(page).replace("\t</body>", &format!("{many}\t</body>")));
    let start = Instant::now();
    let p = t.site.open(None).unwrap();
    println!("first {:?}, {} elements", start.elapsed(), html(&p).matches(FROM).count());
    let e = [edit(&origin(&p, "Svelte 50").0, What::Words("Mine".into())), edit(&origin(&p, "React 60").1, look("color", "rgb(1, 2, 3)", Size::All, State::Always))];
    let start = Instant::now();
    assert!(t.site.plan(&p, &e).iter().all(Result::is_ok));
    println!("plan {:?}", start.elapsed());
    assert!(start.elapsed().as_millis() < 300);
    let start = Instant::now();
    let p = t.send(&p, &e);
    println!("send {:?}", start.elapsed());
    assert!(seen(&p).contains(">Mine<") && start.elapsed().as_secs() < 15);
}

#[test]
fn what_was_sent_is_taken_away_and_comes_again() {
    let Some(mut t) = trial("cross") else { return };
    let p = t.site.open(None).unwrap();
    let edits = [edit(&origin(&p, "A hero of React").0, What::Words("Changed".into()))];
    let q = t.send(&p, &edits);
    let mut way = t.site.way_back().unwrap();
    t.site.cross(&mut way).unwrap();
    // Nothing waits, and the first page is good again without being read.
    assert!(t.site.changes(false).unwrap().is_empty() && t.site.plan(&p, &edits)[0].is_ok());
    assert!(html(&t.again(&p)).contains("A hero of React"));
    t.site.cross(&mut way).unwrap();
    assert_eq!(t.site.changes(false).unwrap().len(), 1);
    assert!(t.site.plan(&q, &[edit(&origin(&q, "Changed").0, What::Words("More".into()))])[0].is_ok());
    // Someone wrote in the file since.
    let file = p.parts.keys().find(|f| q.parts.get(*f).is_some_and(|x| x.version != p.parts[*f].version)).unwrap().trim_start_matches("file:").to_string();
    let theirs = format!("{}\n", t.real(&file));
    t.write(&file, &theirs);
    assert!(matches!(t.site.cross(&mut way), Err(Trouble::Refused(c, _)) if c == "conflict"));
    assert_eq!(t.site.changes(false).unwrap().len(), 1)
}
