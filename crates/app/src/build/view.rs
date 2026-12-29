// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a site shows: the way in, its pages, its style, what changed on it and where that goes.
use super::agents::{Stand, Wish};
use super::changes::{self, Made};
use super::tools::{self, Tool, cannot};
use crate::layout::isle;
use super::sizes;
use super::{Doing, Msg, NAME, Open, Step, board, lost_fields, variable};
use crate::design::{ground, swatch};
use crate::parts::tint;
use crate::settings::bricks::icon_word;
use crate::settings::{Hidden, library as logo};
use crate::sizes::{Choice, Size as Screen};
use crate::cloud::Closed;
use crate::words::say;
use crate::{Kalka, Tab, t};
use kalka_doc::Doc;
use kalka_sites::model::{Origin, Picture, Planned, Reach, Side, Size, State, What};
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Act, Align, Cursor, Enter, Face, Field, Float, Icon, Ink, Key, Mods, Painter, Press, Rect, Ui, bx, title, txt};

type U<'a> = Ui<'a, crate::Msg>;
pub(super) fn on(m: Msg) -> crate::Msg {
    crate::Msg::Build(m)
}

// ---- the bar of the window

pub const SWITCH: (f32, f32) = (156.0, 32.0);
/// From the design to the site, between home and the tabs.
pub fn switch(k: &Kalka, ui: &mut U) {
    let site = k.in_build();
    ui.stack("switch", bx().size(SWITCH.0, SWITCH.1).round(8.0).bg(SEGMENT), |ui| {
        // The pill leaves with its front, and its back follows: it stretches on its way, as what is behind the
        // window slides.
        const PAD: f32 = 2.0;
        let half = SWITCH.0 / 2.0 - PAD;
        let to = if site { 1.0 } else { 0.0 };
        let (front, back) = (ui.ease("front", to, 0.26), ui.ease("back", to, 0.44));
        let (left, right) = (front.min(back), front.max(back));
        ui.rect("pill", bx().size(half + (right - left) * half, SWITCH.1 - PAD * 2.0).round(6.0).bg(SEGMENT_ON).float(Float::At(PAD + left * half, PAD)));
        ui.row("words", bx().fill().pad(PAD), |ui| {
            for (words, to) in [(t("Design"), false), (NAME, true)] {
                let is = site == to;
                ui.row(words, bx().fill().center().round(6.0), |ui| {
                    let ink = ui.lit(is || ui.hot(), INK_MUTED, INK);
                    ui.text(words, if is { title() } else { txt(13.0) }.color(ink));
                })
                .on_click(on(Msg::Switch(to)));
            }
        });
    });
}
/// The screens the page can be seen on, in the bar of the window.
pub fn strip(k: &Kalka, ui: &mut U) {
    let Some(o) = k.site().filter(|o| o.is_ready() && !o.contents.on) else { return };
    let all = Screen::ALL.map(|size| Choice { size, on: size == sizes::screen(o.size), there: true, own: o.leaf.used.iter().any(|s| sizes::screen(*s) == size) });
    crate::sizes::view(ui, "sizes", 30.0, &all, |s| on(Msg::Size(s)));
    ui.space(10.0)
}

/// What a tab is of: the tool of its site, or a design.
pub fn chip(ui: &mut U, tab: &Tab, ink: Ink) {
    match &tab.site {
        Some(o) if !o.way.tool.is_empty() && Tool::of(&o.way.tool) != Some(Tool::Folder) => mark(ui, &o.way.tool, 18.0),
        // What has no sign of its own is drawn like a design: a folder, a site that is still to be chosen.
        site => {
            ui.row("side", bx().size(18.0, 18.0).center(), |ui| {
                let icon = match site {
                    Some(o) if !o.way.tool.is_empty() => Icon::Folder,
                    Some(_) => Icon::Globe,
                    None => Icon::Frame,
                };
                ui.icon(icon, 14.0, ink);
            });
        }
    }
}
pub(super) fn mark(ui: &mut U, tool: &str, side: f32) {
    match Tool::of(tool) {
        Some(Tool::Folder) => {
            ui.row("logo", bx().size(side, side).center().round(side / 4.0).bg(PILL), |ui| {
                ui.icon(Icon::Folder, side * 0.56, INK_LABEL);
            });
        }
        _ => logo(ui, tool, side),
    }
}

/// What one does next with the site, at the end of the bar.
pub fn end(k: &Kalka, ui: &mut U) {
    let Some(o) = k.site().filter(|o| o.is_ready()) else { return };
    let quiet = txt(13.0).color(INK_MUTED);
    let n = o.count();
    if o.is_sending() {
        let words = if o.is_doing(Doing::Publishing) {
            t("Putting it online…")
        } else if o.is_doing(Doing::TakingBack) {
            t("Taking it back…")
        } else {
            t("Sending…")
        };
        ui.text(words, quiet);
    } else if o.review {
        // The panel of the review has a cross that does the same.
        if crate::top_bar::is_tight(ui) {
            return;
        }
        ui.text_button("on", t("Keep editing"), false, on(Msg::Review(false)));
    } else if n > 0 {
        let words = if n == 1 { t("Review 1 change").to_string() } else { say("Review {0} changes", &[&n]) };
        ui.text_button("review", &words, true, on(Msg::Review(true)));
    } else if !o.waiting.is_empty() && o.site.may.publish {
        ui.text_button("publish", online(o), true, on(Msg::Publish)).tip(&waits(o), "");
    } else if is_folder(o) && kalka_here::BROWSER && !crate::top_bar::is_tight(ui) {
        ui.text_button("code", t("Download the code"), false, on(Msg::Code(o.way.id.clone())));
    }
}
fn waits(o: &Open) -> String {
    let words = match &o.waiting[..] {
        _ if o.is(Tool::Github) => t("Your changes wait at GitHub. Visitors do not see them yet.").into(),
        [one] if o.waits_here() => say(if crate::cloud::in_cloud() { "“{0}” waits in Kalka Cloud. Visitors do not see it yet." } else { "“{0}” waits on this computer. Visitors do not see it yet." }, &[&page_of(o, one)]),
        all if o.waits_here() => say(if crate::cloud::in_cloud() { "{0} changes wait in Kalka Cloud. Visitors do not see them yet." } else { "{0} changes wait on this computer. Visitors do not see them yet." }, &[&all.len()]),
        [one] => say("“{0}” waits on the site. Visitors do not see it yet.", &[&page_of(o, one)]),
        all => say("{0} changes wait on the site. Visitors do not see them yet.", &[&all.len()]),
    };
    // One presses this to publish: what else goes with it is said before.
    if o.site.tool == "webflow" { format!("{words} {}", t("Webflow puts the whole site online at once.")) } else { words }
}
fn is_folder(o: &Open) -> bool {
    o.way.tool == Tool::Folder.word()
}
fn online(o: &Open) -> &'static str {
    t(if is_folder(o) && kalka_here::BROWSER { "Write in the project" } else if is_folder(o) { "Write in the folder" } else { "Put online" })
}

// ---- the way in

const CARD: f32 = 480.0;
/// Which site, in the place of the page there is not yet.
pub fn door<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    if let Some(tool) = k.peek {
        return peek(k, ui, tool);
    }
    let Some(o) = k.site() else { return };
    ui.stack("door", bx().fill().bg(ground(k)).clip(), |ui| {
        if matches!(o.step, Step::Opening | Step::Ready) && o.problem.is_none() {
            return super::opens::view(o, ui);
        }
        ui.paint("sheets", bx().fill(), sheets);
        ui.col("around", bx().fill().center().scroll().pad(20.0), |ui| {
            super::send::note(k, ui);
            let around = if o.step == Step::Choose { 20.0 } else { 28.0 };
            ui.col(("card", o.step as u8), kalka_ui::sheet().w(CARD).pads(around, 26.0, around, if o.step == Step::Choose { 20.0 } else { 28.0 }).round(16.0).bg(PAGE).enter(Enter::Rise), |ui| match o.step {
                Step::Choose => choose(k, o, ui),
                Step::Address => address(k, o, ui),
                Step::Keys if o.tool.is_none_or(|t| t == Tool::Shopify) => shop(o, ui),
                Step::Keys => keyed(o, ui),
                Step::Places => places(k, o, ui),
                Step::Trust => trust(o, ui),
                Step::Plugin => plugin(o, ui),
                Step::Make => super::make::view(o, ui),
                Step::Opening | Step::Ready => opening(k, o, ui),
            })
            .on_key(Key::Esc, Mods::NONE, on(if o.step == Step::Choose { Msg::Stop } else { Msg::Back }));
        });
    });
}
/// The same in a page of a browser: what Build opens, and under it where Build is.
fn peek(k: &Kalka, ui: &mut U, tool: Option<Tool>) {
    ui.stack("door", bx().fill().bg(ground(k)).clip(), |ui| {
        ui.paint("sheets", bx().fill(), sheets);
        ui.col("around", bx().fill().center().scroll().pad(20.0), |ui| {
            ui.col("card", kalka_ui::sheet().w(CARD).pads(20.0, 26.0, 20.0, 20.0).round(16.0).bg(PAGE).enter(Enter::Rise), |ui| {
                ui.row("title", bx().fill_w().pad_xy(8.0, 0.0), |ui| head(ui, false, t("Where is your site?"), t("It opens here as it is. You change it, then send it back.")));
                ui.space(20.0);
                ui.row("offered", bx().fill_w().gap(8.0), |ui| {
                    for one in Tool::OFFERED {
                        offered(ui, one, tool == Some(one), None)
                    }
                });
                ui.space(20.0);
                ui.hline();
                ui.space(18.0);
                ui.col("where", bx().fill_w().align(Align::Center).gap(14.0), |ui| {
                    let closed = k.cloud.sites.closed;
                    let words = match tool {
                        _ if closed == Closed::Plan => t("Build is in the Pro and Business plans. It is free in the desktop app.").into(),
                        _ if closed == Closed::Role => t("Ask to be an editor of this workspace to use Build.").into(),
                        Some(Tool::Github) => t("Download the app to open your code").into(),
                        Some(tool) => say("Download the app to open your {0} site", &[&tool.name()]),
                        None => t("Download the app to use Build").to_string(),
                    };
                    ui.text(words, txt(14.0).medium().line(20.0).wrap());
                    ui.row("ways", bx().gap(8.0), |ui| {
                        ui.text_button("app", t("Download the app"), true, crate::Msg::TopBar(crate::top_bar::Msg::GetApp));
                        if closed == Closed::Plan {
                            ui.text_button("plans", t("See the plans"), false, crate::Msg::Home(crate::home::Msg::Console));
                        } else if !crate::cloud::in_cloud() {
                            ui.text_button("sign", t("Log in"), false, crate::Msg::TopBar(crate::top_bar::Msg::LogIn));
                        }
                    });
                });
            })
            .on_key(Key::Esc, Mods::NONE, on(Msg::Stop));
        });
    });
}
/// A tool Build opens, as one chooses it.
fn offered(ui: &mut U, tool: Tool, is_on: bool, hours: Option<(u64, u64)>) {
    // What one thinks of is the code of the site, wherever it is kept.
    let name = if tool == Tool::Github { t("Codebase") } else { tool.name() };
    let r = ui.col(tool.word(), bx().fill_w().h(96.0).center().gap(10.0).round(12.0).bg(if is_on { FIELD_HOVER } else { FIELD }).hover(FIELD_HOVER), |ui| {
        mark(ui, tool.word(), 32.0);
        ui.text(name, txt(13.0).medium().line(18.0));
    });
    let r = if tool == Tool::Github { match hours {
            Some((used, most)) => r.tip(&say("A project at GitHub. Hours used this month: {0} of {1}.", &[&(used / 3600), &(most / 3600)]), ""),
            None => r.tip(t("A project at GitHub"), ""),
        }
    } else { r };
    r.on_click(on(Msg::Pick(tool)));
}
/// Pages that are not there yet, far behind.
fn sheets(p: &mut Painter, r: Rect) {
    let ink = INK.fade(0.035);
    let mut x = r.x + 60.0;
    for (i, (w, tall)) in [(300.0, 1.0), (300.0, 0.72), (150.0, 0.5), (300.0, 0.86), (150.0, 0.62), (300.0, 0.9)].into_iter().enumerate() {
        if x > r.right() {
            break;
        }
        let y = r.y + 56.0;
        let h = ((r.h - 112.0) * tall).max(120.0);
        p.round(Rect::new(x, y, w, h), 10.0, ink);
        p.round(Rect::new(x + 12.0, y + 12.0, w - 24.0, (h * 0.34).min(220.0)), 6.0, ink);
        let mut down = y + 24.0 + (h * 0.34).min(220.0);
        for part in [0.55, 0.8, if i % 2 == 0 { 0.7 } else { 0.4 }] {
            if down + 12.0 > y + h {
                break;
            }
            p.round(Rect::new(x + 12.0, down, (w - 24.0) * part, 10.0), 5.0, ink);
            down += 20.0
        }
        x += w + 28.0
    }
}
pub(super) fn head(ui: &mut U, back: bool, name: &str, words: &str) {
    ui.row("head", bx().fill_w().gap(8.0), |ui| {
        if back {
            ui.icon_button("back", Icon::ChevronLeft, 28.0, false, on(Msg::Back)).tip(t("Back"), "");
        }
        ui.col("said", bx().fill_w().gap(6.0), |ui| {
            ui.text(name, txt(20.0).face(Face::Display).line(28.0).fill().wrap());
            if !words.is_empty() {
                ui.text(words, txt(13.0).color(INK_MUTED).line(19.0).fill().wrap());
            }
        });
    });
}
fn choose<'a>(k: &'a Kalka, o: &'a Open, ui: &mut U<'a>) {
    ui.row("title", bx().fill_w().pad_xy(8.0, 0.0), |ui| head(ui, false, t("Where is your site?"), t("It opens here as it is. You change it, then send it back.")));
    ui.space(20.0);
    let known = &k.own.prefs.websites;
    if !known.is_empty() {
        // Five are in sight; the others are under them.
        let high = known.len().min(5) as f32 * KNOWN + if known.len() > 5 { KNOWN / 2.0 } else { 0.0 };
        ui.col("known", bx().fill_w().h(high).scroll(), |ui| {
            for w in known {
                ui.row(("site", &w.id), bx().fill_w().h(KNOWN).mid().gap(12.0).pads(8.0, 0.0, 8.0, 0.0).round(10.0).hover(FIELD), |ui| {
                    let hot = ui.hot();
                    mark(ui, &w.tool, 32.0);
                    ui.col("words", bx().fill_w().gap(1.0), |ui| {
                        ui.text(&*w.name, txt(14.0).medium().line(20.0).fill());
                        // Contents whose site is not known are told by where they are kept.
                        let look = txt(13.0).color(INK_MUTED).line(18.0).fill();
                        if w.tool == Tool::Folder.word() && kalka_here::BROWSER {
                            ui.text(t("Its code is kept in Kalka Cloud"), look);
                        } else if w.tool == Tool::Folder.word() {
                            ui.text(short(&w.door), look.tail());
                        } else {
                            ui.text(tools::bare(if w.address.is_empty() { &w.door } else { &w.address }), look);
                        }
                    });
                    let ours = w.tool == Tool::Folder.word() && kalka_here::BROWSER;
                    if ours && o.sure.as_ref() == Some(&w.id) {
                        // Nobody else has its code.
                        ui.text_button("delete", t("Delete it and its code"), false, on(Msg::Forget(w.id.clone())));
                    } else if hot && ours {
                        ui.small_button("code", Icon::Download, false, on(Msg::Code(w.id.clone()))).tip(t("Download the code"), "");
                        ui.small_button("forget", Icon::Close, false, on(Msg::Sure(w.id.clone()))).tip(t("Delete this project"), "");
                    } else if hot {
                        ui.small_button("forget", Icon::Close, false, on(Msg::Forget(w.id.clone()))).tip(t("Remove from this list"), "");
                    }
                })
                .on_click(on(Msg::Known(w.id.clone())));
            }
        });
        ui.space(12.0)
    }
    ui.col("tools", bx().fill_w().gap(8.0), |ui| {
        ui.row("offered", bx().fill_w().gap(8.0), |ui| {
            for tool in Tool::OFFERED.into_iter().filter(|t| t.opens()) {
                offered(ui, tool, false, k.cloud.sites.hours)
            }
        });
        if kalka_here::BROWSER {
            return super::make::row(k, ui);
        }
        ui.row("folder", bx().fill_w().h(52.0).mid().gap(12.0).pad_xy(14.0, 0.0).round(12.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.icon(Icon::Folder, 16.0, INK_LABEL);
            ui.text(t("A folder of this computer"), txt(13.0).medium().fill());
        })
        .tip(t("Made with Astro, React, Vue or Svelte"), "")
        .on_click(on(Msg::Pick(Tool::Folder)));
        super::make::row(k, ui);
    });
    wrong(o, ui)
}
const KNOWN: f32 = 52.0;
pub(super) fn wrong(o: &Open, ui: &mut U) {
    if let Some(p) = &o.problem {
        ui.space(14.0);
        ui.text(p.clone(), txt(13.0).color(DANGER).line(19.0).wrap().fill());
    }
}
/// While the person signs in: they open the page themselves when their browser held it back.
fn signing(k: &Kalka) -> Vec<Press<crate::Msg>> {
    let stop = Press::new(t("Stop"), on(Msg::Stop));
    if tools::held(&k.cloud.sites.stuck).is_some() { vec![stop, Press::new(t("Open the sign-in page"), on(Msg::SignIn)).strong()] } else { vec![stop] }
}
fn address(k: &Kalka, o: &Open, ui: &mut U) {
    let busy = o.busy.is_some();
    head(ui, true, t("The address of your WordPress"), if busy { t("If a page opens in your browser, allow Kalka there.") } else { "" });
    ui.space(18.0);
    ui.row("address", bx().fill_w().h(40.0).mid().pad_xy(14.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.field("f", &o.typed, Field::new(txt(14.0)).hint("example.com").auto().at(bx().fill())).on_text(|s| on(Msg::Address(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Go)).on_key(Key::Esc, Mods::NONE, on(Msg::Back));
    });
    wrong(o, ui);
    ui.space(18.0);
    foot(ui, if busy { signing(k) } else { vec![Press::new(t("Connect"), on(Msg::Go)).strong().off(o.typed.trim().is_empty().then(|| t("Type the address of your site")))] })
}
fn line(ui: &mut U, key: &'static str, held: &str, f: Field, make: fn(String) -> Msg) {
    ui.row(key, bx().fill_w().h(40.0).mid().pad_xy(14.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.field("f", held, f.at(bx().fill())).on_text(move |s| on(make(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Go)).on_key(Key::Esc, Mods::NONE, on(Msg::Back));
    });
}
/// The tools that are opened with one key: where it is made, the address, then the key.
fn keyed(o: &Open, ui: &mut U) {
    let Some(tool) = o.tool else { return };
    let busy = o.busy.is_some();
    let words = match tool {
        Tool::Storyblok | Tool::Contentful => t("Make a personal access token in your account, then copy it here with the address of your space."),
        Tool::Sanity => t("In your project, under API, add a token that may edit. Copy it here with the address of the project."),
        Tool::Wix => t("Make an API key that may manage the data, the blog, the shop and the media of your site. Wix gives other tools the contents, not the look of the pages."),
        Tool::Squarespace => t("In the settings of your site, under Developer Tools, make a key for the products and the inventory. Squarespace gives other tools the products, not the pages."),
        _ if crate::cloud::in_cloud() => t("Make a key at GitHub for this project, with Contents and Pull requests in read and write. Kalka Cloud runs the code of the project on a machine for you alone."),
        _ => t("Make a key at GitHub for this project, with Contents and Pull requests in read and write. Kalka runs the code of the project on this computer."),
    };
    head(ui, true, &if tool == Tool::Github { t("Your project at GitHub").to_string() } else { say("Your site at {0}", &[&tool.name()]) }, words);
    ui.space(12.0);
    ui.row("ways", bx().fill_w(), |ui| icon_word(ui, Icon::External, "Make the key", INK_LABEL, on(Msg::KeysAt)));
    ui.space(12.0);
    let hint = match tool {
        Tool::Storyblok => "app.storyblok.com/#/me/spaces/…",
        Tool::Contentful => "app.contentful.com/spaces/…",
        Tool::Sanity => "sanity.io/manage/project/…",
        Tool::Wix => "manage.wix.com/dashboard/…",
        Tool::Squarespace => "example.squarespace.com",
        _ => "github.com/name/project",
    };
    ui.col("keys", bx().fill_w().gap(8.0), |ui| {
        line(ui, "address", &o.typed, Field::new(txt(14.0)).hint(hint).auto(), Msg::Address);
        if tool == Tool::Sanity {
            line(ui, "part", &o.app.0, Field::new(txt(14.0)).hint(t("Dataset, if it is not production")), Msg::Part);
        }
        let key = if o.lent.is_some() { t("Key, or nothing for the one of your other project") } else { t("Key") };
        line(ui, "secret", &o.app.1.0, Field::new(txt(14.0)).hint(key).secret(), |s| Msg::AppSecret(Hidden(s)));
        if matches!(tool, Tool::Storyblok | Tool::Contentful | Tool::Sanity) {
            line(ui, "shown", &o.shown, Field::new(txt(14.0)).hint(t("Address of your site, to see its pages")), Msg::Shown);
        }
    });
    match &o.problem {
        Some(_) => wrong(o, ui),
        None => {
            ui.space(12.0);
            let words = if busy && tool == Tool::Github { t("Bringing your project here. This can take a minute.").into() } else { say(if crate::cloud::in_cloud() { "Kalka Cloud keeps your key encrypted, for you alone. Only {0} receives it." } else { "Your key stays on this computer, with its passwords. Only {0} receives it." }, &[&tool.name()]) };
            ui.text(words, txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        }
    }
    ui.space(18.0);
    let lacks = if o.typed.trim().is_empty() { Some(t("Type the address of your site")) } else if o.app.1.0.trim().is_empty() && o.lent.is_none() { Some(t("Copy your key here")) } else { None };
    foot(ui, if busy { vec![Press::new(t("Stop"), on(Msg::Stop))] } else { vec![Press::new(t("Connect"), on(Msg::Go)).strong().off(lacks)] })
}
/// A shop is opened with an app of its owner: where to make it, what it may do, then its two keys.
fn shop(o: &Open, ui: &mut U) {
    let busy = o.busy.is_some();
    head(ui, true, t("Your Shopify shop"), t("Make an app at Shopify with these permissions, install it on your shop, then copy its two keys here."));
    ui.space(12.0);
    ui.row("ways", bx().fill_w().gap(18.0), |ui| {
        icon_word(ui, Icon::External, "Open Shopify", INK_LABEL, on(Msg::KeysAt));
        icon_word(ui, if o.copied { Icon::Check } else { Icon::Copy }, if o.copied { "Copied" } else { "Copy the permissions" }, INK_LABEL, on(Msg::Rights));
    });
    ui.space(12.0);
    ui.col("keys", bx().fill_w().gap(8.0), |ui| {
        line(ui, "address", &o.typed, Field::new(txt(14.0)).hint("example.myshopify.com").auto(), Msg::Address);
        line(ui, "id", &o.app.0, Field::new(txt(14.0)).hint(t("Client ID")), Msg::AppId);
        line(ui, "secret", &o.app.1.0, Field::new(txt(14.0)).hint(t("Client secret")).secret(), |s| Msg::AppSecret(Hidden(s)));
    });
    match &o.problem {
        Some(_) => wrong(o, ui),
        None => {
            ui.space(12.0);
            ui.text(t(if crate::cloud::in_cloud() { "Kalka Cloud keeps your keys encrypted, for you alone. Only Shopify receives them." } else { "Your keys stay on this computer, with its passwords. Only Shopify receives them." }), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        }
    }
    ui.space(18.0);
    let lacks = if o.typed.trim().is_empty() { Some(t("Type the address of your shop")) } else if o.app.1.0.trim().is_empty() { Some(t("Copy the two keys of your app here")) } else { None };
    foot(ui, if busy { vec![Press::new(t("Stop"), on(Msg::Stop))] } else { vec![Press::new(t("Connect"), on(Msg::Go)).strong().off(lacks)] })
}
/// The sites behind one sign-in.
fn places(k: &Kalka, o: &Open, ui: &mut U) {
    if o.places.is_empty() {
        head(ui, true, t("Sign in to Webflow"), if o.busy.is_some() { t("A page opens in your browser: choose there the sites Kalka may open.") } else { "" });
        wrong(o, ui);
        ui.space(18.0);
        return foot(ui, if o.busy.is_some() { signing(k) } else { vec![Press::new(t("Try again"), on(Msg::Again)).strong()] });
    }
    head(ui, true, t("Which site?"), "");
    ui.space(14.0);
    ui.col("all", bx().fill_w().h(o.places.len().min(7) as f32 * 40.0).scroll(), |ui| {
        for (i, (id, name)) in o.places.iter().enumerate() {
            ui.row(("place", id), bx().fill_w().h(40.0).mid().gap(12.0).pad_xy(10.0, 0.0).round(8.0).hover(FIELD), |ui| {
                ui.text(&**name, txt(14.0).medium().fill());
                ui.icon(Icon::Chevron, 12.0, INK_FAINT);
            })
            .on_click(on(Msg::Place(i)));
        }
    });
    wrong(o, ui)
}
pub(super) fn foot(ui: &mut U, all: Vec<Press<crate::Msg>>) {
    ui.foot(CARD - 56.0, all)
}
/// Its code runs on this computer: said once, before.
fn trust(o: &Open, ui: &mut U) {
    head(ui, true, &say("Open {0}?", &[&o.name()]), t("Kalka runs the code of this folder to show your site. Only open a folder you trust."));
    ui.space(14.0);
    folder(ui, &o.way.door);
    ui.space(18.0);
    foot(ui, vec![Press::new(t("Open the folder"), on(Msg::Trust)).strong()])
}
/// Where something is on this computer.
pub(super) fn folder(ui: &mut U, at: &str) {
    ui.row("at", bx().fill_w().mid().gap(10.0).pad(12.0).round(10.0).bg(FIELD), |ui| {
        ui.icon(Icon::Folder, 16.0, INK_MUTED);
        ui.text(short(at), txt(13.0).color(INK_LABEL).fill().tail());
    })
    .tip(at, "");
}
/// A folder of the person is told from their own, as they know it.
fn short(at: &str) -> String {
    let home = std::env::home_dir().map(|h| h.to_string_lossy().into_owned()).filter(|h| h.len() > 1);
    match home.and_then(|h| at.strip_prefix(&*h)).filter(|rest| rest.starts_with(['/', '\\'])) {
        Some(rest) => format!("~{rest}"),
        None => at.into(),
    }
}
fn plugin(o: &Open, ui: &mut U) {
    let busy = o.busy.is_some();
    head(ui, true, t("Add Kalka to your WordPress"), t("This site does not have the Kalka plugin yet. Download it, add the file on the plugins page and turn it on, then come back here."));
    wrong(o, ui);
    ui.space(18.0);
    // In the order they are done.
    ui.col("steps", bx().fill_w().gap(8.0), |ui| {
        ui.press_in("download", bx().fill_w(), Press::new(t("Download the plugin"), on(Msg::Download)));
        ui.press_in("page", bx().fill_w(), Press::new(t("Open the plugins page"), on(Msg::Plugin)));
    });
    ui.space(18.0);
    foot(ui, vec![Press::new(t(if busy { "Looking…" } else { "It is done" }), on(Msg::Again)).strong()])
}
fn opening(k: &Kalka, o: &Open, ui: &mut U) {
    let Some(p) = &o.problem else {
        if tools::held(&k.cloud.sites.stuck).is_some() {
            head(ui, true, t("Sign in again"), t("If a page opens in your browser, allow Kalka there."));
            ui.space(18.0);
            foot(ui, signing(k))
        }
        return;
    };
    head(ui, true, &say("{0} did not open", &[&o.name()]), "");
    ui.space(8.0);
    ui.text(p.clone(), txt(13.0).color(INK_MUTED).line(19.0).wrap().fill());
    super::make::place(o, ui);
    ui.space(18.0);
    foot(ui, vec![if o.installs { Press::new(t("Install them"), on(Msg::Install)).strong() } else { Press::new(t("Try again"), on(Msg::Again)).strong() }])
}

// ---- the pages

/// A page one can go to.
pub(super) struct Line<'a> {
    pub item: Option<String>,
    pub name: &'a str,
    pub draft: bool,
}
pub(super) fn lines(o: &Open) -> Vec<Line<'_>> {
    let first = super::first_list(&o.site).unwrap_or_default();
    let home = tools::bare(&o.site.address);
    let mut out: Vec<Line> = o.briefs.iter().map(|b| Line { item: (b.id != "/" && b.address != "/" && (b.address.is_empty() || tools::bare(&b.address) != home)).then(|| b.id.clone()), name: &b.title, draft: b.draft }).collect();
    if o.list == first && o.search.is_empty() {
        match out.iter().position(|l| l.item.is_none()) {
            Some(i) => out[..=i].rotate_right(1),
            None => out.insert(0, Line { item: None, name: t("Home page"), draft: false }),
        }
        // One that was opened from the contents.
        if let Some(i) = o.item.as_ref().filter(|i| !o.briefs.iter().any(|b| b.id == **i)) {
            out.push(Line { item: Some(i.clone()), name: o.titles.get(i).map_or(t("A page"), |n| n), draft: false })
        }
    }
    out
}
/// How many there are, for the room they take.
pub fn rows(o: &Open) -> usize {
    lines(o).len().max(1) + usize::from(searches(o))
}
fn searches(o: &Open) -> bool {
    !o.search.is_empty() || o.site.lists.iter().find(|l| l.id == o.list).is_some_and(|l| l.count > 14)
}
pub fn pages<'a>(k: &'a Kalka, ui: &mut U<'a>, row: f32, page: f32) {
    let Some(o) = k.site() else { return };
    ui.row("head", bx().fill_w().h(row).mid().pads(16.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(t("Pages"), title().fill());
    });
    if searches(o) {
        ui.row("search", bx().fill_w().h(page).mid().pads(12.0, 0.0, 10.0, 0.0), |ui| {
            ui.row("box", bx().fill_w().h(26.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.icon(Icon::Search, 14.0, INK_FAINT);
                ui.field("words", &o.search, Field::new(txt(13.0)).hint(t("Search")).at(bx().fill())).on_text(|s| on(Msg::Search(s))).on_key(Key::Esc, Mods::NONE, on(Msg::Search(String::new())));
            });
        });
    }
    let all = lines(o);
    if all.is_empty() {
        ui.row("none", bx().fill_w().h(page).mid().pad_xy(16.0, 0.0), |ui| {
            ui.text(t(if o.busy.is_some() { "Loading…" } else if o.search.is_empty() { "Nothing here yet" } else { "Nothing has this name" }), txt(13.0).color(INK_FAINT));
        });
        return;
    }
    let time = ui.time() as f32;
    if o.going.is_some() {
        ui.again_in(0.0)
    }
    ui.list("all", bx().fill().pad_xy(8.0, 2.0), all.len(), page, None, |ui, i| {
        let l = &all[i];
        let is = l.item == o.item && !o.contents.on;
        let goes = o.going.as_ref() == Some(&l.item);
        ui.col(("at", &l.item), bx().fill_w().h(page), |ui| {
            ui.row("page", bx().fill_w().h(row).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(if is { PILL } else { Ink::CLEAR }).hover(if is { PILL } else { HOVER }), |ui| {
                let look = txt(13.0).fill();
                let name = if l.name.trim().is_empty() { t("Untitled") } else { l.name };
                ui.text(name, if is { look.medium() } else { look.color(INK_LABEL) });
                if l.draft {
                    ui.text(t("Draft"), txt(12.0).color(INK_FAINT));
                }
                if goes {
                    let lit = 0.35 + 0.65 * (0.5 + 0.5 * (time * 5.0).sin());
                    dot(ui, INK_MUTED.fade(lit))
                } else if o.of(&l.item).is_some_and(|l| !l.made.is_empty()) {
                    dot(ui, ACCENT)
                }
            })
            .on_click(on(Msg::Page(l.item.clone())));
        });
    });
}
pub(super) fn dot(ui: &mut U, ink: Ink) {
    ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(ink));
}

// ---- the right panel

/// What a change is on: the page as the list calls it, or what the site says.
fn page_of<'a>(o: &'a Open, c: &'a kalka_sites::model::Change) -> &'a str {
    o.briefs.iter().chain(&o.contents.rows).find(|b| b.id == c.item).map_or(&c.title, |b| &b.title)
}

/// Over the settings of an element that others look like: this one, or all of them.
pub fn pick_head(k: &Kalka, ui: &mut U) {
    let Some(o) = k.site() else { return };
    if o.size != Size::All && sizes::drawn(&k.now().edit.doc).is_none() {
        let phone = o.size == Size::Phone;
        let e = &k.now().edit;
        ui.row("size", bx().fill_w().h(40.0).mid().gap(8.0).pads(14.0, 0.0, 10.0, 0.0).bg(ACCENT.fade(0.08)), |ui| {
            ui.icon(sizes::screen(o.size).icon(), 14.0, ACCENT);
            ui.text(t(if phone { "This style is for phones only" } else { "This style is for tablets only" }), txt(12.0).medium().fill());
            if e.picked().iter().any(|i| !sizes::own(&e.doc, *i, o.size).is_empty()) {
                ui.small_button("same", Icon::Undo, false, on(Msg::Same)).tip(t("Same as on desktop"), "");
            }
        });
        ui.hline()
    }
    super::data::row(k, o, ui);
    let Some(kin) = o.kin.as_ref().filter(|k| k.all.len() > 1) else { return };
    let all = o.everywhere.contains(&kin.kind);
    let (one, every) = match noun(&k.now().edit.doc, kin.of) {
        Noun::Button => ("This button", "All the buttons"),
        Noun::Title => ("This title", "All the titles"),
        Noun::Text => ("This text", "All the texts"),
        Noun::Image => ("This image", "All the images"),
        Noun::Block => ("This one", "All like it"),
    };
    ui.row("reach", bx().fill_w().h(46.0).mid().pad_xy(14.0, 0.0), |ui| {
        ui.segments("s", |ui| {
            ui.segment("one", t(one), !all, on(Msg::Everywhere(false)));
            ui.segment("all", t(every), all, on(Msg::Everywhere(true))).tip(&say("{0} on this page, and everywhere on the site", &[&kin.all.len()]), "");
        });
    });
    ui.hline()
}
/// The style of the site, or what changed on it. `false` when the panel is that of the selection.
pub fn panel<'a>(k: &'a Kalka, ui: &mut U<'a>) -> bool {
    let Some(o) = k.site() else { return false };
    if let Some(w) = o.wish.as_ref().filter(|w| matches!(w.is, Stand::Asked | Stand::Making)) {
        wish(ui, w)
    }
    if o.review {
        review(o, ui);
        return true;
    }
    if k.sees_contents() && (o.contents.item.is_some() || o.waiting.is_empty() && o.published.is_empty()) {
        super::sheet::view(k, o, ui);
        return true;
    }
    let e = &k.now().edit;
    if !e.picked().is_empty() || e.tool == kalka_edit::Tool::Frame {
        return false;
    }
    ui.col("site", bx().fill().pads(14.0, 4.0, 14.0, 20.0).gap(14.0).scroll(), |ui| {
        if !o.waiting.is_empty() {
            waiting(o, ui)
        } else if !o.published.is_empty() {
            section(ui, t(if !is_folder(o) { "Online" } else if kalka_here::BROWSER { "In the project" } else { "In the folder" }), |ui| {
                ui.text(o.published.iter().map(|c| page_of(o, c)).collect::<Vec<_>>().join(", "), txt(13.0).color(INK_LABEL).line(19.0).wrap().fill());
                icon_word(ui, Icon::Undo, "Go back to what was there", INK, on(Msg::Undo))
            })
        }
        colors(k, o, ui);
        if !o.site.fonts.is_empty() {
            section(ui, t("Fonts of the site"), |ui| {
                for f in &o.site.fonts {
                    ui.row(("font", &f.id), bx().fill_w().h(28.0).mid().gap(8.0), |ui| {
                        ui.text(&*f.name, txt(13.0).fill());
                    })
                    .tip(&f.value, "");
                }
            })
        }
    });
    ui.hline();
    let at = tools::bare(&o.way.address);
    let look = txt(12.0).color(INK_MUTED).fill();
    let (shown, look) = if is_folder(o) && kalka_here::BROWSER { (t("Its code is kept in Kalka Cloud").to_string(), look) } else if is_folder(o) { (short(&o.way.door), look.tail()) } else { (if at.is_empty() { tools::bare(&o.way.door) } else { at }.to_string(), look) };
    ui.row("foot", bx().fill_w().h(56.0).mid().pads(14.0, 0.0, 14.0, 0.0).gap(10.0), |ui| {
        mark(ui, &o.way.tool, 28.0);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(o.name(), txt(13.0).medium().fill());
            ui.text(shown, look);
        });
    });
    true
}
/// An agent asks for a new page: only the person makes one.
fn wish(ui: &mut U, w: &Wish) {
    let makes = w.is == Stand::Making;
    ui.col("wish", bx().fill_w().gap(12.0).pad(14.0).enter(Enter::Rise), |ui| {
        ui.text(say("{0} wants to add the page “{1}” to your site.", &[&w.by, &w.title]), txt(13.0).line(19.0).wrap().fill());
        let wait = makes.then(|| t("Loading…"));
        ui.foot(0.0, vec![Press::new(t("No thanks"), on(Msg::Wish(false))).off(wait), Press::new(t("Create"), on(Msg::Wish(true))).strong().off(wait)])
    });
    ui.hline()
}
fn section<'a>(ui: &mut U<'a>, name: &str, body: impl FnOnce(&mut U<'a>)) {
    ui.col(name, bx().fill_w().gap(6.0).settles(), |ui| {
        ui.row("name", bx().fill_w().h(32.0).mid(), |ui| {
            ui.text(name, title().fill());
        });
        body(ui)
    });
}
fn waiting(o: &Open, ui: &mut U) {
    section(ui, t(if is_folder(o) { "Waiting to be written" } else { "Waiting to go online" }), |ui| {
        for c in &o.waiting {
            ui.row(("one", &c.id), bx().fill_w().h(28.0).mid(), |ui| {
                ui.text(page_of(o, c), txt(13.0).color(INK_LABEL).fill());
            });
        }
        // It is on the site only: thrown away, nothing here has it.
        icon_word(ui, Icon::Trash, "Throw them away", DANGER, on(Msg::Discard))
    })
}
const TILE: f32 = 44.0;
fn colors<'a>(k: &'a Kalka, o: &'a Open, ui: &mut U<'a>) {
    let all = super::palette(o, |i| k.site_color(i));
    if all.is_empty() {
        return;
    }
    // The last place says how many more there are, or takes them back.
    let more = all.len() > super::FIRST;
    let shown = if more && !o.colors { super::FIRST - 1 } else { all.len() };
    section(ui, t("Colors of the site"), |ui| {
        if let Some((i, tint)) = o.color {
            let now = k.site_color(i).unwrap_or(Rgba::BLACK);
            let same = all.iter().find(|g| g.1.contains(&i)).map_or(&[][..], |g| &g.1);
            ui.popover("tint", Float::BesideLeft(18.0), bx().w(242.0).pad(12.0).gap(8.0), on(Msg::Color(None)), |ui| {
                if same.len() > 1 {
                    // One at a time: the others keep the colour.
                    ui.col("same", bx().fill_w().h((same.len() as f32 * 26.0).min(130.0)).scroll(), |ui| {
                        for &n in same {
                            ui.row(("one", n), bx().fill_w().h(26.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(if n == i { FIELD } else { Ink::CLEAR }).hover(FIELD), |ui| {
                                ui.text(&o.site.colors[n].name, txt(13.0).color(if n == i { INK } else { INK_MUTED }).fill());
                            })
                            .on_click(on(Msg::Color(Some(n))));
                        }
                    });
                } else {
                    ui.text(o.site.colors.get(i).map_or("", |c| &c.name), title().fill());
                }
                tint::opaque(ui, tint, now, |what, at, last| on(Msg::Slide(what, at, last)));
                ui.row("hex", bx().fill_w().h(28.0).mid().pad_xy(9.0, 0.0).round(6.0).bg(FIELD), |ui| {
                    ui.field("v", now.css().trim_start_matches('#').to_uppercase().as_str(), Field::new(txt(13.0)).select_all().at(bx().fill())).on_commit(|s| on(Msg::Hex(s)));
                });
            });
        }
        let places = shown + more as usize;
        for r in 0..places.div_ceil(5) {
            ui.row(("row", r), bx().fill_w().gap(6.0), |ui| {
                for n in r * 5..r * 5 + 5 {
                    if n == shown && more {
                        let words = format!("+{}", all.len() - shown);
                        ui.row("more", bx().fill_w().h(TILE).center().round(8.0).bg(FIELD).hover(PILL), |ui| {
                            if o.colors { ui.icon(Icon::ChevronUp, 14.0, INK_MUTED) } else { ui.text(words, txt(13.0).color(INK_MUTED)) };
                        })
                        .on_click(on(Msg::Colors(!o.colors)))
                        .tip(t(if o.colors { "Show less" } else { "Show all" }), "");
                        continue;
                    }
                    let Some((c, same)) = all.get(n).filter(|_| n < shown) else {
                        ui.rect(("no", n), bx().fill_w().h(TILE));
                        continue;
                    };
                    let (c, i) = (*c, same[0]);
                    // One no style of the page names cannot be tried here.
                    let one = same.iter().copied().find(|i| variable(&o.site.colors[*i].used).is_some());
                    let can = one.filter(|_| o.site.may.restyle && board(&k.now().edit.doc).is_some());
                    let held = o.color.is_some_and(|h| same.contains(&h.0));
                    let r = ui.stack(("color", i), bx().fill_w().h(TILE), |ui| {
                        ui.paint("square", bx().fill(), move |p, r| {
                            let edge = EDGE.of(p.light);
                            p.scene.rounded(r, [8.0; 4], swatch::color(c), 1.0, edge)
                        });
                        if held || can.is_some() && ui.hot() {
                            let ink = if held { ACCENT } else { INK_FAINT };
                            ui.paint("ring", bx().fill(), move |p, r| {
                                p.scene.rounded(r, [8.0; 4], Ink::CLEAR.of(p.light), 2.0, ink.of(p.light));
                                p.scene.rounded(r.grown(-2.0), [6.0; 4], Ink::CLEAR.of(p.light), 2.0, PANEL.of(p.light))
                            });
                        }
                    });
                    let name = &o.site.colors[i].name;
                    let r = r.tip(&if same.len() > 1 { format!("{name} +{}", same.len() - 1) } else { name.clone() }, "");
                    if let Some(one) = can {
                        r.on_click(on(if held { Msg::Color(None) } else { Msg::Color(Some(one)) }));
                    }
                }
            });
        }
    })
}

// ---- what changed

#[derive(Clone, Copy)]
pub(super) enum Noun {
    Button,
    Title,
    Text,
    Image,
    Block,
}
/// What a person calls this layer.
pub(super) fn noun(d: &Doc, id: kalka_doc::Id) -> Noun {
    if !d.has(id) {
        return Noun::Block;
    }
    // A piece is often a box around the one thing it is.
    let mut at = id;
    loop {
        let tag = d.node(at).tag();
        match tag {
            "a" | "button" => return Noun::Button,
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => return Noun::Title,
            "img" | "picture" => return Noun::Image,
            _ if d.is_text_layer(at) => return Noun::Text,
            _ => {}
        }
        let mut kids = d.layers(at);
        match (kids.next(), kids.next()) {
            (Some(one), None) => at = one,
            _ => return Noun::Block,
        }
    }
}
fn called(d: &Doc, id: kalka_doc::Id) -> &'static str {
    t(match noun(d, id) {
        Noun::Button => "Button",
        Noun::Title => "Title",
        Noun::Text => "Text",
        Noun::Image => "Image",
        Noun::Block => "Block",
    })
}
/// The change, in a few words.
pub fn title_of(o: &Open, m: &Made) -> String {
    let Some(was) = &o.leaf.was else { return String::new() };
    let id = m.layers.first().copied();
    let name = |d: &Doc| id.map_or("", |i| called(d, i));
    match &m.edit.what {
        What::Color { id, .. } => o.site.colors.iter().find(|c| c.id == *id).map_or_else(|| t("Color").into(), |c| c.name.clone()),
        What::Remove => say("{0}, taken away", &[&name(was)]),
        What::Add { .. } => t("New block").into(),
        What::Copy | What::Another { .. } | What::Place { .. } => t("One more").into(),
        What::Move { .. } => say("{0}, moved", &[&name(was)]),
        _ => name(was).into(),
    }
}
/// The property as the panel calls it.
fn property(css: &str) -> &'static str {
    let is = |s: &str| css.starts_with(s);
    t(match css {
        "color" => "Text color",
        "font-size" => "Font size",
        "font-weight" => "Font weight",
        "font-family" => "Font",
        "line-height" => "Line height",
        "letter-spacing" => "Letter spacing",
        "text-align" => "Alignment",
        "opacity" => "Opacity",
        "box-shadow" => "Shadow",
        "gap" | "row-gap" | "column-gap" => "Gap",
        "width" | "height" | "min-width" | "max-width" | "min-height" | "max-height" | "flex-basis" => "Size",
        _ if is("background") => "Background",
        _ if is("border") && css.ends_with("radius") => "Corners",
        _ if is("border") || is("outline") => "Border",
        _ if is("padding") => "Padding",
        _ if is("margin") => "Margin",
        _ => "Layout",
    })
}
/// Those of these, each once: `Position, Layout`.
pub fn properties(css: &[String]) -> String {
    let mut out: Vec<&str> = vec![];
    for w in css.iter().map(|n| property(n)) {
        if !out.contains(&w) {
            out.push(w)
        }
    }
    out.join(", ").to_lowercase()
}
/// What of the element changed: `Text, Font size, on a phone`.
fn about(m: &Made, p: &Planned) -> String {
    let mut out: Vec<String> = vec![];
    match &m.edit.what {
        What::Words(_) => out.push(t("Text").into()),
        What::Link(_) => out.push(t("Link").into()),
        What::Picture { .. } => out.push(t("Image").into()),
        What::Show(_) => out.push(t("Data").into()),
        What::Color { .. } => out.push(t("On the whole site").into()),
        What::Style { style, size, state, reach } => {
            for (n, _) in style {
                let w = property(n).to_string();
                if !out.contains(&w) {
                    out.push(w)
                }
            }
            match state {
                State::Always => {}
                State::Hover => out.push(t("under the pointer").into()),
                State::Focus => out.push(t("with the keyboard on it").into()),
                State::Pressed => out.push(t("while pressed").into()),
            }
            match size {
                Size::All => {}
                Size::Tablet => out.push(t("on a tablet").into()),
                Size::Phone => out.push(t("on a phone").into()),
            }
            if *reach == Reach::Everywhere {
                out.push(t("on the whole site").into())
            }
        }
        What::Move { side: Side::Before | Side::After, .. } | What::Add { .. } | What::Copy | What::Another { .. } | What::Place { .. } | What::Remove | What::Value(_) | What::Repeat { .. } => {}
    }
    if !matches!(m.edit.what, What::Color { .. } | What::Style { reach: Reach::Everywhere, .. })
        && let Ok(w) = p
    {
        match w.touches {
            Some(n) if n > 1 => out.push(say("on {0} pages", &[&n])),
            None => out.push(t("on every page").into()),
            _ => {}
        }
    }
    out.join(", ")
}
enum Sight {
    Words(String),
    Ink(Rgba),
    Picture,
}
/// Before and after, when they can be shown.
fn sights(o: &Open, m: &Made) -> Option<(Sight, Sight)> {
    let was = o.leaf.was.as_ref()?;
    let id = *m.layers.first()?;
    let words = |s: String| Sight::Words(if s.trim().is_empty() { "–".into() } else { s });
    match &m.edit.what {
        What::Words(new) => Some((words(was.text_of(id)), words(changes::short(new)))),
        What::Show(new) => {
            let field = |f: &str| o.leaf.page.parts.values().flat_map(|p| &p.fields).find(|x| x.id == f).map_or_else(|| f.to_string(), |x| super::contents::told(&x.name).into());
            let old = changes::piece(&o.leaf.page, &m.edit.on).and_then(|p| p.shows.clone());
            let own = || was.text_of(id).trim().to_string();
            Some((words(old.map_or_else(own, |f| field(&f))), words(new.as_deref().map_or_else(own, field))))
        }
        What::Link(new) => Some((words(was.attr(id, kalka_doc::name::HREF).into()), words(new.clone()))),
        What::Picture { picture: Picture::New { .. } | Picture::There(_), .. } => Some((Sight::Picture, Sight::Picture)),
        What::Color { id, value } => {
            let old = o.site.colors.iter().find(|c| c.id == *id)?;
            Some((Sight::Ink(Rgba::parse(&old.value)?), Sight::Ink(Rgba::parse(value)?)))
        }
        What::Style { style, state: State::Always, size: Size::All, .. } => {
            let (n, v) = style.iter().find(|s| Rgba::parse(&s.1).is_some()).or(style.first())?;
            let old = was.look(id, n);
            let show = |v: &str| Rgba::parse(v).map_or_else(|| words(v.into()), Sight::Ink);
            // Without one of its own, the page had it from the site.
            (!old.is_empty()).then(|| (show(&old), show(v)))
        }
        _ => None,
    }
}
/// The changes of one element together, by their places.
fn groups(o: &Open, good: bool) -> Vec<Vec<usize>> {
    let mut out: Vec<Vec<usize>> = vec![];
    let l = &o.leaf;
    for (i, m) in l.made.iter().enumerate().filter(|(i, _)| l.plans.get(*i).is_some_and(|p| p.is_ok()) == good) {
        let whole = matches!(m.edit.what, What::Words(_) | What::Link(_) | What::Style { .. } | What::Picture { .. });
        let same = out.iter_mut().find(|g| {
            let o = &l.made[g[0]];
            whole && matches!(o.edit.what, What::Words(_) | What::Link(_) | What::Style { .. } | What::Picture { .. }) && o.edit.on == m.edit.on && m.edit.on != Origin::Unknown
        });
        match same {
            Some(g) => g.push(i),
            None => out.push(vec![i]),
        }
    }
    out
}

fn review<'a>(o: &'a Open, ui: &mut U<'a>) {
    let (good, bad) = (groups(o, true), groups(o, false));
    let n = o.good().len();
    ui.row("head", bx().fill_w().h(46.0).mid().pads(14.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(tools::changes(o.count()), title().fill());
        ui.small_button("close", Icon::Close, false, on(Msg::Review(false))).tip(t("Keep editing"), "Esc");
    });
    ui.col("all", bx().fill().scroll().pads(14.0, 0.0, 14.0, 20.0), |ui| {
        for (i, g) in good.iter().enumerate() {
            one(o, ui, g, i > 0)
        }
        if !bad.is_empty() {
            ui.col("not", bx().fill_w().gap(4.0).pads(0.0, if good.is_empty() { 0.0 } else { 22.0 }, 0.0, 0.0), |ui| {
                ui.text(t("Your site does not take these"), title().fill().wrap());
            });
            for (i, g) in bad.iter().enumerate() {
                one(o, ui, g, i > 0)
            }
        }
        let others: Vec<(&Option<String>, usize)> = o.stash.iter().map(|(i, s)| (i, s.of.made.len())).filter(|x| x.1 > 0).collect();
        if !others.is_empty() {
            let all = lines(o);
            ui.col("others", bx().fill_w().gap(2.0).pads(0.0, 22.0, 0.0, 0.0), |ui| {
                ui.text(t("On other pages"), title().fill());
                ui.space(4.0);
                for (item, n) in others {
                    let name = all.iter().find(|l| l.item == *item).map_or(t("A page"), |l| l.name);
                    ui.row(("page", item), bx().fill_w().h(28.0).mid().round(6.0).hover(HOVER), |ui| {
                        ui.text(name, txt(13.0).color(INK_LABEL).fill());
                        ui.text(tools::changes(n), txt(12.0).color(INK_FAINT));
                    })
                    .on_click(on(Msg::Page(item.clone())));
                }
            });
        }
        if o.count() == 0 {
            ui.text(t("Nothing is different from your site."), txt(13.0).color(INK_MUTED).line(19.0).wrap().fill());
        }
    });
    ui.hline();
    ui.col("foot", bx().fill_w().gap(10.0).pad(14.0), |ui| {
        if let Some(p) = &o.problem {
            ui.text(p.clone(), txt(13.0).color(DANGER).line(18.0).wrap().fill());
        }
        if o.site.may.publish && !is_folder(o) {
            ui.segments("where", |ui| {
                ui.segment("copy", t(if o.waits_here() { "Not yet online" } else { "On a copy" }), !o.live, on(Msg::Live(false))).tip(t("Visitors do not see it until you put it online"), "");
                ui.segment("live", t("Online"), o.live, on(Msg::Live(true))).tip(t("Your visitors see it at once"), "");
            });
        }
        if o.live && o.site.tool == "webflow" {
            ui.text(t("Webflow puts the whole site online at once."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        }
        let busy = o.busy.is_some();
        let why = if n == 0 { Some(t("There is nothing your site takes")) } else if busy { Some(t("Sending…")) } else { None };
        let words = if o.is_sending() { t("Sending…") } else if o.live { online(o) } else { t("Send") };
        ui.foot(0.0, vec![Press::new(words, on(Msg::Send)).strong().off(why)])
    });
}
fn one<'a>(o: &'a Open, ui: &mut U<'a>, g: &[usize], line: bool) {
    let l = &o.leaf;
    let (first, plan) = (&l.made[g[0]], &l.plans[g[0]]);
    let all = g.to_vec();
    if line {
        ui.hline()
    }
    ui.col(("change", g[0], first.layers.first()), bx().fill_w().gap(8.0).pads(0.0, 12.0, 0.0, 12.0).settles(), |ui| {
        if plan.is_ok()
            && let Some((a, b)) = sights(o, first)
        {
            ui.row("sights", bx().fill_w().mid().gap(6.0), |ui| {
                sight(ui, "was", a, false);
                ui.icon(Icon::Chevron, 12.0, INK_FAINT);
                sight(ui, "is", b, true)
            });
        }
        ui.row("said", bx().fill_w().gap(8.0), |ui| {
            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                ui.text(title_of(o, first), title().line(19.0).fill().wrap());
                let mut parts: Vec<String> = g.iter().map(|i| about(&l.made[*i], &l.plans[*i])).filter(|a| !a.is_empty()).collect();
                parts.dedup();
                if let Err(why) = plan {
                    parts = vec![cannot(*why).into()]
                }
                // Their picture says that much.
                if !parts.is_empty() && (parts.len() > 1 || plan.is_err() || !matches!(first.edit.what, What::Words(_)) || parts[0] != t("Text")) {
                    ui.text(upper(&parts.join(", ")), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
                }
                let lost = lost_fields(o, first);
                if !lost.is_empty() {
                    ui.text(say("The form loses: {0}. What receives it will no longer get it.", &[&lost.join(", ")]), txt(13.0).color(WARN).line(18.0).wrap().fill());
                }
            })
            .on_click(on(Msg::See(g[0])));
            ui.small_button("undo", Icon::Undo, false, on(Msg::TakeBack(all))).tip(t("Undo this change"), "");
        });
    });
}
fn upper(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or(String::new(), |f| f.to_uppercase().chain(c).collect())
}
fn sight(ui: &mut U, key: &str, s: Sight, new: bool) {
    let b = bx().fill_w().h(52.0).center().pad_xy(10.0, 0.0).round(8.0).clip();
    match s {
        Sight::Ink(c) => {
            ui.paint(key, b, move |p, r| {
                let edge = EDGE.of(p.light);
                p.scene.rounded(r, [8.0; 4], swatch::color(c), 1.0, edge)
            });
        }
        Sight::Words(w) => {
            let short: String = w.chars().take(60).collect();
            ui.row(key, b.bg(FIELD), |ui| {
                ui.text(short, txt(12.0).line(17.0).color(if new { INK } else { INK_MUTED }).wrap().center().fill());
            });
        }
        Sight::Picture => {
            ui.row(key, b.bg(FIELD), |ui| {
                ui.icon(Icon::Image, 18.0, if new { INK } else { INK_FAINT });
            });
        }
    }
}

// ---- before and after, on the page

/// The page as it was, over the left of the page as it is.
pub fn paint_was(k: &Kalka, p: &mut Painter, r: Rect, paper: kalka_gfx::Color) {
    let Some(o) = k.site().filter(|o| o.review) else { return };
    let Some(c) = &o.old else { return };
    let part = Rect::new(r.x, r.y, (r.w * o.split).round(), r.h);
    p.scene.push_clip(part);
    p.scene.fill(part, ground(k).of(p.light));
    c.draw(p.scene, r.x, r.y, paper);
    p.scene.pop_clip()
}
pub fn versus(k: &Kalka, ui: &mut U, spot: Rect) {
    let Some(o) = k.site().filter(|o| o.review && o.old.is_some()) else { return };
    const KNOB: f32 = 36.0;
    let x = (spot.w * o.split).round();
    let (split, wide) = (o.split, spot.w.max(1.0));
    for (key, words, at, shows) in [("was", t("Before"), 14.0, x > 100.0), ("is", t("After"), spot.w - 14.0, spot.w - x > 100.0)] {
        if !shows {
            continue;
        }
        let w = ui.width(words, txt(12.0).medium()).ceil() + 20.0;
        let at = if key == "is" { at - w } else { at };
        ui.row(key, isle(BAR).size(w, 26.0).center().float(Float::At(at, 34.0)), |ui| {
            ui.text(words, txt(12.0).medium());
        });
    }
    ui.stack("split", bx().size(KNOB, spot.h).float(Float::At(x - KNOB / 2.0, 0.0)), |ui| {
        ui.paint("line", bx().fill(), move |p, r| {
            let m = (r.x + r.w / 2.0).round();
            p.fill(Rect::new(m - 1.0, r.y, 2.0, r.h), ACCENT);
            let at = Rect::new(m - KNOB / 2.0, r.y + r.h / 2.0 - KNOB / 2.0, KNOB, KNOB);
            p.round(at, KNOB / 2.0, ACCENT);
        });
        ui.row("way", bx().fill().center().gap(0.0), |ui| {
            ui.icon(Icon::ChevronLeft, 13.0, Ink::WHITE);
            ui.icon(Icon::Chevron, 13.0, Ink::WHITE);
        });
    })
    .cursor(Cursor::SizeX)
    .on_drag(move |p| matches!(p.act, Act::Drag | Act::Up).then(|| on(Msg::Split(split + (p.x - KNOB / 2.0) / wide))));
}
