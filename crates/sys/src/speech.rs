// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The system's own dictation, on a Mac: it writes down what is said without a key and without a model to fetch. Only
//! what it does on this computer is asked of it, so that no sound goes out.
use std::sync::mpsc::Receiver;

#[derive(Clone, PartialEq, Debug)]
pub enum Why {
    /// The person does not let the app use it, or the system does not let them.
    Refused,
    /// It does not hear this language here.
    Missing,
    Broken(String),
}
/// Sound of one voice, and how many samples it has in a second.
pub type Sound = (Vec<i16>, u32);

/// Whether it hears this language on this computer. It takes a moment: not for the window's thread.
pub fn offers(language: &str) -> bool {
    os::offers(language)
}
/// Writes down what comes, until nothing more can. `on` is given all the words until then, which may have changed, and
/// says false when nobody wants them any more. The first time, the system asks the person.
pub fn hear(language: &str, sounds: &Receiver<Sound>, on: &mut dyn FnMut(&str) -> bool) -> Result<(), Why> {
    os::hear(language, sounds, on)
}

/// The one of the system's languages that is meant: as the person has set it, else that of the country it is named for.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn pick(language: &str, theirs: &str, all: &[String]) -> Option<String> {
    let same = |a: &str, b: &str| a.replace('_', "-").eq_ignore_ascii_case(&b.replace('_', "-"));
    let base = |l: &str| l.split(['-', '_']).next().unwrap_or_default().to_ascii_lowercase();
    let find = |l: &str| all.iter().find(|a| same(a, l)).cloned();
    let own = language.split('-').next()?;
    let usual = match own {
        "en" => "en-US".into(),
        "zh" => "zh-CN".into(),
        "ja" => "ja-JP".into(),
        "uk" => "uk-UA".into(),
        "ko" => "ko-KR".into(),
        l => format!("{l}-{}", l.to_ascii_uppercase()),
    };
    let first = || all.iter().filter(|a| base(a) == own).min().cloned();
    Some(theirs).filter(|t| base(t) == own).and_then(find).or_else(|| find(&usual)).or_else(first)
}

/// It gives all the words again each time, but begins anew after a silence: what it had is kept before.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
#[derive(Default)]
struct Words {
    kept: String,
    now: String,
    /// The last ones ended a sentence.
    over: bool,
}
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
impl Words {
    fn come(&mut self, new: &str, over: bool) -> String {
        let new = new.trim();
        // A sentence can be told once more, corrected; what begins otherwise is another one.
        let same = self.now.chars().zip(new.chars()).take_while(|(a, b)| a == b).count() * 2 >= self.now.chars().count();
        if new.is_empty() {
            // The end of a voice may come without words.
            return self.all();
        }
        if self.over && !same {
            self.kept = self.all()
        }
        (self.now, self.over) = (new.into(), over);
        self.all()
    }
    fn all(&self) -> String {
        let space = if self.kept.is_empty() || self.now.is_empty() { "" } else { " " };
        format!("{}{space}{}", self.kept, self.now)
    }
}

#[cfg(not(target_os = "macos"))]
mod os {
    use super::*;
    pub fn offers(_: &str) -> bool {
        false
    }
    pub fn hear(_: &str, _: &Receiver<Sound>, _: &mut dyn FnMut(&str) -> bool) -> Result<(), Why> {
        Err(Why::Missing)
    }
}

#[cfg(target_os = "macos")]
mod os {
    use super::*;
    use block2::RcBlock;
    use objc2::AnyThread;
    use objc2::rc::Retained;
    use objc2_avf_audio::{AVAudioFormat, AVAudioPCMBuffer};
    use objc2_foundation::{NSBundle, NSError, NSLocale, NSOperationQueue, NSString};
    use objc2_speech::{SFSpeechAudioBufferRecognitionRequest, SFSpeechRecognitionResult, SFSpeechRecognizer, SFSpeechRecognizerAuthorizationStatus as May};
    use std::sync::mpsc::{RecvTimeoutError, TryRecvError, channel};
    use kalka_here::Instant;
    use std::time::Duration;

    /// How long the last words are waited for.
    const LAST: Duration = Duration::from_secs(8);
    const BEAT: Duration = Duration::from_millis(40);

    fn recognizer(language: &str) -> Option<Retained<SFSpeechRecognizer>> {
        let theirs = NSLocale::currentLocale().localeIdentifier().to_string();
        // SAFETY: these take and give objects the bindings hold, and may be called from any thread.
        unsafe {
            let all: Vec<String> = SFSpeechRecognizer::supportedLocales().iter().map(|l| l.localeIdentifier().to_string()).collect();
            let locale = NSLocale::initWithLocaleIdentifier(NSLocale::alloc(), &NSString::from_str(&pick(language, &theirs, &all)?));
            SFSpeechRecognizer::initWithLocale(SFSpeechRecognizer::alloc(), &locale).filter(|r| r.supportsOnDeviceRecognition())
        }
    }
    /// The system ends an app that asks without saying why in its bundle: one run from a terminal has none.
    fn may_ask() -> bool {
        NSBundle::mainBundle().objectForInfoDictionaryKey(&NSString::from_str("NSSpeechRecognitionUsageDescription")).is_some()
    }
    pub fn offers(language: &str) -> bool {
        // SAFETY: it only reads.
        let refused = matches!(unsafe { SFSpeechRecognizer::authorizationStatus() }, May::Denied | May::Restricted);
        may_ask() && !refused && recognizer(language).is_some()
    }
    fn is_let() -> bool {
        // SAFETY: the bundle says why, and the block owns what it uses.
        unsafe {
            if SFSpeechRecognizer::authorizationStatus() == May::NotDetermined && may_ask() {
                let (tell, told) = channel();
                SFSpeechRecognizer::requestAuthorization(&RcBlock::new(move |_| _ = tell.send(())));
                let _ = told.recv();
            }
            SFSpeechRecognizer::authorizationStatus() == May::Authorized
        }
    }
    fn buffer((sound, rate): &Sound) -> Option<Retained<AVAudioPCMBuffer>> {
        let long = u32::try_from(sound.len()).ok().filter(|n| *n > 0 && *rate > 0)?;
        // SAFETY: the format is one of floats, each channel apart: the first has room for `long` of them.
        unsafe {
            let format = AVAudioFormat::initStandardFormatWithSampleRate_channels(AVAudioFormat::alloc(), *rate as f64, 1)?;
            let b = AVAudioPCMBuffer::initWithPCMFormat_frameCapacity(AVAudioPCMBuffer::alloc(), &format, long)?;
            b.setFrameLength(long);
            let to = b.floatChannelData();
            if to.is_null() {
                return None;
            }
            let to = std::slice::from_raw_parts_mut((*to).as_ptr(), sound.len());
            to.iter_mut().zip(sound).for_each(|(t, s)| *t = *s as f32 / 32768.0);
            Some(b)
        }
    }

    enum Came {
        Words(String, /** They end a sentence. */ bool, /** They are the last. */ bool),
        Wrong(String),
    }
    pub fn hear(language: &str, sounds: &Receiver<Sound>, on: &mut dyn FnMut(&str) -> bool) -> Result<(), Why> {
        if !is_let() {
            return Err(Why::Refused);
        }
        let listens = recognizer(language).ok_or(Why::Missing)?;
        let (tell, told) = channel();
        let came = RcBlock::new(move |r: *mut SFSpeechRecognitionResult, e: *mut NSError| {
            // SAFETY: each is null, or an object that lives as long as this call.
            let (r, e) = unsafe { (r.as_ref(), e.as_ref()) };
            if let Some(r) = r {
                // SAFETY: they only read.
                let _ = unsafe { tell.send(Came::Words(r.bestTranscription().formattedString().to_string(), r.speechRecognitionMetadata().is_some(), r.isFinal())) };
            } else if let Some(e) = e {
                let _ = tell.send(Came::Wrong(e.localizedDescription().to_string()));
            }
        });
        let queue = NSOperationQueue::new();
        // SAFETY: the queue, the request and the block outlive the task, which is ended below.
        let (request, task) = unsafe {
            listens.setQueue(&queue);
            let request = SFSpeechAudioBufferRecognitionRequest::new();
            request.setShouldReportPartialResults(true);
            request.setRequiresOnDeviceRecognition(true);
            request.setAddsPunctuation(true);
            let task = listens.recognitionTaskWithRequest_resultHandler(&request, &came);
            (request, task)
        };
        let (mut words, mut said, mut ends) = (Words::default(), String::new(), None::<Instant>);
        let r = loop {
            if ends.is_none() {
                match sounds.recv_timeout(BEAT) {
                    Ok(s) => {
                        if let Some(b) = buffer(&s) {
                            // SAFETY: the buffer is whole, and nobody writes in it any more.
                            unsafe { request.appendAudioPCMBuffer(&b) }
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => {
                        // SAFETY: nothing is given after it.
                        unsafe { request.endAudio() }
                        ends = Some(Instant::now())
                    }
                }
            }
            let next = if ends.is_some() { told.recv_timeout(BEAT).map_err(|e| e == RecvTimeoutError::Disconnected) } else { told.try_recv().map_err(|e| e == TryRecvError::Disconnected) };
            match next {
                Ok(Came::Words(w, over, last)) => {
                    let all = words.come(&w, over);
                    if all != said {
                        said = all;
                        if !on(&said) {
                            break Ok(());
                        }
                    }
                    if last {
                        break Ok(());
                    }
                }
                // A silence is told as something wrong: what was heard before counts.
                Ok(Came::Wrong(_)) if ends.is_some() => break Ok(()),
                Ok(Came::Wrong(e)) => break Err(Why::Broken(e)),
                Err(true) => break Ok(()),
                Err(false) if ends.is_some_and(|e| e.elapsed() > LAST) => break Ok(()),
                Err(false) => {}
            }
        };
        // SAFETY: a task that is over does nothing more.
        unsafe { task.cancel() }
        r
    }
}

#[test]
fn its_languages_are_named_with_a_country() {
    let all = ["de-DE", "de-AT", "en-GB", "en-US", "fr-CA", "fr-FR", "pt-BR", "ru-RU"].map(String::from);
    let of = |l, theirs| pick(l, theirs, &all);
    assert_eq!([of("fr", "fr_CA"), of("fr", "en_US"), of("en", "ru_RU"), of("de", "de_CH"), of("pt", "en_US")].map(Option::unwrap), ["fr-CA", "fr-FR", "en-US", "de-DE", "pt-BR"]);
    assert_eq!(of("pl", "pl_PL"), None)
}
#[test]
fn what_was_said_before_a_silence_stays() {
    let mut w = Words::default();
    assert_eq!([w.come("a", false), w.come("A page", false), w.come("A page.", true)], ["a", "A page", "A page."]);
    // Told again at the end of the sentence, or another one that begins.
    assert_eq!(w.come("A page.", true), "A page.");
    assert_eq!([w.come("With", false), w.come("With three plans.", true), w.come("", true), w.come("W", false)], ["A page. With", "A page. With three plans.", "A page. With three plans.", "A page. With three plans. W"])
}
