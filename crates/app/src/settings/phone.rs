// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The person's phones, on the page of the account: the switch, the square a phone's camera reads, and those that
//! were let in.
use super::bricks::{HANGS, line_button, part, row_of, switch_of};
use super::msg;
use crate::agent::phone::Msg;
use crate::agent::remote::page;
use crate::when::ago;
use crate::words::say;
use crate::{Kalka, t};
use kalka_net::Stand;
use kalka_ui::theme::*;
use kalka_ui::{Ink, Rect, Ui, bx, txt};
use qrcodegen::{QrCode, QrCodeEcc};

const SIDE: f32 = 132.0;

fn on(m: Msg) -> super::Msg {
    super::Msg::Phone(m)
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let p = &k.own.prefs;
    // It is for the agents.
    if !k.has_ai() {
        return;
    }
    part(ui, "Your phone", "Follow your agents and write to them from your phone, while Kalka is open on this computer.", |ui| {
        if k.server().is_none() {
            return row_of(ui, t("Let my phone in"), t("Your phone reaches this computer through a Kalka server. Sign in to yours first."), |ui| {
                ui.text_button("go", t("Sign in"), false, crate::Msg::SignedIn(Box::new(msg(on(Msg::Turn(true))))));
            });
        }
        let host = p.account.url.split_once("://").map_or(p.account.url.as_str(), |u| u.1);
        switch_of(ui, t("Let my phone in"), &say("Through {0}", &[&host]), p.remote_phone, on(Msg::Turn(!p.remote_phone)));
        if !p.remote_phone {
            return;
        }
        let trouble = match k.agents.remote.stand() {
            Some(Stand::Again) => Some("The connection was cut. Kalka tries again."),
            Some(Stand::Missing) => Some("This server does not offer this"),
            Some(Stand::Elsewhere) => Some("Another Kalka of yours answers them"),
            Some(Stand::Locked | Stand::Ended) => Some("Kalka could not read the key of your session"),
            _ if k.agents.remote.no_page => Some("This server has no page for phones yet"),
            _ => None,
        };
        if let Some(w) = trouble {
            ui.row("trouble", bx().fill_w().pad_xy(HANGS, 4.0), |ui| {
                ui.text(t(w), txt(13.0).color(DANGER).line(18.0).wrap().fill());
            });
        }
        if let Some(at) = page(&p.account.url).filter(|_| !k.agents.remote.no_page) {
            ui.row("way", bx().fill_w().mid().gap(20.0).pad_xy(HANGS, 8.0), |ui| {
                square(ui, &at);
                ui.col("words", bx().fill_w().gap(6.0), |ui| {
                    ui.text(t("Point your phone’s camera at this square, then sign in as you did here."), txt(14.0).line(20.0).wrap().fill());
                    ui.text(at, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
                    ui.text(t("The first time, Kalka asks you here whether to let it in."), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
                });
            });
        }
        for x in &p.phones {
            row_of(ui, &x.name, &ago(x.at), |ui| _ = line_button(ui, &x.id, "Remove", on(Msg::Forget(x.id.clone()))))
        }
    })
}
/// An address a camera reads. Dark on white in both themes: some phones read nothing else.
fn square(ui: &mut Ui<'_, crate::Msg>, address: &str) {
    let Ok(q) = QrCode::encode_text(address, QrCodeEcc::Medium) else { return };
    ui.paint("square", bx().size(SIDE, SIDE), move |p, r| {
        p.round(r, 10.0, Ink::WHITE);
        // Whole pixels of the screen, or thin lines show between the squares.
        let one = ((r.w - 20.0) / q.size() as f32 * 2.0).floor() / 2.0;
        let (x, y) = ((r.x + (r.w - one * q.size() as f32) / 2.0).round(), (r.y + (r.h - one * q.size() as f32) / 2.0).round());
        for j in 0..q.size() {
            // Those side by side are drawn as one.
            let mut i = 0;
            while i < q.size() {
                let from = i;
                while i < q.size() && q.get_module(i, j) {
                    i += 1
                }
                if i > from {
                    p.fill(Rect::new(x + from as f32 * one, y + j as f32 * one, (i - from) as f32 * one, one), Ink::BLACK)
                }
                i += 1
            }
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_page_of_the_phone_is_at_the_root_of_the_server() {
        let of = |u| super::page(u);
        assert_eq!(of("https://cloud.example/w/abcdefgh01234567").as_deref(), Some("https://cloud.example/phone"));
        assert_eq!(of("http://127.0.0.1:8787").as_deref(), Some("http://127.0.0.1:8787/phone"));
        assert_eq!((of(""), of("https:///w")), (None, None))
    }
}
