// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Dictation: the person speaks, and the words come in the field they were about to write in: as they are said
//! when this computer writes them, once they are done when a service does, which then needs their key and is the
//! only one that gets the sound. It is never written on
//! the disk.
use crate::bell::Tone;
use crate::form::form;
use crate::secrets::Secrets;
use crate::words::{say, told};
use crate::{Kalka, settings, t};
use kalka_net::{Ask, Net};
use kalka_sys::mic::{Mic, Trouble};
use kalka_ui::theme::*;
use kalka_gfx::Rect;
use kalka_ui::{Enter, Float, Icon, Ui, bx, txt};
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::mpsc::{Receiver, Sender, TryRecvError};
use std::time::Duration;

mod ears;
pub mod local;
pub mod spoken;
pub mod system;
use ears::Said;
use local::{Loan, Local, News};
use spoken::Language;

/// Where the words go.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum To {
    /// The field of this conversation, 0 for the one on screen when none has begun.
    Chat(u64),
    /// The one of Home.
    Home,
    /// The one under what is selected on the canvas.
    Here,
    /// No field: they are done on the canvas while they are said.
    Live,
}
#[derive(Clone, Debug)]
pub enum Msg {
    Listen(To),
    /// The person is done speaking.
    Done,
    /// Nothing is written.
    Drop,
    /// What this computer needs for the language of the person: brings it, stops bringing it, takes it all away.
    Fetch,
    Stop,
    Remove,
    /// They speak this language from now on: what it needs is brought first.
    Speak(&'static Language),
    /// A larger model writes what they say from now on, or the light ones: what it needs is brought first.
    Hear(Option<&'static local::Model>),
    /// The language that was heard: they do not want it.
    NotThis,
}

#[derive(Default)]
pub struct State {
    now: Option<Now>,
    /// Where and when words last came.
    came: Option<(To, f64)>,
    /// How many times words came in the field of Home.
    pub wrote: u32,
    /// A test's own voice and service.
    stand_in: Option<(Vec<f32>, String)>,
    local: local::State,
    system: system::State,
    other: Option<Other>,
}
/// A language that was heard and that this computer does not know yet.
struct Other {
    to: To,
    language: &'static Language,
    /// What was written of it, and its sound, once the voice is over: to write it again.
    over: Option<(String, Sound)>,
}
/// What the microphone heard, and how many samples it has in a second.
type Sound = (Vec<i16>, u32);
struct Now {
    to: To,
    /// When it began, in the app's time; 0 until the next frame.
    since: f64,
    does: Does,
    live: Option<Live>,
    /// How loud it was, the last at the end.
    loud: VecDeque<f32>,
    /// When the last one was heard, in the app's time.
    beat: f64,
}
enum Does {
    Listens(Mic),
    Writes(Net, Receiver<Result<String, String>>),
    /// The voice is over since then; its last words come.
    Ends(f64),
}
/// Words written while they are said.
struct Live {
    /// Gone once the voice is over.
    to: Option<Sender<(Vec<i16>, u32)>>,
    from: Receiver<News>,
    /// What was given.
    sound: Sound,
    /// All the words by now. They come by threes and fours: each letter is let in one after the other, until this
    /// time.
    goal: String,
    until: f64,
    last: f64,
    /// What is in the field: how the goal begins, until a word changes.
    said: String,
    /// The language that is spoken, when that was just told.
    language: Option<String>,
    /// Nothing more comes, and what went wrong if it did.
    over: Option<Option<String>>,
}
/// How long the letters that came together take to be all there: until the next ones come.
const FLOWS: f64 = 0.32;
/// How many of the last letters are still pale.
const PALE: f32 = 9.0;

/// How many bars show the voice, the last at the right, and how long each one is.
const BARS: usize = 72;
const BEAT: f64 = 0.07;

/// Those that listen: how the settings call each, and the name of its key.
const HERE: (&str, &str) = ("computer", "");
pub const SYSTEM: (&str, &str) = ("system", "");
const EARS: [(&str, &str); 3] = [("openai", "model-openai"), ("groq", "groq"), ("elevenlabs", "elevenlabs")];

impl Kalka {
    /// Has this heard instead of the microphone, and written by a service at this address: for tests.
    pub fn speak_with(&mut self, sound: Vec<f32>, address: String) {
        self.voice.stand_in = Some((sound, address))
    }
    /// Who writes down what is said: the one of the settings, else this computer, else the first with a key, else the
    /// Mac itself.
    fn ear(&self) -> Option<(&'static str, &'static str)> {
        let want = self.own.prefs.dictation.as_str();
        let here = (local::state(self) == Local::Ready).then_some(HERE);
        if want == HERE.0 {
            return here;
        }
        let mac = system::is_there(self).then_some(SYSTEM);
        if want == SYSTEM.0 && mac.is_some() {
            return mac;
        }
        let can = || EARS.into_iter().filter(|e| self.has_key(e.1));
        can().find(|e| e.0 == want).or(here).or_else(|| can().next()).or(mac)
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Listen(to) => {
            if kalka_here::BROWSER || k.voice.now.is_some() || k.hears_brief() {
                return;
            }
            // What was said before stays as it is. A language that is still coming is for what is said now.
            k.voice.other = k.voice.other.take().filter(|o| local::coming(k, o.language).is_some()).map(|o| Other { to, over: None, ..o });
            if to == To::Here && !crate::agent::here::is_open(k) {
                crate::agent::here::open(k);
                if !crate::agent::here::is_open(k) {
                    // The chat is where one writes.
                    return update(k, Msg::Listen(To::Chat(0)));
                }
            }
            if to == To::Live && !crate::agent::live::begin(k) {
                return;
            }
            // Asked first: no conversation begins for nothing.
            let Some(mic) = k.listen(crate::Msg::Voice(Msg::Listen(to))) else { return };
            let to = match to {
                To::Chat(0) => {
                    let Some(n) = k.chat_to_write_in() else { return };
                    To::Chat(n)
                }
                to => to,
            };
            let live = match k.ear() {
                Some(HERE) => local::write_live(k),
                Some(SYSTEM) => Some(system::write_live(k)),
                _ => None,
            };
            let live = live.map(|l| Live::new(l, String::new()));
            if live.is_some() {
                // The caret goes before the words.
                change(k, to, true, |_| ())
            }
            k.voice.now = Some(Now { to, since: 0.0, does: Does::Listens(mic), live, loud: VecDeque::from([0.0; BARS]), beat: 0.0 })
        }
        Msg::Done => done(k),
        Msg::Drop => {
            let Some(n) = k.voice.now.take() else { return };
            if let Does::Writes(net, _) = &n.does {
                net.stop()
            }
            k.voice.other = None;
            if let Some(said) = n.live.map(|l| l.said).filter(|s| !s.is_empty()) {
                // Unless the person changed them meanwhile.
                change(k, n.to, false, |field| {
                    if let Some(before) = field.strip_suffix(&said) {
                        field.truncate(before.len())
                    }
                })
            }
        }
        Msg::Fetch => {
            let l = local::language(k);
            local::fetch(k, l)
        }
        Msg::Stop => local::stop(k),
        Msg::Remove => local::remove(k),
        Msg::Speak(l) if local::knows(k, l) => k.own.prefs.set(|p| p.spoken = l.code.into()),
        Msg::Speak(l) => local::fetch(k, l),
        Msg::Hear(m) => local::choose(k, m),
        Msg::NotThis => {
            let Some(o) = k.voice.other.take() else { return };
            // They pressed a button: the keyboard goes back to the words.
            change(k, o.to, true, |_| ());
            if local::coming(k, o.language).is_some() {
                return local::stop(k);
            }
            k.own.prefs.set(|p| p.not_spoken.push(o.language.code.into()))
        }
    }
}

fn done(k: &mut Kalka) {
    let Some(Now { to, since, does: Does::Listens(mic), mut live, loud, beat }) = k.voice.now.take_if(|n| matches!(n.does, Does::Listens(_))) else { return };
    if let Some(l) = &mut live {
        l.give(&mic, usize::MAX);
        l.to = None
    }
    let sound = match mic.end() {
        Ok(s) => s,
        Err(e) => return k.say_so(Tone::Wrong, why(e).into()),
    };
    if live.is_some() {
        k.voice.now = Some(Now { to, since, does: Does::Ends(beat), live, loud, beat });
        return;
    }
    let Some(writer) = k.writer() else { return };
    let net = writer.net.clone();
    let got = k.apart(move || match writer.write(&[&sound])?.pop() {
        Some(Ok(s)) if s.is_empty() => Err(t("No words were heard. Speak a little closer to the microphone.").into()),
        Some(r) => r,
        None => Ok(String::new()),
    });
    k.voice.now = Some(Now { to, since, does: Does::Writes(net, got), live: None, loud, beat })
}

/// Who writes down what is said, for the thread that asks them.
pub(crate) struct Writer {
    ear: &'static str,
    key: &'static str,
    secrets: Secrets,
    at: Option<String>,
    loan: Option<Loan>,
    mac: system::Mac,
    /// What stops them.
    pub net: Net,
}
/// How many sounds are written down at once.
const AT_ONCE: usize = 4;
impl Writer {
    /// The words of each sound, none where nothing was said.
    pub fn write(&self, sounds: &[&[u8]]) -> Result<Vec<Result<String, String>>, String> {
        if let Some(l) = &self.loan {
            return l.write(&self.net, sounds);
        }
        if self.ear == SYSTEM.0 {
            return self.mac.write(&self.net, sounds);
        }
        let key = self.secrets.read(self.key).map_err(|e| e.to_string())?.ok_or_else(|| t("Your computer no longer has the key of this service.").to_string())?;
        let one = |s: &&[u8]| write_down(&self.net, self.ear, &key, s, self.at.clone());
        let mut out = Vec::with_capacity(sounds.len());
        for some in sounds.chunks(AT_ONCE) {
            kalka_here::thread::scope(|s| {
                let all: Vec<_> = some.iter().map(|b| s.spawn(move || one(b))).collect();
                out.extend(all.into_iter().map(|h| h.join().unwrap_or_else(|_| Err(t("Dictation stopped before its end.").into()))))
            })
        }
        Ok(out)
    }
}
impl Kalka {
    /// It listens for something else now.
    pub(crate) fn drop_dictation(&mut self) {
        update(self, Msg::Drop)
    }
    /// Somebody writes down what is said.
    pub(crate) fn can_write_down(&self) -> bool {
        self.ear().is_some()
    }
    pub(crate) fn writer(&mut self) -> Option<Writer> {
        let (ear, key) = self.ear()?;
        if ear == HERE.0 && self.voice.local.loan.is_none() {
            local::lend(self)
        }
        // It goes with the last who holds it.
        let loan = self.voice.local.loan.take().filter(|_| ear == HERE.0);
        Some(Writer { ear, key, loan, mac: system::mac(self), secrets: self.secrets.clone(), at: self.voice.stand_in.as_ref().map(|s| s.1.clone()), net: Net::new() })
    }
    /// Opens the microphone, for what shows that it listens. None when nobody writes down what is said: one is
    /// chosen first, then `again` is done.
    pub(crate) fn listen(&mut self, again: crate::Msg) -> Option<Mic> {
        let ear = self.ear();
        if ear.is_none() {
            settings::ask_for_key(self, "Who writes down what you say?", &EARS.map(|e| e.1), true, again);
            return None;
        }
        if ear == Some(HERE) {
            local::lend(self)
        }
        Some(match &self.voice.stand_in {
            Some((sound, _)) => Mic::of(sound, 16_000),
            None => Mic::listen(self.waker()),
        })
    }
}
pub(crate) fn why(e: Trouble) -> &'static str {
    match e {
        Trouble::NoMic => t("No microphone was found."),
        Trouble::Refused => t("Kalka hears nothing. Check your microphone, and that your system lets Kalka use it."),
    }
}

/// The work of a thread. The language is left for the service to hear: that of the interface may be another.
fn write_down(net: &Net, ear: &str, key: &str, sound: &[u8], at: Option<String>) -> Result<String, String> {
    let (name, base, path, fields): (_, _, _, &[(&str, &str)]) = match ear {
        "openai" => ("OpenAI", "https://api.openai.com", "/v1/audio/transcriptions", &[("model", "gpt-4o-mini-transcribe")]),
        "groq" => ("Groq", "https://api.groq.com", "/openai/v1/audio/transcriptions", &[("model", "whisper-large-v3-turbo")]),
        _ => ("ElevenLabs", "https://api.elevenlabs.io", "/v1/speech-to-text", &[("model_id", "scribe_v2"), ("diarize", "false"), ("tag_audio_events", "false")]),
    };
    let (kind, body) = form(fields, "voice.wav", "audio/wav", sound);
    let ask = Ask::post(at.unwrap_or_else(|| base.into()) + path).body(&kind, body).silence(Duration::from_secs(120));
    let ask = if name == "ElevenLabs" { ask.secret("xi-api-key", key) } else { ask.secret("authorization", format!("Bearer {key}")) };
    let b = net.send(ask).and_then(|a| a.good()).and_then(|a| a.bytes(4 << 20)).map_err(|e| format!("{name}: {e}"))?;
    let v: Value = serde_json::from_slice(&b).unwrap_or_default();
    match v["text"].as_str().map(str::trim) {
        Some(s) => Ok(s.into()),
        None => Err(say("{0} answered without words.", &[&name])),
    }
}

/// The field it listens for is on screen.
fn is_seen(k: &Kalka, to: To) -> bool {
    !k.settings.is_open()
        && match to {
            To::Home => k.is_home(),
            To::Here => !k.is_home() && !k.bare && crate::agent::here::is_open(k),
            To::Live => crate::agent::live::is_seen(k),
            To::Chat(n) => !k.is_home() && !k.bare && k.panel == Some(crate::Panel::Agent) && k.tabs.get(k.tab).and_then(|t| k.agents.chat_of(t)).is_some_and(|c| c.number == n),
        }
}
impl Live {
    /// `said` is what the field has of this voice already.
    fn new((to, from): (Sender<Sound>, Receiver<News>), said: String) -> Live {
        Live { to: Some(to), from, sound: (vec![], 0), goal: said.clone(), until: 0.0, last: 0.0, said, language: None, over: None }
    }
    /// What was heard since the last time, up to this sample.
    fn give(&mut self, mic: &Mic, most: usize) {
        let far = self.sound.0.len();
        let (mut new, rate) = mic.since(far);
        new.truncate(most.saturating_sub(far));
        self.hear((new, rate))
    }
    fn hear(&mut self, new: Sound) {
        if let Some(to) = self.to.as_ref().filter(|_| !new.0.is_empty()) {
            self.sound.0.extend(&new.0);
            self.sound.1 = new.1;
            let _ = to.send(new);
        }
    }
    /// What the field has of it now, and how it ended once it is all there.
    fn take(&mut self, now: f64, calm: bool, early: bool) -> (String, Option<Option<String>>) {
        while self.over.is_none() {
            match self.from.try_recv() {
                Ok(News::Said(Said::Words(mut w, maybe))) => {
                    if early {
                        w += &maybe
                    }
                    self.goal = w.trim_start().into();
                    self.until = now + FLOWS
                }
                Ok(News::Said(Said::Language(l))) => self.language = Some(l),
                Ok(News::End(why)) => self.over = Some(why),
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => self.over = Some(Some(t("Dictation stopped before its end.").into())),
            }
        }
        let (left, gone) = (self.until - now, now - self.last);
        self.last = now;
        // A word that changed is there at once: only those that are new flow.
        let (there, all) = (self.said.chars().count(), self.goal.chars().count());
        let waits = all.saturating_sub(there);
        let some = if calm || left <= 0.0 { waits } else { (waits as f64 * gone / (left + gone)).ceil() as usize };
        let now: String = self.goal.chars().take(there + some).collect();
        (now, self.over.clone().filter(|_| there + some >= all))
    }
}
/// Reads what came since the last frame.
pub(crate) fn follow(k: &mut Kalka, now: f64, calm: bool) {
    system::follow(k);
    if let Some(l) = local::follow(k) {
        came(k, l)
    }
    if let Some(n) = k.voice.now.as_mut().filter(|n| n.since == 0.0) {
        n.since = now
    }
    flow(k, now, calm);
    // It never listens without showing it.
    if k.voice.now.as_ref().is_some_and(|n| matches!(n.does, Does::Listens(_)) && !is_seen(k, n.to)) {
        k.voice.now = None
    }
    if k.voice.now.is_none() && !k.hears_brief() {
        // Left before the end: the memory is given back.
        k.voice.local.loan = None
    }
    let Some(n) = &mut k.voice.now else { return };
    match &n.does {
        Does::Listens(mic) => {
            if let Some(e) = mic.trouble() {
                k.voice.now = None;
                k.say_so(Tone::Wrong, why(e).into());
                return;
            }
            if now - n.beat >= BEAT {
                n.beat = now;
                n.loud.pop_front();
                let level = match &k.voice.stand_in {
                    // Heard whole at once: it is followed as if it were spoken.
                    Some((s, _)) => {
                        let part: Vec<f32> = s.iter().cycle().skip(((now - n.since) * 16_000.0) as usize % s.len().max(1)).take(1_600).copied().collect();
                        ((part.iter().map(|v| v * v).sum::<f32>() / part.len().max(1) as f32).sqrt() * 6.0).min(1.0)
                    }
                    None => mic.level(),
                };
                // As it is heard: half as loud is not half as high, and a quiet voice is seen too.
                n.loud.push_back(level.powf(0.6))
            }
            if mic.is_full() {
                done(k)
            }
        }
        Does::Ends(_) => {}
        Does::Writes(_, got) => {
            let r = match got.try_recv() {
                Ok(r) => r,
                Err(TryRecvError::Empty) => return,
                Err(TryRecvError::Disconnected) => Err(t("Dictation stopped before its end.").into()),
            };
            let to = n.to;
            k.voice.now = None;
            match r {
                Ok(said) => {
                    change(k, to, true, |field| join(field, &said));
                    k.voice.came = Some((to, now))
                }
                Err(e) => k.say_so(Tone::Wrong, e),
            }
        }
    }
}
/// Writes the letters whose turn it is.
fn flow(k: &mut Kalka, now: f64, calm: bool) {
    let Some(Now { to, since, does, live: Some(l), .. }) = &mut k.voice.now else { return };
    if let Does::Listens(mic) = does {
        // The sound of a test is there at once: where things move, it comes as if it were spoken.
        let most = if k.voice.stand_in.is_some() && !calm { ((now - *since) * 16_000.0) as usize } else { usize::MAX };
        l.give(mic, most)
    }
    // What is done as it is said waits neither for its letters to flow nor for the words to be sure: a gesture is taken
    // back when they change.
    let live = *to == To::Live;
    let (new, end) = l.take(now, calm || live, live);
    let was = std::mem::replace(&mut l.said, new.clone());
    let (to, silent, over, heard) = (*to, l.said.is_empty(), matches!(does, Does::Ends(_)), l.language.take());
    if new != was {
        change(k, to, false, |field| turn(field, &was, &new))
    }
    if let Some(l) = heard.and_then(|code| spoken::find(&code))
        && another(k, to, l)
    {
        return;
    }
    if end.is_some()
        && let Some(o) = &mut k.voice.other
        && let Some(l) = k.voice.now.as_mut().and_then(|n| n.live.as_mut())
    {
        o.over = Some((l.said.clone(), std::mem::take(&mut l.sound)))
    }
    match end {
        None => {}
        Some(Some(why)) => {
            k.voice.now = None;
            system::look_again(k);
            k.say_so(Tone::Wrong, told(&why).into())
        }
        Some(None) if silent && over && to != To::Live => {
            k.voice.now = None;
            k.say_so(Tone::Wrong, t("No words were heard. Speak a little closer to the microphone.").into())
        }
        Some(None) => {
            k.voice.now = None;
            k.voice.came = Some((to, now))
        }
    }
}
/// They speak another language than the one that is written. True when it is written again in that one.
fn another(k: &mut Kalka, to: To, l: &'static Language) -> bool {
    if l.code == local::language(k).code {
        return false;
    }
    if local::hears_both(k, local::language(k), l) {
        // It is written in that one already.
        k.own.prefs.set(|p| p.spoken = l.code.into());
        return false;
    }
    if local::knows(k, l) {
        k.own.prefs.set(|p| p.spoken = l.code.into());
        return again(k);
    }
    if !k.own.prefs.not_spoken.iter().any(|n| n == l.code) {
        k.voice.other = Some(Other { to, language: l, over: None })
    }
    false
}
/// Writes the voice that is heard now again, from its beginning, in the language the person speaks. Its words stay
/// until the new ones are there.
fn again(k: &mut Kalka) -> bool {
    if k.voice.now.as_ref().is_none_or(|n| n.live.is_none()) {
        return false;
    }
    local::lend(k);
    let Some(new) = local::write_live(k) else { return false };
    let Some(l) = k.voice.now.as_mut().and_then(|n| n.live.as_mut()) else { return false };
    let said = std::mem::take(&mut l.said);
    let was = std::mem::replace(l, Live::new(new, said));
    l.hear(was.sound);
    if was.to.is_none() {
        l.to = None
    }
    true
}
/// The language that was missing is there.
fn came(k: &mut Kalka, l: &'static Language) {
    let other = k.voice.other.take_if(|o| o.language.code == l.code);
    if again(k) {
        return;
    }
    if let Some(Other { to, over: Some((said, sound)), .. }) = other
        && k.voice.now.is_none()
        && holds(k, to, &said)
    {
        local::lend(k);
        if let Some(new) = local::write_live(k) {
            // They pressed a button: the keyboard goes back to the words.
            change(k, to, true, |_| ());
            let mut live = Live::new(new, said);
            live.hear(sound);
            live.to = None;
            k.voice.now = Some(Now { to, since: 0.0, does: Does::Ends(f64::MAX), live: Some(live), loud: VecDeque::from([0.0; BARS]), beat: 0.0 });
            return;
        }
    }
    k.say_so(Tone::Done, t("Dictation works on this computer").into())
}
/// The field still ends with these words.
fn holds(k: &mut Kalka, to: To, said: &str) -> bool {
    let mut is = false;
    change(k, to, false, |field| is = !said.is_empty() && field.ends_with(said));
    is
}
/// What a voice wrote at the end of a field becomes this. Where the person wrote meanwhile, only what is new comes.
fn turn(field: &mut String, was: &str, now: &str) {
    if was.is_empty() {
        return join(field, now);
    }
    let same = was.char_indices().zip(now.chars()).find(|((_, a), b)| a != b).map_or(was.len().min(now.len()), |((i, _), _)| i);
    if let Some(before) = field.strip_suffix(&was[same..]) {
        field.truncate(before.len());
        field.push_str(&now[same..])
    } else if let Some((i, _)) = now.char_indices().nth(was.chars().count()) {
        field.push_str(&now[i..])
    }
}
/// Changes what is in a field. `takes`: it becomes another one, which takes the keyboard after its last letter.
fn change(k: &mut Kalka, to: To, takes: bool, how: impl FnOnce(&mut String)) {
    match to {
        To::Chat(n) => k.agents.hear(n, takes, how),
        To::Here => crate::agent::here::hear(k, takes, how),
        To::Live => crate::agent::live::hear(k, how),
        To::Home => {
            how(&mut k.home.words);
            k.voice.wrote += takes as u32
        }
    }
}
fn join(before: &mut String, said: &str) {
    if !before.is_empty() && !before.ends_with(char::is_whitespace) {
        before.push(' ')
    }
    before.push_str(said)
}

/// It listens for this now, or writes the last words.
pub(crate) fn hears(k: &Kalka, to: To) -> bool {
    k.voice.now.as_ref().is_some_and(|n| n.to == to)
}
/// How loud the voice was, the last at the end.
pub(crate) fn loud(k: &Kalka, to: To) -> impl Iterator<Item = f32> {
    k.voice.now.as_ref().filter(|n| n.to == to).into_iter().flat_map(|n| n.loud.iter().copied())
}

/// The button that starts it.
pub(crate) fn button(ui: &mut Ui<'_, crate::Msg>, to: To) {
    // What listens is a program of the computer.
    if kalka_here::BROWSER {
        return;
    }
    ui.icon_button("dictate", Icon::Mic, 28.0, false, crate::Msg::Voice(Msg::Listen(to))).tip(t("Dictate"), "");
}
/// How many of the last letters of a field are pale: those that were just said.
pub(crate) fn pale(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, to: To) -> f32 {
    let flows = k.voice.now.as_ref().filter(|n| n.to == to).and_then(|n| n.live.as_ref()).is_some_and(|l| l.goal.len() > l.said.len());
    ui.ease("pale", if flows { PALE } else { 0.0 }, 0.3)
}
/// One line over the field, when they speak a language that is not there yet: what it weighs, then how much of it
/// came. Closed, it does not come back for that language.
pub(crate) fn other<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, to: To, inset: f32) {
    let o = k.voice.other.as_ref().filter(|o| o.to == to);
    crate::feel::room(ui, "tongue", if o.is_some() { 30.0 } else { 0.0 }, |ui| {
        let Some(l) = o.map(|o| o.language) else { return };
        let part = local::coming(k, l);
        ui.row("offer", bx().fill_w().h(30.0).mid().gap(6.0).pads(inset, 0.0, 0.0, 6.0), |ui| {
            ui.row("asks", bx().fill_w(), |ui| drop(ui.text(say("Do you speak {0}?", &[&l.name()]), txt(12.0).color(INK_MUTED).fill())));
            match part {
                Some(p) => drop(ui.text(format!("{} %", (p * 100.0) as u32), txt(12.0).medium().color(ACCENT_TEXT))),
                None => {
                    ui.row("go", bx().h(24.0).mid().gap(5.0).pad_xy(6.0, 0.0).round(6.0).hover(FIELD), |ui| {
                        ui.icon(Icon::Download, 13.0, ACCENT_TEXT);
                        ui.text(say("{0} MB", &[&local::weighs(k, l)]), txt(12.0).medium().color(ACCENT_TEXT));
                    })
                    .on_click(crate::Msg::Voice(Msg::Speak(l)))
                    .tip(t("Download it: what you just said is written again"), "");
                }
            }
            ui.small_button("close", Icon::Close, false, crate::Msg::Voice(Msg::NotThis)).tip(t(if part.is_some() { "Stop the download" } else { "Do not offer again" }), "");
        });
    })
}
/// What the button that fetches a language says.
pub(crate) fn weight(k: &Kalka, l: &Language) -> String {
    say("Download, {0} MB", &[&local::weighs(k, l)])
}
/// How long the ground of the voice takes to open from the microphone, and to close on it.
const OPENS: f32 = 0.34;

/// How lively the field is, from 0 to 1: it follows the voice, says that files can be let go here, and lights
/// up once when the words come.
pub(crate) fn lights(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, to: To) -> f32 {
    let hears = k.voice.now.as_ref().filter(|n| n.to == to).map(|n| match n.does {
        Does::Listens(_) => 0.35 + 0.65 * n.loud.back().copied().unwrap_or(0.0).min(1.0),
        Does::Writes(..) | Does::Ends(_) => 0.35,
    });
    let on = ui.ease("lights", if ui.files_over() { 1.0 } else { hears.unwrap_or(0.0) }, 0.18);
    let came = k.voice.came.filter(|c| c.0 == to).map_or(1.0, |c| (ui.time() - c.1) as f32 / 0.9);
    // Nothing flashes where nothing is to move.
    if came >= 1.0 || ui.since("flash").is_none() {
        return on;
    }
    ui.again_in(0.0);
    on.max((1.0 - came).powi(2))
}
/// While it listens or writes for this field, what takes the place of its buttons. False when it does not.
/// Its ground opens from the microphone, and closes on it. `high` is what the row has for its buttons.
pub(crate) fn bar(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, to: To, high: f32) -> bool {
    let n = k.voice.now.as_ref().filter(|n| n.to == to);
    let open = ui.ease("opens", if n.is_some() { 1.0 } else { 0.0 }, OPENS);
    let id = ui.id();
    ui.watch(id);
    if let Some(r) = ui.was_at(id).filter(|_| open > 0.0) {
        // The place of the microphone, among the buttons at the right.
        let (from, to) = (Rect::new(r.w - 70.0, high / 2.0 - 14.0, 28.0, 28.0), Rect::new(6.0, high / 2.0 - 16.0, r.w - 12.0, 32.0));
        let at = |a: f32, b: f32| a + (b - a) * open;
        let b = Rect::new(at(from.x, to.x), at(from.y, to.y), at(from.w, to.w), at(from.h, to.h));
        ui.rect("ground", bx().size(b.w, b.h).round(at(8.0, 10.0)).bg(ACCENT_TEXT.fade(0.13 * open.min(0.5) * 2.0)).float(Float::At(b.x, b.y)));
    }
    let Some(n) = n else { return false };
    ui.row("hears", bx().fill_w().mid().gap(8.0), |ui| shown(ui, n));
    true
}
fn shown(ui: &mut Ui<'_, crate::Msg>, n: &Now) {
    let msg = crate::Msg::Voice;
    ui.row("leave", bx().enter(Enter::From(24.0, 0.0, 0.08)), |ui| {
        ui.icon_button("drop", Icon::Close, 28.0, false, msg(Msg::Drop)).tip(t("Cancel"), "Esc");
    });
    let (is_on, writes) = match &n.does {
        Does::Listens(mic) => (mic.is_on(), false),
        Does::Writes(..) | Does::Ends(_) => (true, true),
    };
    // Bars of the voice, going left; once it is over, they turn into a wave that runs until the words are there.
    let turns = ui.ease("turns", if writes { 1.0 } else { 0.0 }, 0.4);
    let time = ui.since("time");
    ui.again_in(if time.is_some() { 1.0 / 60.0 } else { BEAT as f32 });
    let (time, part) = (time.unwrap_or(0.0), if writes || time.is_none() { 0.0 } else { ((ui.time() - n.beat) / BEAT).clamp(0.0, 1.0) as f32 });
    let loud: Vec<f32> = n.loud.iter().copied().collect();
    ui.paint("voice", bx().fill_w().h(28.0).clip(), move |p, r| {
        let (step, middle) = (5.0, r.y + r.h / 2.0);
        for (i, l) in loud.iter().rev().enumerate() {
            let x = r.x + r.w - 3.0 - (i as f32 + part) * step;
            if x < r.x - 3.0 {
                break;
            }
            let runs = (0.5 + 0.5 * (time * 7.0 + i as f32 * 0.45).sin()).powi(3);
            // The last one grows as it comes.
            let voice = if is_on { l * if i == 0 { part.max(0.3) } else { 1.0 } } else { 0.12 * runs };
            let l = voice + (0.35 * runs - voice) * turns;
            let h = 3.0 + l.min(1.0) * 21.0;
            // Paler to the left, where it leaves.
            let far = ((x - r.x) / 36.0).clamp(0.0, 1.0);
            p.round(Rect::new(x, middle - h / 2.0, 3.0, h), 1.5, INK_FAINT.toward(ACCENT_TEXT, (l * 12.0).min(1.0)).fade(far))
        }
    });
    // The last words of a live voice are there before this could be read, on most computers.
    if matches!(n.does, Does::Ends(at) if ui.time() - at < 0.8) {
        return;
    }
    if writes {
        ui.row("words", bx().pads(0.0, 0.0, 8.0, 0.0).enter(Enter::From(0.0, 6.0, 0.0)), |ui| drop(ui.text(t("Writing what you said…"), txt(12.0).color(INK_MUTED))));
        return;
    }
    if is_on {
        let s = if n.since > 0.0 { (ui.time() - n.since) as u64 } else { 0 };
        ui.row("time", bx().enter(Enter::From(8.0, 0.0, 0.1)), |ui| drop(ui.text(format!("{}:{:02}", s / 60, s % 60), txt(12.0).color(INK_MUTED))));
    } else {
        ui.text(t("Turning the microphone on…"), txt(12.0).color(INK_MUTED));
    }
    let loud = ui.ease("halo", n.loud.back().copied().unwrap_or(0.0).min(1.0), 0.12);
    ui.stack("end", bx().size(28.0, 28.0).enter(Enter::From(-14.0, 0.0, 0.06)), |ui| {
        let w = 28.0 + 10.0 * loud;
        ui.rect("halo", bx().size(w, w).round(8.0 + 4.0 * loud).bg(ACCENT.fade(0.3)).float(Float::At((28.0 - w) / 2.0, (28.0 - w) / 2.0)));
        ui.row("done", bx().size(28.0, 28.0).center().round(8.0).bg(ACCENT).hover(ACCENT_HOVER), |ui| {
            ui.icon(Icon::Tick, 16.0, kalka_ui::Ink::WHITE);
        })
        .on_click(msg(Msg::Done))
        .tip(t("Write what I said"), "⏎");
    });
}
/// What Enter and Escape do in a field while it listens or writes for it.
pub(crate) fn keys(k: &Kalka, to: To) -> Option<(crate::Msg, crate::Msg)> {
    k.voice.now.as_ref().filter(|n| n.to == to)?;
    Some((crate::Msg::Voice(Msg::Done), crate::Msg::Voice(Msg::Drop)))
}

#[test]
fn a_word_that_changes_takes_the_place_of_the_other() {
    let of = |field: &str, was: &str, now: &str| {
        let mut s = field.to_string();
        turn(&mut s, was, now);
        s
    };
    assert_eq!(of("Dis", "", "il y a"), "Dis il y a");
    assert_eq!(of("Dis il y a", "il y a", "il y a une"), "Dis il y a une");
    assert_eq!(of("Dis l’obsolue", "l’obsolue", "l’absolue règle"), "Dis l’absolue règle");
    assert_eq!(of("Dis été là", "été là", "étés"), "Dis étés");
    // They wrote after it: only what is new comes.
    assert_eq!(of("l’obsolue!", "l’obsolue", "l’absolue règle"), "l’obsolue! règle")
}
#[test]
fn words_join_what_was_there() {
    let of = |a: &str| {
        let mut s = a.to_string();
        join(&mut s, "a red button");
        s
    };
    assert_eq!((of("").as_str(), of("Add").as_str(), of("Add ").as_str(), of("Add:\n").as_str()), ("a red button", "Add a red button", "Add a red button", "Add:\na red button"))
}
