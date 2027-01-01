// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Dictation on this computer: the files of a language are fetched once, when the person asks for it, and kept in
//! Kalka's own folder. No sound goes out, and no key is asked for. A larger model can be chosen instead of the light
//! ones: it hears the languages it has, and the light ones go on hearing the others.
use super::ears::{Ears, How, RATE, Said};
use super::spoken::{self, Language};
use crate::bell::Tone;
use crate::words::say;
use crate::{Kalka, t};
use kalka_net::{Ask, Net};
use sha2::{Digest, Sha256};
use std::cell::OnceCell;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::sync::{Arc, Mutex, OnceLock, PoisonError, Weak};
use std::time::Duration;

const FOLDER: &str = "ears";
/// How long the model stays in memory once it was used: the next words then come at once.
const KEPT: Duration = Duration::from_secs(180);
/// What tells a voice from noise, and what tells its language: every language needs them.
const COMMON: [&str; 2] = ["silero_vad.onnx.gz", "tinylid.bin.gz"];

/// Whether this computer can write down what is said, for the settings and the first launch.
#[derive(Clone, PartialEq, Debug)]
pub enum Local {
    /// The program that hears is not beside the app: nothing is offered.
    Never,
    Absent,
    /// How much of it came, from 0 to 1.
    Coming(f32),
    Ready,
    /// Why it did not come.
    Failed(String),
}

/// A larger model, as `models.txt` lists it: one file for all its languages.
#[derive(Debug, PartialEq)]
pub struct Model {
    pub name: &'static str,
    file: &'static str,
    /// It must be told the language, and goes wrong when it is told another one. The others find it alone.
    told: bool,
    languages: Vec<&'static str>,
}
impl Model {
    pub fn has(&self, l: &Language) -> bool {
        self.languages.contains(&l.code)
    }
}
fn listed() -> impl Iterator<Item = (Model, Piece)> {
    spoken::lines(include_str!("models.txt")).filter_map(|l| {
        let mut p = l.split(" | ");
        let (name, file, size, sum, how, at, all) = (p.next()?, p.next()?, p.next()?, p.next()?, p.next()?, p.next()?, p.next()?);
        let piece = Piece { name: file.into(), address: format!("{at}{file}"), size: size.parse().ok()?, sum: sum.into() };
        Some((Model { name, file, told: how == "told", languages: all.split(' ').collect() }, piece))
    })
}
pub fn models() -> &'static [Model] {
    static ALL: OnceLock<Vec<Model>> = OnceLock::new();
    ALL.get_or_init(|| listed().map(|m| m.0).collect())
}

struct Piece {
    name: String,
    address: String,
    size: u64,
    sum: String,
}
/// TinyASR, by Telegram: files of 30 to 40 MB for one to seven languages each. The address names one version of
/// them, which never changes.
const LIGHT: &str = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/7a22af6ecb5b28aab96afb92be6b528b079a4d7d/models/";
struct Source {
    pieces: Vec<Piece>,
    /// None until it is looked for.
    program: OnceCell<Option<PathBuf>>,
}
impl Default for Source {
    fn default() -> Source {
        let piece = |l: &str| {
            let mut p = l.split(' ');
            let name = p.next()?;
            Some(Piece { name: name.into(), address: format!("{LIGHT}{name}"), size: p.next()?.parse().ok()?, sum: p.next()?.into() })
        };
        Source {
            pieces: spoken::lines(include_str!("files.txt")).filter_map(piece).chain(listed().map(|m| m.1)).collect(),
            program: OnceCell::new(),
        }
    }
}
#[derive(Clone, Copy, PartialEq)]
enum What {
    Language(&'static str),
    Model(&'static Model),
}
struct Coming {
    net: Net,
    what: What,
    size: u64,
    so_far: Arc<AtomicU64>,
    got: Receiver<Result<(), String>>,
}
type Held = Mutex<Option<Ears>>;
#[derive(Default)]
pub(super) struct State {
    source: Source,
    /// The files that are whole, by their names: they are looked for once.
    there: OnceCell<Vec<String>>,
    coming: Option<Coming>,
    failed: Option<String>,
    /// What the voice being heard is given to.
    pub loan: Option<Loan>,
    /// The same, for as long as somebody has it, and the file it has.
    warm: (String, Weak<Held>),
}

fn folder(k: &Kalka) -> Option<PathBuf> {
    k.own.disk.place().map(|p| p.join(FOLDER))
}
fn beside() -> Option<PathBuf> {
    let p = std::env::current_exe().ok()?.with_file_name(if cfg!(windows) { "blood-stt.exe" } else { "blood-stt" });
    kalka_here::is_file(&p).then_some(p)
}
fn has(k: &Kalka, name: &str) -> bool {
    let s = &k.voice.local;
    // Their sums were checked before they took their names.
    let look = || {
        let all = folder(k).and_then(|f| kalka_here::fs::read_dir(f).ok()).into_iter().flatten().flatten();
        let whole = |e: kalka_here::fs::DirEntry| {
            let (name, size) = (e.file_name().into_string().ok()?, e.metadata().ok()?.len());
            s.source.pieces.iter().any(|p| p.name == name && p.size == size).then_some(name)
        };
        all.filter_map(whole).collect()
    };
    s.there.get_or_init(look).iter().any(|n| n == name)
}
fn asr(file: &str) -> String {
    format!("{file}.tzf.gz")
}
/// The larger model they chose, once it is there.
pub fn model(k: &Kalka) -> Option<&'static Model> {
    models().iter().find(|m| m.name == k.own.prefs.hears && has(k, m.file))
}
/// The file that has this language, when all it takes is there.
fn file(k: &Kalka, l: &Language) -> Option<String> {
    let large = model(k).filter(|m| m.has(l)).map(|m| m.file.to_string());
    large.or_else(|| l.files.iter().map(|f| asr(f)).find(|f| has(k, f))).filter(|_| COMMON.iter().all(|c| has(k, c)))
}
/// Is what is heard in one of these languages already written as it should be, in the other?
pub fn hears_both(k: &Kalka, a: &Language, b: &Language) -> bool {
    model(k).is_some_and(|m| !m.told && m.has(a) && m.has(b))
}
/// What is still to fetch to hear it.
fn missing<'a>(k: &'a Kalka, l: &Language) -> Vec<&'a Piece> {
    let first = l.files.iter().map(|f| asr(f)).find(|f| has(k, f)).or(l.files.first().map(|f| asr(f)));
    k.voice.local.source.pieces.iter().filter(|p| (COMMON.contains(&p.name.as_str()) || Some(&p.name) == first.as_ref()) && !has(k, &p.name)).collect()
}
/// The one the person speaks: the last they spoke here, else that of the interface.
pub fn language(k: &Kalka) -> &'static Language {
    let of = |code: &str| spoken::find(code);
    of(&k.own.prefs.spoken).or(of(crate::words::LANGUAGES[crate::words::now()].0)).unwrap_or(&spoken::all()[0])
}
pub fn knows(k: &Kalka, l: &Language) -> bool {
    file(k, l).is_some()
}
fn megabytes(all: &[&Piece]) -> u64 {
    all.iter().map(|p| p.size).sum::<u64>().div_ceil(1_000_000)
}
/// How many megabytes are to come.
pub fn weighs(k: &Kalka, l: &Language) -> u64 {
    megabytes(&missing(k, l))
}
/// The same, for a larger model: none once it is there.
pub fn model_weighs(k: &Kalka, m: &Model) -> u64 {
    megabytes(&lacks(k, m))
}
fn lacks<'a>(k: &'a Kalka, m: &Model) -> Vec<&'a Piece> {
    k.voice.local.source.pieces.iter().filter(|p| (COMMON.contains(&p.name.as_str()) || p.name == m.file) && !has(k, &p.name)).collect()
}
/// How much came of what is coming.
pub fn part(k: &Kalka) -> Option<f32> {
    k.voice.local.coming.as_ref().map(|c| (c.so_far.load(Ordering::Relaxed) as f32 / c.size.max(1) as f32).min(1.0))
}
/// How much came of this language.
pub fn coming(k: &Kalka, l: &Language) -> Option<f32> {
    k.voice.local.coming.as_ref().filter(|c| c.what == What::Language(l.code)).and_then(|_| part(k))
}
/// The larger model that is coming.
pub fn model_coming(k: &Kalka) -> Option<&'static Model> {
    match k.voice.local.coming.as_ref()?.what {
        What::Model(m) => Some(m),
        What::Language(_) => None,
    }
}
fn program(k: &Kalka) -> Option<&PathBuf> {
    k.voice.local.source.program.get_or_init(beside).as_ref()
}
pub fn state(k: &Kalka) -> Local {
    if program(k).is_none() {
        return Local::Never;
    }
    let l = language(k);
    if knows(k, l) {
        return Local::Ready;
    }
    match (part(k), &k.voice.local.failed) {
        (Some(part), _) => Local::Coming(part),
        (_, Some(why)) => Local::Failed(why.clone()),
        _ => Local::Absent,
    }
}
pub fn fetch(k: &mut Kalka, l: &'static Language) {
    bring(k, What::Language(l.code), |k| missing(k, l))
}
/// They want this larger model from now on, or the light ones: what is missing of it is brought first.
pub fn choose(k: &mut Kalka, m: Option<&'static Model>) {
    match m {
        Some(m) if !lacks(k, m).is_empty() => bring(k, What::Model(m), |k| lacks(k, m)),
        _ => {
            if model_coming(k).is_some() {
                stop(k)
            }
            k.own.prefs.set(|p| p.hears = m.map_or(String::new(), |m| m.name.into()))
        }
    }
}
fn bring(k: &mut Kalka, what: What, lacks: impl Fn(&Kalka) -> Vec<&Piece>) {
    if program(k).is_none() || k.voice.local.coming.as_ref().is_some_and(|c| c.what == what) {
        return;
    }
    stop(k);
    let Some(to) = folder(k) else { return };
    let all: Vec<_> = lacks(k).iter().map(|p| (p.address.clone(), to.join(&p.name), p.size, p.sum.clone())).collect();
    let size = all.iter().map(|p| p.2).sum::<u64>();
    let (net, so_far, wake) = (Net::new(), Arc::new(AtomicU64::new(0)), k.waker());
    let (by, count) = (net.clone(), so_far.clone());
    let got = k.apart(move || {
        let mut before = 0;
        for (address, to, long, sum) in all {
            let part = to.with_extension("part");
            let r = download(&by, &address, &sum, long, &part, &|n| {
                // A frame for each hundredth is enough.
                let was = count.swap(before + n, Ordering::Relaxed);
                if was * 100 / size != (before + n) * 100 / size {
                    wake()
                }
            });
            let r = r.and_then(|()| kalka_here::fs::rename(&part, &to).map_err(|e| e.to_string()));
            if r.is_err() {
                let _ = kalka_here::fs::remove_file(&part);
                return r;
            }
            before += long
        }
        Ok(())
    });
    let s = &mut k.voice.local;
    (s.failed, s.coming) = (None, Some(Coming { net, what, size, so_far, got }))
}
/// Fetches no more. The files that came whole are kept.
pub fn stop(k: &mut Kalka) {
    if let Some(c) = k.voice.local.coming.take() {
        c.net.stop();
        k.voice.local.there = OnceCell::new()
    }
}
/// Gives its place back to the computer.
pub fn remove(k: &mut Kalka) {
    let Some(folder) = folder(k) else { return };
    stop(k);
    let s = &mut k.voice.local;
    (s.there, s.loan, s.warm) = (OnceCell::from(vec![]), None, Default::default());
    k.own.prefs.set(|p| p.hears = String::new());
    let s = &k.voice.local;
    // Only what is ours in it.
    let all: Vec<_> = s.source.pieces.iter().map(|p| folder.join(&p.name)).collect();
    k.apart(move || {
        all.iter().for_each(|p| _ = kalka_here::fs::remove_file(p));
        let _ = kalka_here::fs::remove_dir(folder);
    });
}

fn download(net: &Net, address: &str, sum: &str, size: u64, to: &Path, says: &dyn Fn(u64)) -> Result<(), String> {
    let wrong = || t("What came is not the whole model. Try again.").to_string();
    let mut from = net.send(Ask::get(address)).and_then(|a| a.good()).map_err(|e| e.to_string())?;
    if let Some(p) = to.parent() {
        kalka_here::fs::create_dir_all(p).map_err(|e| e.to_string())?
    }
    let mut file = kalka_here::fs::File::create(to).map_err(|e| e.to_string())?;
    let (mut sums, mut n, mut some) = (Sha256::new(), 0, vec![0; 1 << 16]);
    loop {
        let got = from.read(&mut some).map_err(|e| e.to_string())?;
        if got == 0 {
            break;
        }
        n += got as u64;
        if n > size {
            return Err(wrong());
        }
        sums.update(&some[..got]);
        file.write_all(&some[..got]).map_err(|e| e.to_string())?;
        says(n)
    }
    let is = sums.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>();
    if n != size || is != sum {
        return Err(wrong());
    }
    file.sync_all().map_err(|e| e.to_string())
}

/// The program that hears, started: it takes 140 MB of memory, or as much as a larger model weighs, and is let go a little after its last use. It
/// starts when the person begins to speak, so that they do not wait for it.
#[derive(Clone)]
pub(super) struct Loan(Arc<Held>, How);
impl Loan {
    fn with<T>(&self, f: impl FnOnce(&mut Ears, &How) -> Result<T, String>) -> Result<T, String> {
        let mut e = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if e.is_none() {
            *e = Some(Ears::open(&self.1)?)
        }
        let Some(ears) = e.as_mut() else { return Err(String::new()) };
        let r = f(ears, &self.1);
        // One that went wrong is not asked again: another one is started.
        if r.is_err() {
            *e = None
        }
        r
    }
    /// The words of each sound, as WAV files.
    pub fn write(&self, net: &Net, sounds: &[&[u8]]) -> Result<Vec<Result<String, String>>, String> {
        let one = |s: &&[u8]| {
            let (sound, mut words) = (samples(s), String::new());
            let feed = |give: &mut dyn FnMut(&[i16]) -> bool| _ = give(&sound);
            let hear = |said| {
                if let Said::Words(w, _) = said {
                    words = w
                }
                !net.is_stopped()
            };
            self.with(|e, how| e.hear(how.language, feed, hear)).map(|()| words.trim().to_string())
        };
        Ok(sounds.iter().map(one).collect())
    }
}
pub(super) fn lend(k: &mut Kalka) {
    let l = language(k);
    let (Some(file), Some(at), Some(program)) = (file(k, l), folder(k), program(k).cloned()) else { return };
    let how = How { program, files: [&file, COMMON[0], COMMON[1]].map(|f| at.join(f)), language: l };
    let s = &mut k.voice.local;
    let held = s.warm.1.upgrade().filter(|_| s.warm.0 == file).unwrap_or_default();
    s.warm = (file, Arc::downgrade(&held));
    let loan = Loan(held, how);
    let mine = loan.clone();
    // Nobody waits for it: what goes wrong is said when the words are asked for.
    kalka_here::thread::spawn(move || {
        if mine.with(|_, _| Ok(())).is_ok() {
            kalka_here::thread::sleep(KEPT)
        }
    });
    s.loan = Some(loan)
}

/// What comes of a voice while it speaks.
pub(super) enum News {
    Said(Said),
    /// All of it came, unless it says what went wrong.
    End(Option<String>),
}
/// Writes down what it is given as it comes, until nothing more can be given, or nobody hears what it says.
pub(super) fn write_live(k: &mut Kalka) -> Option<(Sender<(Vec<i16>, u32)>, Receiver<News>)> {
    let loan = k.voice.local.loan.take()?;
    let (wake, (to, sounds), (tell, told)) = (k.waker(), channel::<(Vec<i16>, u32)>(), channel());
    kalka_here::thread::spawn(move || {
        let say = |said| {
            let heard = tell.send(News::Said(said)).is_ok();
            wake();
            heard
        };
        let feed = move |give: &mut dyn FnMut(&[i16]) -> bool| {
            let mut speed = Speed::default();
            for (new, rate) in sounds {
                if !give(&speed.change(&new, rate)) {
                    return;
                }
            }
        };
        let r = loan.with(|e, how| e.hear(how.language, feed, say));
        let _ = tell.send(News::End(r.err()));
        wake()
    });
    Some((to, told))
}

/// Brings a slower or faster sound to the speed the model hears at, piece after piece.
#[derive(Default)]
struct Speed {
    last: Option<f32>,
    /// How far the next sample is after the last one that came.
    next: f64,
}
impl Speed {
    fn change(&mut self, new: &[i16], rate: u32) -> Vec<i16> {
        if rate == RATE || rate == 0 {
            return new.to_vec();
        }
        let step = rate as f64 / RATE as f64;
        let mut out = vec![];
        for v in new.iter().map(|s| *s as f32) {
            // Between two samples, on the line that joins them.
            if let Some(last) = self.last {
                while self.next < 1.0 {
                    out.push((last + (v - last) * self.next as f32) as i16);
                    self.next += step
                }
                self.next -= 1.0
            }
            self.last = Some(v)
        }
        out
    }
}
/// What the microphone gave, as the model hears it.
pub(super) fn samples(wav: &[u8]) -> Vec<i16> {
    let Some((head, sound)) = wav.split_at_checked(44) else { return vec![] };
    let v: Vec<i16> = sound.as_chunks::<2>().0.iter().map(|b| i16::from_le_bytes(*b)).collect();
    Speed::default().change(&v, u32::from_le_bytes([head[24], head[25], head[26], head[27]]))
}

/// Before each frame. The language that has just come, if one has.
pub(super) fn follow(k: &mut Kalka) -> Option<&'static Language> {
    let c = k.voice.local.coming.as_ref()?;
    let r = match c.got.try_recv() {
        Ok(r) => r,
        Err(TryRecvError::Empty) => return None,
        Err(TryRecvError::Disconnected) => Err(t("Dictation stopped before its end.").into()),
    };
    let what = c.what;
    let s = &mut k.voice.local;
    (s.coming, s.there) = (None, OnceCell::new());
    match r {
        Ok(()) => match what {
            What::Language(code) => {
                k.own.prefs.set(|p| p.spoken = code.into());
                spoken::find(code)
            }
            What::Model(m) => {
                k.own.prefs.set(|p| p.hears = m.name.into());
                k.say_so(Tone::Done, say("{0} writes what you say from now on", &[&m.name]));
                None
            }
        },
        Err(e) => {
            s.failed = Some(e.clone());
            k.say_so(Tone::Wrong, e);
            None
        }
    }
}

impl Kalka {
    /// Another program, and other files at this address, by their names, sums and sizes: for tests.
    pub fn hear_with(&mut self, program: PathBuf, address: String, files: &[(&str, &str, u64)]) {
        let pieces = files.iter().map(|(name, sum, size)| Piece { name: name.to_string(), address: format!("{address}{name}"), size: *size, sum: sum.to_string() }).collect();
        self.voice.local.source = Source { pieces, program: OnceCell::from(Some(program)) };
        self.voice.local.there = OnceCell::new()
    }
}

#[test]
fn the_sound_of_a_slower_microphone_is_heard_at_the_right_speed() {
    let mut wav = vec![0; 44];
    wav[24..28].copy_from_slice(&8000u32.to_le_bytes());
    [0i16, 16384, 0].iter().for_each(|s| wav.extend(s.to_le_bytes()));
    assert_eq!(samples(&wav), [0, 8192, 16384, 8192]);
    // In pieces, it is the same.
    let mut s = Speed::default();
    assert_eq!([&[0i16][..], &[], &[16384], &[0]].map(|p| s.change(p, 8000)).concat(), [0, 8192, 16384, 8192]);
    wav[24..28].copy_from_slice(&RATE.to_le_bytes());
    assert_eq!((samples(&wav), samples(b"RIFF")), (vec![0, 16384, 0], vec![]))
}
#[test]
fn each_larger_model_is_whole_in_its_list() {
    let lines = spoken::lines(include_str!("models.txt")).count();
    assert!(lines > 0 && models().len() == lines);
    for (m, p) in listed() {
        assert!(p.address.starts_with("https://huggingface.co/") && p.sum.len() == 64 && p.name.ends_with(".gguf"), "{}", m.name);
        assert!(m.languages.iter().all(|l| spoken::find(l).is_some()), "{}", m.name)
    }
}
