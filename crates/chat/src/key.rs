// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A model asked with the person's key: its answers are read as they come, and its tools run here.
use crate::speech::{self, Called, End, Heard};
use crate::{Answer, Ask, Halt, How, News, Picture, Tell, Turn, Why};
use kalka_net::Error;
use kalka_prefs::Served;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader};
use std::sync::mpsc::{RecvTimeoutError, channel};
use kalka_here::Instant;
use std::time::Duration;

/// Between two tries, when a service is busy or the network drops.
const WAITS: [Duration; 3] = [Duration::from_millis(500), Duration::from_secs(2), Duration::from_secs(6)];
/// A service that says to wait longer is not waited for: the person decides.
const LONGEST: u64 = 30;
/// How many answers cut at their longest size are followed in a turn.
const CUTS: usize = 2;

pub struct Key {
    served: Served,
    key: Option<String>,
    how: How,
    tools: Value,
    /// The conversation, in the words of the service. Only ever added to: what was thought is signed with
    /// what came before, and what was read is cheap to read again only when nothing before it changed.
    past: Vec<Value>,
    options: speech::Options,
    stopped: bool,
    /// What the person said last.
    asked: String,
}

/// What one who looks for another is told.
const LOOK: &str = "You look at pictures for a designer who cannot see them. Say what is there, from top to bottom: the words, letter for letter; what is where, and how large; colours as hex codes; type; and what looks wrong, such as text that is cut, overlaps or is hard to read. No opinion on taste, no greeting. At most 250 words for each picture.";

/// Why an answer did not come, and whether to ask again.
pub(crate) struct Fail {
    pub why: Why,
    pub again: bool,
    /// The service said how long to wait, in seconds.
    pub wait: Option<u64>,
}
impl Fail {
    pub fn cut(words: impl Into<String>) -> Fail {
        Fail { why: Why::Failed(words.into()), again: true, wait: None }
    }
    pub fn last(words: impl Into<String>) -> Fail {
        Fail { again: false, ..Fail::cut(words) }
    }
}
impl From<Error> for Fail {
    fn from(e: Error) -> Fail {
        match e {
            Error::Stopped => Fail { why: Why::Stopped, again: false, wait: None },
            Error::Away(_) | Error::Late(_) | Error::Broken(..) => Fail::cut(e.to_string()),
            _ => Fail::last(e.to_string()),
        }
    }
}

impl Key {
    pub fn new(served: Served, key: Option<String>, how: How) -> Key {
        let tools = speech::tools(&served, &how.tools);
        Key { served, key, how, tools, past: vec![], options: speech::Options::default(), stopped: false, asked: String::new() }
    }

    /// Has another model look at pictures this one cannot see, and gives what it says of them. They are left
    /// when there is none, or when it fails: the model is then told that there was a picture.
    fn look(&self, pictures: &mut Vec<Picture>, about: &str, halt: &Halt, tell: &Tell) -> String {
        let Some(eyes) = self.how.eyes.as_ref().filter(|_| !pictures.is_empty() && !speech::sees(&self.served)) else { return String::new() };
        let text = if about.is_empty() { "Describe this.".into() } else { format!("Describe this. It is for this request, so say in detail what matters to it: {}", about.chars().take(1500).collect::<String>()) };
        match crate::one(eyes.clone(), LOOK, Ask { text, pictures: pictures.clone(), ..Ask::default() }, self.how.folder.clone(), halt) {
            Ok((said, used)) if !said.is_empty() => {
                tell.say(News::Used(used));
                pictures.clear();
                format!("What the pictures show, as a model that sees them says:\n{said}")
            }
            _ => String::new(),
        }
    }

    /// One answer, asked again when the way there fails.
    fn answer(&mut self, halt: &Halt, tell: &Tell) -> Result<Heard, Why> {
        let mut tries = 0;
        loop {
            let mut begun = false;
            let f = match self.listen(halt, tell, &mut begun) {
                Ok(h) => return Ok(h),
                Err(_) if halt.asked() => return Err(Why::Stopped),
                Err(f) => f,
            };
            if !f.again || tries == WAITS.len() || f.wait.is_some_and(|w| w > LONGEST) {
                return Err(f.why);
            }
            if begun {
                tell.say(News::Again)
            }
            let until = Instant::now() + f.wait.map_or(WAITS[tries], Duration::from_secs);
            while Instant::now() < until {
                if halt.asked() {
                    return Err(Why::Stopped);
                }
                kalka_here::thread::sleep(Duration::from_millis(20))
            }
            tries += 1
        }
    }
    fn listen(&mut self, halt: &Halt, tell: &Tell, begun: &mut bool) -> Result<Heard, Fail> {
        let body = speech::body(&self.served, &self.how, &self.tools, &self.past, self.options);
        let mut q = kalka_net::Ask::post(self.served.url()).header("accept", "text/event-stream").json(&body);
        for (name, value) in speech::beta(&self.served) {
            q = q.header(name, *value)
        }
        for h in self.served.headers(self.key.as_deref()) {
            q = if h.secret { q.secret(h.name, h.value) } else { q.header(h.name, h.value) }
        }
        let a = halt.net().send(q)?;
        let (status, wait) = (a.status(), a.header("retry-after").parse().ok());
        let a = match a.good() {
            Ok(a) => a,
            Err(e) => {
                if status == 400 && speech::simpler(&self.served, &mut self.options) {
                    return self.listen(halt, tell, begun);
                }
                return Err(Fail { again: matches!(status, 408 | 429 | 500 | 502 | 503 | 504 | 529), wait, ..Fail::last(e.to_string()) });
            }
        };
        let mut ear = speech::ear(&self.served);
        let mut data = String::new();
        // Events of a stream: `data:` lines, and an empty line after each. The names of the events are in
        // the data as well.
        for l in BufReader::new(a).lines() {
            let l = l.map_err(|e| match e.downcast::<Error>() {
                Ok(e) => Fail::from(e),
                Err(e) => Fail::cut(e.to_string()),
            })?;
            if let Some(d) = l.strip_prefix("data:") {
                if !data.is_empty() {
                    data.push('\n')
                }
                data.push_str(d.strip_prefix(' ').unwrap_or(d));
                continue;
            }
            if !l.is_empty() || data.is_empty() {
                continue;
            }
            let d = std::mem::take(&mut data);
            if d.trim() == "[DONE]" {
                break;
            }
            let v: Value = serde_json::from_str(&d).map_err(|_| Fail::cut("The service sent something that cannot be read."))?;
            *begun = true;
            if ear.hear(&v, tell)? {
                break;
            }
        }
        // Some end without an empty line.
        if let Ok(v) = serde_json::from_str::<Value>(&data) {
            ear.hear(&v, tell)?;
        }
        ear.end(tell)
    }

    fn run(&mut self, calls: Vec<Called>, halt: &Halt, tell: &Tell) {
        let mut all = vec![];
        for c in calls {
            let a = match c.args {
                _ if halt.asked() => Answer::refused("The person stopped you before this was done."),
                Err(raw) => Answer::refused(json!({ "INVALID_JSON": raw }).to_string()),
                Ok(args) => {
                    let (reply, answer) = channel();
                    tell.say(News::Call { call: c.id.clone(), tool: c.tool.clone(), args, reply });
                    loop {
                        match kalka_here::hear(&answer, Duration::from_millis(50)) {
                            Ok(a) => break a,
                            Err(RecvTimeoutError::Timeout) if !halt.asked() => {}
                            Err(_) if halt.asked() => break Answer::refused("The person stopped you while this was being done: look at the document before you go on."),
                            Err(_) => break Answer::refused("The document is no longer open."),
                        }
                    }
                }
            };
            tell.say(News::Did { call: c.id.clone(), failed: a.failed, text: a.text.clone() });
            all.push((c.id, a))
        }
        for (_, a) in &mut all {
            let mut pictures = std::mem::take(&mut a.pictures).into_iter().map(|bytes| Picture { kind: "image/jpeg", bytes }).collect();
            let said = self.look(&mut pictures, &self.asked, halt, tell);
            a.pictures = pictures.into_iter().map(|p| p.bytes).collect();
            if !said.is_empty() {
                a.text = format!("{}\n{said}", a.text)
            }
        }
        speech::results(&self.served, &all, &mut self.past)
    }

    fn go(&mut self, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let (mut steps, mut cuts) = (0, 0);
        loop {
            if self.how.steps > 0 && steps == self.how.steps {
                return Err(Why::Steps);
            }
            steps += 1;
            let h = self.answer(halt, tell)?;
            tell.say(News::Used(h.used));
            match h.end {
                End::Refused => return Err(Why::Refused),
                End::Done => {
                    self.past.extend(h.items);
                    return Ok(());
                }
                End::Tools => {
                    self.past.extend(h.items);
                    self.run(h.calls, halt, tell);
                    if halt.asked() {
                        return Err(Why::Stopped);
                    }
                }
                End::Cut => {
                    let gone: Vec<String> = h.calls.into_iter().map(|c| c.id).collect();
                    let had = !gone.is_empty();
                    if had {
                        tell.say(News::Forget(gone))
                    }
                    self.past.extend(h.items);
                    cuts += 1;
                    if cuts > CUTS {
                        return Err(Why::Failed("Its answers are cut at their longest size.".into()));
                    }
                    let say = if had { "Your answer was cut at its longest size, so its tools did not run. Do the same in several smaller calls, a few in each answer." } else { "Your answer was cut at its longest size. Go on from there." };
                    self.past.push(speech::user(&self.served, &Ask { text: say.into(), ..Ask::default() }))
                }
            }
        }
    }
}

impl Turn for Key {
    /// Opens the connection: finding the service and agreeing with it takes a tenth of a second or more.
    fn warm(&mut self, halt: &Halt, _: &Tell) {
        let url = self.served.url();
        let base = ["/chat/completions", "/messages", "/responses"].iter().find_map(|e| url.strip_suffix(e)).unwrap_or(&url);
        let mut q = kalka_net::Ask::get(format!("{base}/models")).silence(Duration::from_secs(5));
        for h in self.served.headers(self.key.as_deref()) {
            q = if h.secret { q.secret(h.name, h.value) } else { q.header(h.name, h.value) }
        }
        // Read whole, or the connection could not serve again.
        let _ = halt.net().send(q).and_then(|a| a.bytes(4 << 20));
    }
    fn turn(&mut self, mut ask: Ask, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        if std::mem::take(&mut self.stopped) {
            ask.around.insert_str(0, "The person stopped your last answer. What you had begun to draw may be on the canvas.\n")
        }
        self.asked.clone_from(&ask.text);
        let said = self.look(&mut ask.pictures, &ask.text, halt, tell);
        if !said.is_empty() {
            ask.around = format!("{}\n\n{said}", ask.around)
        }
        self.past.push(speech::user(&self.served, &ask));
        let before = self.past.len();
        let end = self.go(halt, tell);
        match &end {
            Err(Why::Stopped) => self.stopped = true,
            // Asked again, it would be there twice.
            Err(_) if self.past.len() == before => drop(self.past.pop()),
            _ => {}
        }
        end
    }
}
