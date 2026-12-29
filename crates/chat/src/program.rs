// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A program of the person's computer that we speak with, a line of JSON at a time.
use serde_json::Value;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::sync::{Arc, Mutex};
use kalka_here::Instant;
use std::time::Duration;

/// What a program says of its troubles, kept to be shown if it stops.
const TROUBLES: usize = 2000;

pub struct Program {
    child: Arc<Mutex<Child>>,
    input: Arc<Mutex<Option<ChildStdin>>>,
    lines: Receiver<Value>,
    troubles: Arc<Mutex<String>>,
    hears: kalka_here::thread::JoinHandle<()>,
}
pub enum Line {
    Said(Value),
    /// Nothing for now.
    Quiet,
    Gone,
}

/// Ends what a program does, from another thread.
pub enum Interrupt {
    /// It is asked to, in its own words.
    Ask(Arc<Mutex<Option<ChildStdin>>>, String),
    Kill(Arc<Mutex<Child>>),
}
impl Interrupt {
    pub fn now(&self) {
        match self {
            Interrupt::Ask(input, words) => {
                if let Ok(mut i) = input.lock()
                    && let Some(i) = &mut *i
                {
                    let _ = writeln!(i, "{words}").and_then(|_| i.flush());
                }
            }
            Interrupt::Kill(c) => {
                if let Ok(mut c) = c.lock() {
                    end(&mut c)
                }
            }
        }
    }
}

/// Ends a program and those it started: some are only a script that starts the real one, which would go on
/// asking its model with nobody to hear it.
fn end(c: &mut Child) {
    if !matches!(c.try_wait(), Ok(None)) {
        return;
    }
    #[cfg(unix)]
    let _ = Command::new("/bin/kill").args(["-KILL", "--", &format!("-{}", c.id())]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    #[cfg(windows)]
    let _ = std::os::windows::process::CommandExt::creation_flags(&mut Command::new("taskkill"), 0x0800_0000).args(["/T", "/F", "/PID", &c.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    let _ = c.kill();
}

impl Program {
    pub fn start(program: &Path, args: &[String], vars: &[(&str, String)], folder: &Path) -> io::Result<Program> {
        std::fs::create_dir_all(folder)?;
        let mut c = Command::new(program);
        c.args(args).envs(vars.iter().map(|v| (v.0, &v.1))).current_dir(folder).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // Those written for Node look for it beside them, where an app opened from the Dock does not.
        let path = std::env::var_os("PATH").unwrap_or_default();
        let beside = program.parent().into_iter().chain(program.canonicalize().ok().as_deref().and_then(Path::parent)).map(Path::to_path_buf).collect::<Vec<_>>();
        if let Ok(p) = std::env::join_paths(std::env::split_paths(&path).chain(beside)) {
            c.env("PATH", p);
        }
        // A family of its own, to end them together.
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut c, 0);
        // Else no black window comes with it on Windows.
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        let mut child = c.spawn()?;
        let (Some(out), Some(err)) = (child.stdout.take(), child.stderr.take()) else { return Err(io::ErrorKind::Other.into()) };
        let input = Arc::new(Mutex::new(child.stdin.take()));
        let (tell, lines) = channel();
        kalka_here::thread::Builder::new().name("program".into()).spawn(move || {
            for l in BufReader::new(out).split(b'\n') {
                let Ok(l) = l else { return };
                // Some write other things among their messages.
                if let Ok(v) = serde_json::from_slice::<Value>(&l)
                    && v.is_object()
                    && tell.send(v).is_err()
                {
                    return;
                }
            }
        })?;
        let troubles = Arc::new(Mutex::new(String::new()));
        let t = troubles.clone();
        let hears = kalka_here::thread::Builder::new().name("program troubles".into()).spawn(move || {
            let (mut err, mut some) = (err, [0; 1024]);
            while let Ok(n) = err.read(&mut some)
                && n > 0
            {
                let Ok(mut t) = t.lock() else { return };
                t.push_str(&String::from_utf8_lossy(&some[..n]));
                let over = t.len().saturating_sub(TROUBLES);
                let from = (over..=t.len()).find(|i| t.is_char_boundary(*i)).unwrap_or(0);
                t.drain(..from);
            }
        })?;
        Ok(Program { child: Arc::new(Mutex::new(child)), input, lines, troubles, hears })
    }
    pub fn say(&self, words: &str) -> io::Result<()> {
        let mut i = self.input.lock().map_err(|_| io::ErrorKind::Other)?;
        let i = i.as_mut().ok_or(io::ErrorKind::BrokenPipe)?;
        writeln!(i, "{words}")?;
        i.flush()
    }
    /// It is told all it will be.
    pub fn no_more(&self) {
        if let Ok(mut i) = self.input.lock() {
            *i = None
        }
    }
    pub fn line(&self, most: Duration) -> Line {
        match self.lines.recv_timeout(most) {
            Ok(v) => Line::Said(v),
            Err(RecvTimeoutError::Timeout) => Line::Quiet,
            Err(RecvTimeoutError::Disconnected) => Line::Gone,
        }
    }
    pub fn is_there(&self) -> bool {
        self.child.lock().is_ok_and(|mut c| matches!(c.try_wait(), Ok(None)))
    }
    pub fn asks(&self, words: String) -> Interrupt {
        Interrupt::Ask(self.input.clone(), words)
    }
    pub fn kills(&self) -> Interrupt {
        Interrupt::Kill(self.child.clone())
    }
    /// The last thing it complained of, once it is gone.
    pub fn trouble(&self) -> String {
        // It may have ended before its last words were read.
        let until = Instant::now() + Duration::from_millis(500);
        while !self.hears.is_finished() && Instant::now() < until {
            kalka_here::thread::sleep(Duration::from_millis(5))
        }
        let t = self.troubles.lock().map(|t| t.clone()).unwrap_or_default();
        let mut last = t.lines().rev().map(str::trim).filter(|l| !l.is_empty());
        let mut why = last.next().unwrap_or("");
        // A word it was not to be started with: what is wrong is said before how to get help.
        if why.starts_with("For more information") {
            why = last.find(|l| l.starts_with("error:")).unwrap_or(why)
        }
        why.chars().take(400).collect()
    }
}
impl Drop for Program {
    /// Closing what it listens to ends it, and what it started; it is killed if it does not hear.
    fn drop(&mut self) {
        self.no_more();
        let c = self.child.clone();
        let _ = kalka_here::thread::Builder::new().name("program ends".into()).spawn(move || {
            let until = Instant::now() + Duration::from_secs(2);
            loop {
                let Ok(mut c) = c.lock() else { return };
                if !matches!(c.try_wait(), Ok(None)) {
                    return;
                }
                if Instant::now() > until {
                    end(&mut c);
                    let _ = c.wait();
                    return;
                }
                drop(c);
                kalka_here::thread::sleep(Duration::from_millis(30))
            }
        });
    }
}
