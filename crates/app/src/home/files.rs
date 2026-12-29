// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents opened last, as folders or as rows.
use crate::bell::Tone;
use super::shelf::Cover;
use super::{Msg, Place, Pop, folder, look, msg, server, storage};
use crate::settings::storage::is_one;
use crate::shell::Pop as Over;
use crate::words::say;
use crate::{Kalka, state::now, t};
use kalka_net::{Document, Stored};
use kalka_ui::theme::*;
use kalka_ui::{Align, Enter, Face, Field, Float, Icon, Item, Ui, bx, txt};
use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;

/// Copies of documents on their way.
#[derive(Default)]
pub struct Copies(Vec<Receiver<Option<PathBuf>>>);

/// Copies a document beside itself; the copy then leads the list.
pub(super) fn duplicate(k: &mut Kalka, from: PathBuf) {
    let copy = t("{0} copy");
    let told = k.apart(move || copy_beside(&from, copy));
    k.home.copies.0.push(told)
}
pub(super) fn woken(k: &mut Kalka) {
    let mut done = vec![];
    k.home.copies.0.retain(|c| match c.try_recv() {
        Ok(to) => {
            done.push(to);
            false
        }
        Err(std::sync::mpsc::TryRecvError::Empty) => true,
        Err(_) => {
            done.push(None);
            false
        }
    });
    for to in done {
        match to {
            Some(p) => {
                k.own.prefs.opened(&p.to_string_lossy(), now());
                k.fill_shelf()
            }
            None => k.say_so(Tone::Wrong, t("This document could not be duplicated.").into()),
        }
    }
}

/// `named` says how a copy is called, `{0} copy`; the next ones take a number.
fn copy_beside(from: &Path, named: &str) -> Option<PathBuf> {
    let name = named.replace("{0}", &from.file_stem()?.to_string_lossy());
    let end = from.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let to = (1..1000).map(|n| from.with_file_name(if n == 1 { format!("{name}{end}") } else { format!("{name} {n}{end}") })).find(|p| !kalka_here::exists(&p))?;
    if copy_all(from, &to).is_err() {
        // Half a document is worse than none. It was not there before.
        let _ = if kalka_here::is_dir(&to) { kalka_here::fs::remove_dir_all(&to) } else { kalka_here::fs::remove_file(&to) };
        return None;
    }
    Some(to)
}
/// What a link leads to is not the document's: links are left out.
fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    if !kalka_here::is_dir(&from) {
        return kalka_here::fs::copy(from, to).map(|_| ());
    }
    kalka_here::fs::create_dir(to)?;
    for e in kalka_here::fs::read_dir(from)? {
        let e = e?;
        if !e.file_type()?.is_symlink() {
            copy_all(&e.path(), &to.join(e.file_name()))?
        }
    }
    Ok(())
}

/// When it was last opened, as people say it: days are those of the calendar.
fn when(at: i64, now: i64, offset: i64) -> String {
    let day = |v: i64| (v + offset).div_euclid(86_400);
    let ago = (now - at).max(0);
    match day(now) - day(at) {
        ..=0 if ago < 60 => t("Just now").into(),
        ..=0 if ago < 3600 => say("{0} min ago", &[&(ago / 60)]),
        ..=0 => say("{0} h ago", &[&(ago / 3600)]),
        1 => t("Yesterday").into(),
        n @ 2..7 => say("{0} d ago", &[&n]),
        _ => {
            let (y, m, d) = crate::when::date(day(at));
            format!("{y}-{m:02}-{d:02}")
        }
    }
}

fn age(e: &Entry, now: i64, offset: i64) -> String {
    if matches!(e.what, What::Example) { t("An example to look into").into() } else { when(e.at, now, offset) }
}

/// A document of the list.
#[derive(Clone, Copy)]
pub(super) struct Entry<'a> {
    /// Where it is; on the server or in the storage, where its copy here is, if there is one, else its id.
    pub path: &'a Path,
    name: &'a str,
    at: i64,
    what: What<'a>,
}
#[derive(Clone, Copy)]
enum What<'a> {
    Here,
    /// The one that comes with the app, for as long as there is nothing else.
    Example,
    /// It was never saved: its path is the one of the copy the app keeps.
    Draft,
    /// It is on the server or in the storage, and was opened here.
    Copied,
    Shared(&'a Document),
    Stored(&'a Stored),
}
impl Entry<'_> {
    fn open(&self) -> crate::Msg {
        msg(match self.what {
            What::Example => Msg::OpenExample,
            What::Draft => Msg::OpenDraft(self.path.into()),
            What::Shared(d) => Msg::OpenShared(d.id.clone(), d.name.clone()),
            What::Stored(d) => Msg::OpenStored(d.id.clone(), d.name.clone()),
            What::Here | What::Copied => Msg::Open(self.path.into()),
        })
    }
}

/// Stands for the path of the example, which is no file.
pub(super) const EXAMPLE: &str = "kalka:example";
/// The documents to show, the last one first.
pub(super) fn listed(k: &Kalka) -> Vec<Entry<'_>> {
    let place = server::shown(k);
    if matches!(place, Place::Server | Place::Trash) || place == Place::Home && crate::cloud::in_cloud() {
        let url = &k.own.prefs.account.url;
        let copy = |d: &Document| k.own.prefs.copied.iter().find(|c| c.id == d.id && c.url == *url).map(|c| c.path.as_str());
        return k.home.server.mains().map(|d| Entry { path: Path::new(copy(d).unwrap_or(&d.id)), name: &d.name, at: d.touched / 1000, what: What::Shared(d) }).collect();
    }
    if place == Place::Storage {
        let url = k.storage().map(|s| s.url).unwrap_or_default();
        let copy = |d: &Stored| k.own.prefs.copied.iter().find(|c| c.id == d.id && c.url == url).map(|c| c.path.as_str());
        return k.home.storage.of(&url).iter().map(|d| Entry { path: Path::new(copy(d).unwrap_or(&d.id)), name: &d.name, at: d.touched / 1000, what: What::Stored(d) }).collect();
    }
    let binned = k.home.binned.as_ref().map(|l| &l.copy);
    let drafts = k.files.drafts.iter().filter(|l| Some(&l.copy) != binned).map(|l| Entry { path: &l.copy, name: &l.name, at: l.at as i64, what: What::Draft });
    let recent = k.own.prefs.recent.iter().filter_map(|r| {
        let path = Path::new(r.path.as_str());
        let what = if k.copy_of(path).is_some() { What::Copied } else { What::Here };
        // One of the server is not of this computer, though a copy is.
        let hidden = place == Place::Local && matches!(what, What::Copied);
        (!hidden).then(|| Entry { path, name: path.file_stem().and_then(|n| n.to_str()).unwrap_or(&r.path), at: r.at, what })
    });
    let mut all: Vec<Entry> = drafts.chain(recent).collect();
    all.sort_by_key(|e| std::cmp::Reverse(e.at));
    if all.is_empty() && place == Place::Home {
        all.push(Entry { path: Path::new(EXAMPLE), name: crate::welcome::sample::NAME, at: 0, what: What::Example })
    }
    all
}

pub(super) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let s = &k.home;
    let place = server::shown(k);
    let rows = k.own.prefs.home_rows;
    let all = listed(k);
    ui.row("head", bx().w(wide).h(36.0).mid().gap(8.0), |ui| {
        match place {
            Place::Home => ui.text(t("Recent"), txt(15.0).semibold().fill()),
            Place::Server => ui.text(&k.own.prefs.account.server, txt(24.0).face(Face::Display).line(30.0).fill()),
            Place::Storage => ui.text(t("Shared storage"), txt(24.0).face(Face::Display).line(30.0).fill()),
            _ => ui.text(t("Local files"), txt(24.0).face(Face::Display).line(30.0).fill()),
        };
        if matches!(place, Place::Home | Place::Local) && !k.own.prefs.recent.is_empty() {
            ui.icon_button("clear", Icon::Trash, 28.0, false, msg(Msg::ForgetAll)).tip(t("Clear this list. The documents stay where they are."), "");
        }
        if !all.is_empty() {
            ui.row("shapes", bx().w(68.0), |ui| {
                ui.segments("shape", |ui| {
                    ui.icon_segment("folders", Icon::Grid4, !rows, msg(Msg::Rows(false))).tip(t("As folders"), "");
                    ui.icon_segment("rows", Icon::List, rows, msg(Msg::Rows(true))).tip(t("As a list"), "");
                });
            });
            ui.row("find", bx().size(252.0_f32.min(wide * 0.36), 36.0).mid().gap(10.0).pad_xy(12.0, 0.0).round(10.0).border(EDGE), |ui| {
                ui.icon(Icon::Search, 14.0, INK_MUTED);
                ui.field("field", &s.find, Field::new(txt(14.0)).hint(t("Search documents…"))).on_text(|s| msg(Msg::Find(s)));
            });
        }
    });
    ui.space(20.0);
    if place == Place::Server && server::instead(k, ui, wide) || place == Place::Storage && storage::instead(k, ui, wide) {
        return;
    }
    let looked = s.find.trim().to_lowercase();
    // By its name, or by where it is, or by its branches.
    let found = |e: &Entry| {
        looked.is_empty()
            || e.name.to_lowercase().contains(&looked)
            || match e.what {
                What::Here => e.path.to_string_lossy().to_lowercase().contains(&looked),
                What::Shared(d) => s.server.branches(&d.id).any(|b| b.name.to_lowercase().contains(&looked)),
                What::Example | What::Draft | What::Copied | What::Stored(_) => false,
            }
    };
    let (none, many) = (all.is_empty(), all.len());
    let shown: Vec<(usize, Entry)> = all.into_iter().enumerate().filter(|(_, e)| found(e)).collect();
    if let Some(l) = &k.home.binned {
        ui.row("binned", bx().w(wide).h(44.0).mid().gap(8.0).pads(14.0, 0.0, 8.0, 0.0).round(10.0).bg(FIELD), |ui| {
            ui.text(say("“{0}” is deleted.", &[&l.name]), txt(14.0).fill());
            ui.text_button("undo", t("Undo"), false, msg(Msg::Unbin));
        });
        ui.space(20.0)
    }
    // While one looks, the page keeps its height: shorter, it would go down and the field with it.
    let in_line = if wide >= 1024.0 { 4.0 } else if wide >= 600.0 { 3.0 } else { 2.0 };
    let each = ((wide - look::GAPS.0 * (in_line - 1.0)) / in_line).floor();
    let high = |n: usize| match n {
        0 => 0.0,
        n if rows => n as f32 * 54.0 - 2.0,
        n => {
            let lines = (n as f32 / in_line).ceil();
            lines * (each * look::FOLDER).round() + (lines - 1.0) * look::GAPS.1
        }
    };
    let kept = (high(many) - high(shown.len())).max(0.0);
    if shown.is_empty() {
        let (title, more) = if none { (t("Nothing opened yet").into(), t("The documents you open show here.")) } else { (say("Nothing found for “{0}”", &[&s.find.trim()]), "") };
        ui.col("none", bx().w(wide).pad(24.0).gap(4.0).round(12.0).bg(CARD).align(Align::Center), |ui| {
            ui.text(title, txt(14.0).medium());
            if !more.is_empty() {
                ui.text(more, txt(14.0).color(INK_MUTED));
            }
        });
        ui.space((kept - 68.0).max(0.0));
        return;
    }
    let (now, offset) = (now(), k.home.offset);
    if rows {
        ui.col("rows", bx().w(wide).gap(2.0), |ui| {
            for (n, (i, e)) in shown.into_iter().enumerate() {
                row(k, ui, i, e, age(&e, now, offset), comes(n))
            }
        });
        ui.space(kept);
        return;
    }
    ui.row("folders", bx().w(wide).gap(look::GAPS.0).wrap(look::GAPS.1), |ui| {
        for (n, (i, e)) in shown.into_iter().enumerate() {
            let cover = s.shelf.of(e.path);
            ui.stack(("folder", e.path), bx().size(each, (each * look::FOLDER).round()).enter(comes(n)).settles(), |ui| {
                let hot = ui.hot();
                folder::view(ui, each, hot, cover);
                let front = bx().size(each, look::FRONT).mid().gap(6.0).pads(14.0, 0.0, 8.0, 0.0).float(Float::At(0.0, (each * look::FOLDER).round() - look::FRONT));
                ui.row("front", front, |ui| {
                    ui.col("words", bx().fill_w(), |ui| {
                        ui.text(e.name, txt(14.0).medium().line(20.0).fill());
                        ui.text(age(&e, now, offset), txt(13.0).color(INK_LABEL).line(18.0).fill());
                    });
                    mark(k, ui, &e, PAPER_MARK);
                    more(k, ui, i, e, hot)
                });
            })
            .on_click(e.open());
        }
    });
    ui.space(kept)
}

/// One after the other, the first ones only: no one waits for the last.
fn comes(n: usize) -> Enter {
    Enter::From(0.0, 14.0, n.min(8) as f32 * 0.03)
}

/// Says that a document was never saved, that it is shared, that it is in the official app's format, or how many branches it has.
fn mark(k: &Kalka, ui: &mut Ui<crate::Msg>, e: &Entry, ground: Ink) {
    let words = match e.what {
        What::Here | What::Example => return,
        What::Draft => t("Draft").to_string(),
        What::Copied => {
            let stored = k.copy_of(e.path).is_some_and(|c| is_one(&c.url));
            ui.icon(if stored { Icon::Cloud } else { Icon::Server }, 14.0, INK_LABEL);
            return;
        }
        What::Stored(d) if d.is_ours() => return,
        What::Stored(_) => ".fig".into(),
        What::Shared(d) => match k.home.server.branches(&d.id).count() {
            0 => return,
            1 => t("1 branch").into(),
            n => say("{0} branches", &[&n]),
        },
    };
    ui.row("mark", bx().h(22.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(ground), |ui| {
        ui.text(words, txt(12.0).medium());
    });
}

/// The three dots of a document, once it is pointed at, and their menu.
fn more<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, i: usize, e: Entry, hot: bool) {
    let mine = Over::Home(Pop::File(i));
    let open = k.pop == Some(mine);
    ui.row("more", bx().size(28.0, 28.0).center().round(6.0).hover(FIELD_HOVER), |ui| {
        if hot || open {
            ui.icon(Icon::More, 16.0, INK);
        }
        if open {
            let path = || e.path.to_path_buf();
            let forget = || Item::new(t("Remove from this list"), msg(Msg::Forget(path())));
            let twice = |m| Item::new(t("Duplicate"), msg(m));
            let mut items = vec![Item::new(t("Open"), e.open())];
            match e.what {
                What::Here => items.extend([twice(Msg::Duplicate(path())), Item::LINE, forget()]),
                What::Draft => items.extend([twice(Msg::CopyDraft(path())), Item::LINE, Item::new(t("Delete"), msg(Msg::Bin(path()))).danger()]),
                What::Copied => items.extend([Item::LINE, forget()]),
                What::Example | What::Stored(_) => {}
                What::Shared(d) => {
                    items.extend(k.home.server.branches(&d.id).map(|b| Item::new(say("Open branch {0}", &[&b.name]), msg(Msg::OpenShared(b.id.clone(), b.name.clone())))));
                    if server::can_bin(k, d) {
                        items.extend([Item::LINE, Item::new(t("Move to trash"), msg(Msg::BinShared(d.id.clone(), d.name.clone()))).danger()])
                    }
                }
            }
            ui.menu("menu", Float::UnderRight(4.0), 180.0, items, crate::Msg::Pop(None))
        }
    })
    .on_click(crate::Msg::Pop((!open).then_some(mine)));
}

fn row<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, i: usize, e: Entry<'a>, when: String, comes: Enter) {
    let picture = k.home.shelf.of(e.path).and_then(Cover::picture);
    ui.row(("row", e.path), bx().fill_w().h(52.0).mid().gap(14.0).pads(8.0, 0.0, 8.0, 0.0).round(8.0).hover(HOVER).enter(comes).settles(), |ui| {
        let hot = ui.hot();
        ui.stack("cover", bx().size(58.0, 36.0).center().round(4.0).bg(SHEET), |ui| match picture {
            Some(p) => {
                ui.image("picture", bx().size(58.0, 36.0), p, 4.0);
            }
            None => {
                ui.icon(Icon::Picture, 16.0, SHEET_MARK);
            }
        });
        ui.text(e.name, txt(14.0).medium().fill());
        mark(k, ui, &e, FIELD);
        ui.text(when, txt(13.0).color(INK_MUTED));
        more(k, ui, i, e, hot)
    })
    .on_click(e.open());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_are_those_of_the_calendar() {
        // The 26th of December 2026, at 9 in the morning, an hour east of Greenwich.
        let now = 1_798_272_000;
        let of = |ago: i64| when(now - ago, now, 3600);
        assert_eq!((of(5), of(300), of(3600 * 5)), ("Just now".into(), "5 min ago".into(), "5 h ago".into()));
        // The evening before is yesterday, however few hours ago it was.
        assert_eq!((of(3600 * 11), of(86_400 * 3)), ("Yesterday".into(), "3 d ago".into()));
        assert_eq!(of(86_400 * 20), "2026-12-06");
        assert_eq!(when(now + 50, now, 0), "Just now")
    }

    #[test]
    fn a_copy_goes_beside_and_takes_a_free_name() {
        let dir = std::env::temp_dir().join(format!("kalka-home-{}", kalka_here::run_number()));
        let _ = kalka_here::fs::remove_dir_all(&dir);
        kalka_here::fs::create_dir_all(dir.join("Pomelo/pages")).unwrap();
        kalka_here::fs::write(dir.join("Pomelo/pages/a.html"), "a").unwrap();
        kalka_here::fs::write(dir.join("Quay.kalka"), "zip").unwrap();
        let copy = |n: &str| copy_beside(&dir.join(n), "{0} copy").map(|p| p.file_name().unwrap().to_string_lossy().into_owned());
        assert_eq!((copy("Pomelo"), copy("Pomelo"), copy("Quay.kalka")), (Some("Pomelo copy".into()), Some("Pomelo copy 2".into()), Some("Quay copy.kalka".into())));
        assert_eq!(kalka_here::fs::read(dir.join("Pomelo copy/pages/a.html")).unwrap(), b"a");
        assert_eq!(copy("Gone.kalka"), None);
        assert!(!kalka_here::exists(&dir.join("Gone copy.kalka")));
        kalka_here::fs::remove_dir_all(dir).unwrap()
    }
}
