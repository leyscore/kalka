// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! `blood-stt`, the program that hears. It is a work of its own, under another licence (Apache 2.0): it is started, and
//! talked with by its input and output, as its README says. Nothing of it is in the app.
use super::spoken::Language;
use crate::t;
use serde_json::Value;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

/// How many samples it hears in a second.
pub const RATE: u32 = 16_000;

/// What it is started with.
#[derive(Clone)]
pub struct How {
    pub program: PathBuf,
    /// The recognizer, what tells a voice from noise, what tells the language.
    pub files: [PathBuf; 3],
    pub language: &'static Language,
}
/// What it says of a voice.
pub enum Said {
    /// All the words until now, then what was heard only once after them. Those that were there may have changed a little.
    Words(String, String),
    /// The language that is spoken.
    Language(String),
}
pub struct Ears {
    child: Child,
    to: ChildStdin,
    from: BufReader<ChildStdout>,
    voice: u32,
}
impl Drop for Ears {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
fn message(to: &mut impl Write, kind: u8, b: &[u8]) -> std::io::Result<()> {
    to.write_all(&[kind])?;
    to.write_all(&(b.len() as u32).to_le_bytes())?;
    to.write_all(b)?;
    to.flush()
}
impl Ears {
    pub fn open(how: &How) -> Result<Ears, String> {
        let mut c = Command::new(&how.program);
        c.args(&how.files).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        let mut child = c.spawn().map_err(|e| e.to_string())?;
        let (Some(to), Some(from)) = (child.stdin.take(), child.stdout.take()) else { return Err(broken()) };
        let mut e = Ears { child, to, from: BufReader::new(from), voice: 0 };
        loop {
            let v = e.line()?;
            if v["ready"] == true {
                return Ok(e);
            }
            if v["wrong"].is_string() {
                return Err(t("The model on this computer cannot be read. Remove it, then download it again.").into());
            }
        }
    }
    /// What it says next. What is no message of ours is passed over.
    fn line(&mut self) -> Result<Value, String> {
        let mut line = String::new();
        loop {
            line.clear();
            if self.from.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
                return Err(broken());
            }
            if let Ok(v) = serde_json::from_str::<Value>(&line)
                && v.is_object()
            {
                return Ok(v);
            }
        }
    }
    /// A voice: `feed` gives its sound piece after piece, and stops once it is told false. `on` hears what comes of
    /// it, and says false when nobody wants it any more: this one is then to be let go.
    pub fn hear(&mut self, language: &Language, feed: impl FnOnce(&mut dyn FnMut(&[i16]) -> bool) + Send, mut on: impl FnMut(Said) -> bool) -> Result<(), String> {
        self.voice += 1;
        let n = self.voice;
        let start = [&n.to_le_bytes()[..], language.code.as_bytes()].concat();
        message(&mut self.to, b'v', &start).map_err(|e| e.to_string())?;
        // It speaks while it is spoken to.
        let Ears { child, to, from, .. } = self;
        kalka_here::thread::scope(|s| {
            s.spawn(move || {
                feed(&mut |sound| {
                    let b: Vec<u8> = sound.iter().flat_map(|s| s.to_le_bytes()).collect();
                    message(to, b's', &b).is_ok()
                });
                // When it is gone, that is known where it is read.
                let _ = message(to, b'e', &[]);
            });
            let mut line = String::new();
            loop {
                line.clear();
                if from.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
                    return Err(broken());
                }
                let v: Value = serde_json::from_str(&line).unwrap_or_default();
                if v["voice"] != n {
                    continue;
                }
                let goes_on = match (&v["words"], &v["language"]) {
                    (Value::String(w), _) => on(Said::Words(w.clone(), v["maybe"].as_str().unwrap_or_default().into())),
                    (_, Value::String(l)) => on(Said::Language(l.clone())),
                    _ if v["end"] == true => return Ok(()),
                    _ if v["wrong"].is_string() => return Err(broken()),
                    _ => true,
                };
                if !goes_on {
                    let _ = child.kill();
                    return Err(broken());
                }
            }
        })
    }
}
fn broken() -> String {
    t("Dictation stopped before its end.").into()
}
