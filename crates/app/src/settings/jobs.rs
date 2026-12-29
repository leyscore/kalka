// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The jobs that are not the agent's: pictures, SVG, shapes, the voice. Who does each, and the services that
//! take a key for it.
use super::brains::{doer, logo};
use super::bricks::{drop, line_button, line_button_of};
use super::key_window::{self, Service};
use super::{Msg, Pick, msg};
use crate::draw::service::{self as drawers, Kind};
use crate::voice::{self, local::{self, Local}};
use crate::words::say;
use crate::{Kalka, t};
use kalka_ui::{Float, Icon, Item, Ui};

/// A service with a key: its logo, and what it is for.
pub struct Known {
    pub mark: &'static str,
    pub service: Service,
    pub does: &'static str,
}
const fn known(mark: &'static str, id: &'static str, name: &'static str, page: &'static str, does: &'static str) -> Known {
    Known { mark, service: Service { id, name, page }, does }
}
pub static SERVICES: [Known; 9] = [
    known("openrouter", "openrouter", "OpenRouter", "https://openrouter.ai/settings/keys", "Images and SVG"),
    known("fal", "fal", "fal.ai", "https://fal.ai/dashboard/keys", "Images and SVG"),
    known("recraft", "recraft", "Recraft", "https://www.recraft.ai/profile/api", "Images and SVG"),
    known("quiver", "quiver", "Quiver", "https://platform.quiver.ai/api-keys", "SVG only"),
    // The key of its models is the same.
    known("openai", "model-openai", "OpenAI", "https://platform.openai.com/api-keys", "Dictation"),
    known("elevenlabs", "elevenlabs", "ElevenLabs", "https://elevenlabs.io/app/settings/api-keys", "Dictation"),
    known("groq", "groq", "Groq", "https://console.groq.com/keys", "Dictation"),
    known("pexels", "pexels", "Pexels", "https://www.pexels.com/api/", "Photos"),
    known("unsplash", "unsplash", "Unsplash", "https://unsplash.com/oauth/applications", "Photos"),
];
pub fn of(id: &str) -> Option<&'static Known> {
    SERVICES.iter().find(|s| s.service.id == id)
}
/// Asks for a key, against the line or the tile that is named.
pub fn key_of(s: &'static Known, at: &'static str) -> Msg {
    Msg::Key(key_window::Msg::Open(&s.service, at))
}
/// Those to show among the services: OpenAI is there as a maker of models already.
pub fn others(k: &Kalka, there: bool) -> impl Iterator<Item = &'static Known> {
    let models = move |s: &Known| s.service.id == "model-openai" && (!there || k.own.prefs.served.iter().any(|m| m.key_name() == s.service.id));
    SERVICES.iter().filter(move |s| !models(s) && k.has_key(s.service.id) == there)
}

/// What can draw for a job, by the name it is kept under: its name, and the mark of the company that makes
/// it, whichever service it is asked through. The first is the usual one.
type Models = &'static [(&'static str, &'static str, &'static str)];
const IMAGE: Models = &[
    ("nano-banana-3", "Nano Banana 3", "google"),
    ("gpt-image-2.6-sunburst", "GPT Image 2.6 Sunburst", "openai"),
    ("seedream-5.5", "Seedream 5.5", "bytedance"),
    ("flux-3-klein", "FLUX.3 Klein", "bfl"),
    ("recraft-v4.1", "Recraft V4.1", "recraft"),
    ("recraft-v4.1-flash-v2", "Recraft V4.1 Flash V2", "recraft"),
    (drawers::CHATGPT, "ChatGPT", "openai"),
];
const SVG: Models = &[
    ("arrow-2.5", "Arrow 2.5", "quiver"),
    ("arrow-2.5-telos", "Arrow 2.5 Telos", "quiver"),
    ("recraft-v4.1-vector", "Recraft V4.1 Vector", "recraft"),
    ("recraft-v4.1-pro-vector", "Recraft V4.1 Pro Vector", "recraft"),
    ("ideogram-vector", "Ideogram Vector", "ideogram"),
];
const VECTOR: Models = &[("recraft", "Recraft", "recraft"), ("fal", "fal.ai", "fal"), ("quiver", "Quiver", "quiver")];

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let p = &k.own.prefs;
    let has = |s: &str| k.has_drawer(s);
    let by = |kind, now: &str| drawers::who(kind, now, has).map(|o| (o.by, o.name));
    let at = |kind| move |id: &str| drawers::services_of(kind, id).collect::<Vec<_>>();
    // The subscription is enough: no key is asked for in place of what works.
    let draws = by(Kind::Image, &p.draw_image);
    let now = if draws.is_some_and(|d| d.0 == drawers::CODEX) { drawers::CHATGPT } else { &p.draw_image };
    job(k, ui, "Image generation", "You describe a picture, it is made.", IMAGE, now, |p| &mut p.draw_image, draws, at(Kind::Image));
    job(k, ui, "SVG generation", "You describe an icon or a drawing, and it arrives as shapes.", SVG, &p.draw_svg, |p| &mut p.draw_svg, by(Kind::Svg, &p.draw_svg), at(Kind::Svg));
    let traces = drawers::who_traces(&p.draw_vector, has).map(|s| (s, drawers::service_name(s)));
    let alone = |id: &str| VECTOR.iter().filter(|m| m.0 == id).map(|m| m.0).collect();
    job(k, ui, "Image vectorization", "A picture becomes shapes. Some services charge for this.", VECTOR, &p.draw_vector, |p| &mut p.draw_vector, traces, alone);
    dictation(k, ui)
}

/// A job and who does it. `does`: the service that would be asked now, and the name of what draws there.
/// `at`: the services that have a model.
#[allow(clippy::too_many_arguments)]
fn job<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, title: &'static str, about: &'static str, models: Models, now: &str, pick: Pick, does: Option<(&'static str, &'static str)>, at: impl Fn(&str) -> Vec<&'static str>) {
    // One that no longer exists gives its place to the usual one.
    let now = models.iter().find(|m| m.0 == now).unwrap_or(&models[0]);
    let needs = |id: &str| at(id).into_iter().filter_map(of).collect::<Vec<_>>();
    let names = needs(now.0).iter().map(|s| s.service.name).collect::<Vec<_>>().join(&format!(" {} ", t("or")));
    let ready = at(now.0).iter().any(|s| k.has_drawer(s));
    let free = |id: &str| id == drawers::CHATGPT;
    let about = match does {
        _ if ready && free(now.0) => t("Codex makes it, with your ChatGPT subscription.").into(),
        _ if ready => t(about).to_string(),
        _ if free(now.0) => t("Install Codex and open it once to sign in.").into(),
        // Another does it meanwhile: the person must know which.
        Some((_, other)) => say("{0} needs a key from {1}. Until then, {2} does it.", &[&now.1, &names, &other]),
        None => say("Needs a key from {0}.", &[&names]),
    };
    let first = needs(now.0).first().copied();
    doer(ui, title, Some(now.2), Icon::Image, &about, |ui| {
        if let Some(s) = first.filter(|_| !ready) {
            line_button(ui, "connect", "Connect", key_of(s, title));
        }
        key_window::under(k, ui, title, Float::UnderRight(6.0));
        drop(ui, k, title, now.1, 0.0, || {
            let item = |m: &(&'static str, &'static str, &'static str)| {
                let there = at(m.0).iter().any(|s| k.has_drawer(s));
                let set = match needs(m.0).first() {
                    Some(s) if !there => Msg::Need(pick, m.0.into(), &s.service, title),
                    _ => Msg::Pick(pick, m.0.into()),
                };
                Item::new(m.1, msg(set)).on(m.0 == now.0).keys(match there {
                    _ if free(m.0) => t("Your subscription"),
                    true => "",
                    false => t("Key needed"),
                })
            };
            // Without Codex, there is nothing to do here for it to draw.
            models.iter().filter(|m| !free(m.0) || k.has_drawer(drawers::CODEX) || m.0 == now.0).map(item).collect()
        })
    })
}

pub fn ears() -> impl Iterator<Item = &'static Known> {
    SERVICES.iter().filter(|s| matches!(s.mark, "openai" | "elevenlabs" | "groq"))
}
/// Who makes a model that hears on this computer.
fn maker(model: &str) -> &'static str {
    match model.split(' ').next() {
        Some("Parakeet" | "Canary") => "nvidia",
        Some("Whisper") => "openai",
        Some("Cohere") => "cohere",
        _ => "telegram",
    }
}
/// The model that hears where no other was chosen.
const LIGHT: &str = "TinyASR";
fn dictation<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let (want, here) = (k.own.prefs.dictation.as_str(), local::state(k));
    let chosen = ears().find(|s| s.mark == want && k.has_key(s.service.id));
    let by_mac = want == voice::SYSTEM.0 && voice::system::is_there(k);
    let (shown, about) = match chosen {
        Some(s) => (s.service.name, "Your voice is sent to this service, with your key."),
        None if by_mac => (t("Your Mac"), "Your Mac’s own dictation. No sound goes out."),
        None if want == "computer" => (t("This computer only"), "No sound goes out."),
        None => (t("Automatic"), "This computer if it can, a service otherwise."),
    };
    let does = chosen.or(ears().find(|s| want != "computer" && here != Local::Ready && k.has_key(s.service.id)));
    let heard = local::model(k).filter(|m| m.has(local::language(k)));
    let mine = (here != Local::Never && !by_mac).then(|| maker(heard.map_or(LIGHT, |m| m.name)));
    let voice = |m| Msg::Voice(m);
    doer(ui, "Dictation", does.map(|s| s.mark).or(mine), Icon::Mic, t(about), |ui| {
        key_window::under(k, ui, "Dictation", Float::UnderRight(6.0));
        match (&here, local::part(k)) {
            (Local::Never, _) => {}
            _ if chosen.is_some() || by_mac => {}
            (_, Some(part)) => _ = line_button_of(ui, "stop", &format!("{} %", (part * 100.0) as u32), voice(voice::Msg::Stop)).tip(t("Stop the download"), ""),
            (Local::Ready | Local::Coming(_), None) => {}
            (Local::Absent | Local::Failed(_), None) => _ = line_button_of(ui, "fetch", &voice::weight(k, local::language(k)), voice(voice::Msg::Fetch)).tip(t("Once, to dictate without a key or a connection"), ""),
        }
        if chosen.is_none() && (by_mac || here != Local::Never) {
            // First theirs: the one they speak, that of the app, those that are there. A line, then the others.
            drop(ui, k, "spoken", &local::language(k).title(), 0.0, || {
                let mut all: Vec<_> = voice::spoken::all().iter().collect();
                all.sort_by_key(|l| l.title().replace('é', "e"));
                let (now, app) = (local::language(k).code, crate::words::LANGUAGES[crate::words::now()].0);
                let (mut theirs, others): (Vec<_>, Vec<_>) = all.into_iter().partition(|l| l.code == now || l.code == app || local::knows(k, l));
                theirs.sort_by_key(|l| (l.code != now, l.code != app));
                let item = |l: &'static voice::spoken::Language| Item::new(l.title(), msg(voice(voice::Msg::Speak(l)))).on(l.code == now);
                theirs.into_iter().map(item).chain([Item::LINE]).chain(others.into_iter().map(item)).collect()
            });
        }
        if chosen.is_none() && !by_mac && here != Local::Never {
            // Those that have their language, the light ones first. One that is not there says what it weighs.
            let (l, now) = (local::language(k), heard);
            drop(ui, k, "model", now.map_or(LIGHT, |m| m.name), 0.0, || {
                let light = Item::new(LIGHT, msg(voice(voice::Msg::Hear(None)))).on(now.is_none());
                let item = |m: &'static local::Model| {
                    let weight = match local::model_weighs(k, m) {
                        0 => String::new(),
                        n => say("{0} MB", &[&n]),
                    };
                    Item::new(m.name, msg(voice(voice::Msg::Hear(Some(m))))).on(now == Some(m)).keys(weight)
                };
                [light, Item::LINE].into_iter().chain(local::models().iter().filter(|m| m.has(l)).map(item)).collect()
            });
        }
        drop(ui, k, "voice", shown, 0.0, || {
            let pick: Pick = |p| &mut p.dictation;
            let free = chosen.is_none();
            let mut all = vec![
                Item::new(t("Automatic"), msg(Msg::Pick(pick, String::new()))).on(free && !by_mac && want != "computer"),
                Item::new(t("This computer only"), msg(Msg::Pick(pick, "computer".into()))).on(free && want == "computer"),
            ];
            if voice::system::is_there(k) {
                all.push(Item::new(t("Your Mac"), msg(Msg::Pick(pick, voice::SYSTEM.0.into()))).on(by_mac))
            }
            all.push(Item::LINE);
            all.extend(ears().map(|s| {
                let there = k.has_key(s.service.id);
                let set = if there { Msg::Pick(pick, s.mark.into()) } else { Msg::Need(pick, s.mark.into(), &s.service, "Dictation") };
                Item::new(s.service.name, msg(set)).on(chosen.is_some_and(|c| c.mark == s.mark)).keys(if there { "" } else { t("Key needed") })
            }));
            if here == Local::Ready {
                all.extend([Item::LINE, Item::new(t("Remove from this computer"), msg(voice(voice::Msg::Remove)))])
            }
            all
        })
    })
}

/// The logo of a service that has a key.
pub fn face(ui: &mut Ui<'_, crate::Msg>, s: &Known, side: f32) {
    logo(ui, s.mark, s.service.name, side)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::brain_marks::has_mark;

    #[test]
    fn whoever_makes_a_model_has_its_mark_here() {
        let drawn = IMAGE.iter().chain(SVG).chain(VECTOR).map(|m| (m.1, m.2));
        let heard = local::models().iter().map(|m| (m.name, maker(m.name))).chain([(LIGHT, maker(LIGHT))]);
        for (model, mark) in drawn.chain(heard).chain(SERVICES.iter().map(|s| (s.service.name, s.mark))) {
            assert!(has_mark(mark), "{model}: {mark}")
        }
        assert_eq!((maker("Parakeet v3"), maker("Whisper base"), maker("TinyASR")), ("nvidia", "openai", "telegram"))
    }
}
