// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Mac's own dictation, for who has neither a key nor a model fetched, or wants that one.
use super::ears::Said;
use super::local::{self, News};
use crate::{Kalka, t};
use kalka_net::Net;
use kalka_sys::speech::{self, Sound, Why};
use std::sync::mpsc::{Receiver, Sender, channel};

#[derive(Default)]
pub(super) struct State {
    /// Whether it hears this language, once that is known.
    knows: Option<(&'static str, bool)>,
    asked: Option<(&'static str, Receiver<bool>)>,
    /// The words of a test, one after the other.
    stand_in: Option<&'static str>,
}
/// It writes down what is said in the language of the person.
pub fn is_there(k: &Kalka) -> bool {
    let s = &k.voice.system;
    s.stand_in.is_some() || s.knows == Some((local::language(k).code, true))
}
/// Before a frame: another language is asked about aside.
pub(super) fn follow(k: &mut Kalka) {
    if !cfg!(target_os = "macos") {
        return;
    }
    let code = local::language(k).code;
    let s = &mut k.voice.system;
    if let Some((of, r)) = &s.asked
        && let Ok(is) = r.try_recv()
    {
        s.knows = Some((of, is));
        s.asked = None
    }
    if s.asked.is_none() && s.knows.is_none_or(|w| w.0 != code) {
        let got = k.apart(move || speech::offers(code));
        k.voice.system.asked = Some((code, got))
    }
}
/// It may have been refused since.
pub(super) fn look_again(k: &mut Kalka) {
    k.voice.system.knows = None
}
fn told(e: Why) -> String {
    match e {
        Why::Refused => t("Your Mac does not let Kalka write down what you say. Allow it in System Settings, Privacy & Security, Speech Recognition.").into(),
        Why::Missing => t("Your Mac does not write down this language by itself.").into(),
        Why::Broken(e) => e,
    }
}
/// What it is asked by a thread.
#[derive(Clone, Copy)]
pub(super) struct Mac {
    language: &'static str,
    stand_in: Option<&'static str>,
}
pub(super) fn mac(k: &Kalka) -> Mac {
    Mac { language: local::language(k).code, stand_in: k.voice.system.stand_in }
}
impl Mac {
    fn hear(self, sounds: &Receiver<Sound>, on: &mut dyn FnMut(&str) -> bool) -> Result<(), String> {
        let Some(words) = self.stand_in else { return speech::hear(self.language, sounds, on).map_err(told) };
        let mut ends = words.char_indices().filter(|c| c.1 == ' ').map(|c| c.0);
        while sounds.recv().is_ok() {
            if let Some(i) = ends.next() {
                on(&words[..i]);
            }
        }
        on(words);
        Ok(())
    }
    /// The words of each sound, as WAV files.
    pub fn write(self, net: &Net, sounds: &[&[u8]]) -> Result<Vec<Result<String, String>>, String> {
        let one = |s: &&[u8]| {
            let ((to, from), mut words) = (channel(), String::new());
            let _ = to.send((local::samples(s), super::ears::RATE));
            drop(to);
            self.hear(&from, &mut |w| {
                words = w.into();
                !net.is_stopped()
            })?;
            Ok(words)
        };
        Ok(sounds.iter().map(one).collect())
    }
}
/// Writes down what it is given as it comes.
pub(super) fn write_live(k: &Kalka) -> (Sender<Sound>, Receiver<News>) {
    let (mac, wake, (to, sounds), (tell, news)) = (mac(k), k.waker(), channel(), channel());
    kalka_here::thread::spawn(move || {
        let r = mac.hear(&sounds, &mut |w| {
            let wanted = tell.send(News::Said(Said::Words(w.into(), String::new()))).is_ok();
            wake();
            wanted
        });
        let _ = tell.send(News::End(r.err()));
        wake()
    });
    (to, news)
}
impl Kalka {
    /// The Mac is said to hear these words, for tests.
    pub fn mac_hears(&mut self, words: &'static str) {
        self.voice.system.stand_in = Some(words)
    }
}
