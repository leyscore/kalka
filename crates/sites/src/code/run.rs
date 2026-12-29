// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A copy of the project where what waits is written, and the tool of the site that draws it there. The person's own
//! folder is only written when they publish.
use super::files::walk;
use crate::Trouble;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

/// What a tool says of its troubles, kept to be shown when it stops.
/// One comes with the lines of the tool that met it, by dozens.
const TROUBLES: usize = 16_000;
/// A film or a font: more than words.
const HEAVY: u64 = 1 << 20;

/// What is only ever read, and may be the very file of the project: anything else, a tool could write in it.
fn read_only(name: &str) -> bool {
    let end = name.rsplit('.').next().unwrap_or_default().to_lowercase();
    matches!(end.as_str(), "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif" | "tif" | "tiff" | "psd" | "heic" | "mp4" | "webm" | "mov" | "m4v" | "mp3" | "wav" | "ogg" | "m4a" | "flac" | "woff" | "woff2" | "ttf" | "otf" | "pdf" | "zip" | "glb" | "gltf")
}
/// A database in a file, or what goes with one: `data.db`, `data.db-wal`.
fn database(name: &str) -> bool {
    let name = ["-wal", "-shm", "-journal"].iter().find_map(|e| name.strip_suffix(e)).unwrap_or(name);
    matches!(name.rsplit('.').next().unwrap_or_default(), "db" | "db3" | "sqlite" | "sqlite3")
}
pub fn broken(e: std::io::Error) -> Trouble {
    let why = match e.kind() {
        std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem => "rights",
        std::io::ErrorKind::NotFound => "gone",
        _ => "file",
    };
    Trouble::Refused(why.into(), e.to_string())
}
/// Whole or not at all: a file cut in the middle would break the site.
pub fn write(to: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(p) = to.parent() {
        std::fs::create_dir_all(p)?
    }
    let name = to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let part = to.with_file_name(format!(".{name}.kalka"));
    let done = std::fs::write(&part, bytes).and_then(|()| {
        if let Ok(m) = std::fs::metadata(to) {
            std::fs::set_permissions(&part, m.permissions())?
        }
        std::fs::rename(&part, to)
    });
    if done.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    done
}
/// In the copy, a file is written over: whoever watches it sees one change, and not one that goes and one that comes.
/// Nor is it ever empty, for one who reads it at that moment.
pub fn renew(to: &Path, bytes: &[u8]) -> std::io::Result<()> {
    // One that may be the very file of the project.
    if std::fs::metadata(to).is_ok_and(|m| m.len() > HEAVY) || !to.exists() {
        return write(to, bytes);
    }
    let mut f = std::fs::OpenOptions::new().write(true).open(to)?;
    f.write_all(bytes)?;
    f.set_len(bytes.len() as u64)
}
/// How each file of the project was when it was last copied: its time, when that can be trusted, and what it said.
pub type Had = BTreeMap<String, ((u64, Option<SystemTime>), String)>;
/// One Kalka wrote in the copy: the project never said that.
pub const OURS: ((u64, Option<SystemTime>), String) = ((0, None), String::new());
/// Makes the files of the copy those of the project, but for those `ours` says, and says which changed. `as_kept` is
/// what the copy holds of a file.
pub fn copied(real: &Path, copy: &Path, had: &mut Had, ours: &dyn Fn(&str) -> bool, as_kept: &dyn Fn(&str, Vec<u8>) -> Vec<u8>) -> std::io::Result<BTreeSet<String>> {
    std::fs::create_dir_all(copy)?;
    let (mut from, mut to, mut out) = (vec![], vec![], BTreeSet::new());
    walk(real, "", &mut from)?;
    walk(copy, "", &mut to)?;
    let there: BTreeSet<&str> = from.iter().map(|f| f.0.as_str()).collect();
    // What the tool writes itself in the copy, such as its list of pages, is its own business, once it runs.
    let first = had.is_empty();
    for (n, _) in &to {
        if ours(n) {
            // Once it is no longer ours, it is to be read again, or taken away.
            had.insert(n.clone(), OURS);
        } else if !there.contains(n.as_str()) && (first || had.contains_key(n)) {
            std::fs::remove_file(copy.join(n))?;
            had.remove(n);
            out.insert(n.clone());
        }
    }
    let kept: BTreeSet<&str> = to.iter().map(|f| f.0.as_str()).collect();
    for (n, size) in &from {
        if ours(n) {
            continue;
        }
        let (a, b) = (real.join(n), copy.join(n));
        // The site writes in its own as it runs: it is taken once, before, and never put under it after that.
        if database(n) {
            if first || !kept.contains(n.as_str()) && !had.contains_key(n) {
                let _ = std::fs::remove_file(&b);
                // This one is only for programs that share the file, and is made again.
                if !n.ends_with("-shm") {
                    if let Some(p) = b.parent() {
                        std::fs::create_dir_all(p)?
                    }
                    std::fs::copy(&a, &b)?;
                }
                out.insert(n.clone());
            }
            continue;
        }
        let time = |p: &Path| std::fs::metadata(p).ok().map(|m| (m.len(), m.modified().ok()));
        let now = time(&a).unwrap_or((*size, None));
        if kept.contains(n.as_str()) && now.1.is_some() && had.get(n).is_some_and(|h| h.0 == now) {
            continue;
        }
        let mut says = String::new();
        // A heavy one is not there twice, when both are on the same disk.
        if *size > HEAVY {
            if time(&b) != Some(now) {
                if let Some(p) = b.parent() {
                    std::fs::create_dir_all(p)?
                }
                let _ = std::fs::remove_file(&b);
                if !read_only(n) || std::fs::hard_link(&a, &b).is_err() {
                    std::fs::copy(&a, &b)?;
                }
                out.insert(n.clone());
            }
        } else {
            let new = std::fs::read(&a)?;
            says = super::digest::digest(n, &String::from_utf8_lossy(&new));
            let new = as_kept(n, new);
            // The same words saved again change nothing, nor does what the tool itself wrote in the copy.
            let same = kept.contains(n.as_str()) && had.get(n).is_some_and(|h| h.1 == says);
            if !same && std::fs::read(&b).ok().as_ref() != Some(&new) {
                renew(&b, &new)?;
                out.insert(n.clone());
            }
        }
        // One just written may be written again without its time showing it: it is read again next time.
        let old = now.1.is_some_and(|t| t.elapsed().is_ok_and(|e| e.as_secs() >= 2));
        had.insert(n.clone(), (if old { now } else { (now.0, None) }, says));
    }
    Ok(out)
}
/// What the site is made with, brought to the copy without copying it: each has its own cache beside.
pub fn linked(real: &Path, copy: &Path) -> std::io::Result<()> {
    let to = copy.join("node_modules");
    let mut found = false;
    let mut at = Some(real);
    // Those of a folder above serve it too, when several projects share them.
    while let Some(p) = at {
        let from = p.join("node_modules");
        if from.is_dir() {
            found = true;
            std::fs::create_dir_all(&to)?;
            for e in std::fs::read_dir(&from)?.flatten() {
                let name = e.file_name();
                let Some(n) = name.to_str() else { continue };
                if n.starts_with('.') && !matches!(n, ".pnpm" | ".bin") {
                    continue;
                }
                // `@acme` holds several, and not the same in each folder.
                if n.starts_with('@') && !e.file_type()?.is_symlink() {
                    std::fs::create_dir_all(to.join(n))?;
                    for x in std::fs::read_dir(e.path())?.flatten() {
                        link(&x.path(), &to.join(n).join(x.file_name()))?
                    }
                } else if e.path().is_dir() {
                    link(&e.path(), &to.join(n))?
                }
            }
        }
        at = p.parent();
        if p.join(".git").exists() {
            break;
        }
    }
    if found { Ok(()) } else { Err(std::io::Error::new(std::io::ErrorKind::NotFound, "node_modules")) }
}
/// The lists a program keeps of what it brought.
const LISTS: &[&str] = &["package-lock.json", "pnpm-lock.yaml", "bun.lock", "bun.lockb", "yarn.lock"];
/// The folder that holds the project and those it goes with, when it is one of several: a workspace of `pnpm`, `npm`,
/// `yarn` or `bun`, as Replit makes. Its own when it is alone.
pub fn top(real: &Path) -> PathBuf {
    for p in real.ancestors() {
        let several = || std::fs::read_to_string(p.join("package.json")).ok().and_then(|t| crate::loose(&t)).is_some_and(|j| !j["workspaces"].is_null());
        if p.join("pnpm-workspace.yaml").is_file() || several() {
            return p.into();
        }
        if p.join(".git").exists() {
            break;
        }
    }
    real.into()
}
/// What is around a project that is one of several, put around its copy: its settings, its pictures and the code it
/// shares are often said by where they are. They are the very ones of the person, and are only read.
pub fn around(top: &Path, inside: &Path, copy: &Path) -> std::io::Result<()> {
    let (mut from, mut to) = (top.to_path_buf(), copy.to_path_buf());
    for step in inside.components() {
        std::fs::create_dir_all(&to)?;
        let mut there = BTreeSet::new();
        for e in std::fs::read_dir(&from)?.flatten() {
            let name = e.file_name();
            if name == step.as_os_str() || name == ".git" {
                continue;
            }
            there.insert(name.clone());
            if e.path().is_dir() {
                link(&e.path(), &to.join(name))?
            } else if let Ok(b) = std::fs::read(e.path()) {
                if e.metadata()?.len() < HEAVY && std::fs::read(to.join(&name)).ok().as_ref() != Some(&b) {
                    write(&to.join(name), &b)?
                }
            }
        }
        for e in std::fs::read_dir(&to)?.flatten() {
            if e.file_name() != step.as_os_str() && !there.contains(&e.file_name()) {
                // A link to a folder is one for some systems, and a file for others: what it leads to stays.
                let _ = std::fs::remove_file(e.path()).or_else(|_| std::fs::remove_dir(e.path()));
            }
        }
        (from, to) = (from.join(step), to.join(step))
    }
    Ok(())
}
/// What the site needs on this computer and that its own list leaves out, with its version. Replit writes in its
/// projects that only the machines it runs on are served: elsewhere, the tools of the site come without the part that
/// is made for the computer.
pub fn lacks(top: &Path, native: &Path) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    let mut left: Vec<(String, String)> = vec![];
    let bare = |t: &str| t.trim().trim_matches(['"', '\'']).to_string();
    let mut one = |key: &str, value: &str| {
        if let Some((of, name)) = bare(key).split_once('>').filter(|_| bare(value) == "-") {
            // `esbuild@0.25>…`
            let of = of.char_indices().skip(1).find(|c| c.1 == '@').map_or(of, |c| &of[..c.0]);
            left.push((of.trim().into(), name.trim().into()))
        }
    };
    for l in std::fs::read_to_string(top.join("pnpm-workspace.yaml")).unwrap_or_default().lines() {
        if let Some((k, v)) = l.rsplit_once(':') {
            one(k, v.split(" #").next().unwrap_or(v))
        }
    }
    let about = std::fs::read_to_string(top.join("package.json")).ok().and_then(|t| crate::loose(&t)).unwrap_or_default();
    for (k, v) in about["pnpm"]["overrides"].as_object().into_iter().flatten() {
        one(k, v.as_str().unwrap_or_default())
    }
    let system = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        o => o,
    };
    let here = format!("{system}-{}", match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        a => a,
    });
    let store = top.join("node_modules/.pnpm");
    let all: Vec<String> = std::fs::read_dir(&store).into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok()).collect();
    let read = |p: PathBuf| std::fs::read_to_string(p.join("package.json")).ok().and_then(|t| crate::loose(&t));
    for (of, name) in left {
        let ours = name.find(&here).is_some_and(|i| !name[i + here.len()..].starts_with(|c: char| c.is_alphanumeric())) && !name.ends_with("-musl");
        let sound = |t: &str| !t.is_empty() && !t.starts_with('-') && t.chars().all(|c| c.is_ascii_alphanumeric() || "@/._-+".contains(c));
        if !ours || !sound(&name) || out.iter().any(|o| o.0 == name) {
            continue;
        }
        let start = format!("{}@", of.replace('/', "+"));
        let asks = |d: &&String| read(store.join(d).join("node_modules").join(&of)).and_then(|j| j["optionalDependencies"][&name].as_str().map(String::from));
        // The last of them, when there are several.
        let number = |v: &str| v.split(['.', '-']).map(|n| n.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
        let Some(version) = all.iter().filter(|d| d.starts_with(&start)).filter_map(|d| asks(&d)).filter(|v| sound(v)).max_by_key(|v| number(v)) else { continue };
        if read(native.join("node_modules").join(&name)).is_none_or(|j| j["version"] != version.as_str()) {
            out.push((name, version))
        }
    }
    out
}
/// What brings the libraries, as one would type it.
pub fn how(real: &Path, top: &Path) -> &'static str {
    let has = |n: &str| real.join(n).exists() || top.join(n).exists();
    if has("pnpm-lock.yaml") {
        "pnpm install"
    } else if has("yarn.lock") {
        "yarn install"
    } else if has("bun.lock") || has("bun.lockb") {
        "bun install"
    } else {
        "npm install"
    }
}
/// Brings the libraries of a project with `npm`, that comes with `node`, or with the program its own list is for, that
/// `npm` brings. What went wrong is said in its words.
pub fn install(node: &Path, real: &Path, top: &Path, native: &Path) -> Result<(), String> {
    // Several projects have one list, where they all are.
    let real = if LISTS.iter().any(|l| real.join(l).exists()) { real } else { top };
    let near = node.canonicalize().unwrap_or_else(|_| node.into());
    let near = near.parent().unwrap_or(Path::new(""));
    let cli = ["../lib/node_modules/npm/bin/npm-cli.js", "node_modules/npm/bin/npm-cli.js", "../share/nodejs/npm/bin/npm-cli.js", "../share/npm/bin/npm-cli.js"].iter().map(|p| near.join(p)).find(|p| p.is_file()).ok_or("npm")?;
    let has = |n: &str| real.join(n).exists();
    let other = |program: &str| vec!["exec".to_string(), "--yes".into(), "--".into(), program.into(), "install".into(), "--frozen-lockfile".into(), "--ignore-scripts".into()];
    let args = if has("package-lock.json") {
        ["ci", "--ignore-scripts", "--no-audit", "--no-fund"].map(String::from).to_vec()
    } else if has("pnpm-lock.yaml") {
        other("pnpm@10")
    } else if has("bun.lock") || has("bun.lockb") {
        other("bun@1")
    } else if has("yarn.lock") {
        other("yarn@1")
    } else {
        // Nothing says which ones: the list npm would leave is not one of the project.
        ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock"].map(String::from).to_vec()
    };
    npm(node, &cli, &args, real)?;
    let lacks = lacks(top, native);
    if lacks.is_empty() {
        return Ok(());
    }
    // In a folder of ours: the list of the project says not to have them.
    std::fs::create_dir_all(native).and_then(|()| std::fs::write(native.join("package.json"), "{}")).map_err(|e| e.to_string())?;
    let args: Vec<String> = ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-save", "--no-package-lock"].map(String::from).into_iter().chain(lacks.into_iter().map(|(n, v)| format!("{n}@{v}"))).collect();
    npm(node, &cli, &args, native)
}
fn npm(node: &Path, cli: &Path, args: &[String], at: &Path) -> Result<(), String> {
    let mut c = Command::new(node);
    // Programs it starts look for the same node.
    let path = std::env::join_paths(node.parent().map(Path::to_path_buf).into_iter().chain(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()))).map_err(|e| e.to_string())?;
    c.arg(cli).args(args).current_dir(at).env("PATH", path).env("CI", "1").stdin(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
    let out = c.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&out.stderr) + String::from_utf8_lossy(&out.stdout);
    Err(said.lines().filter(|l| !l.trim().is_empty() && !l.contains("complete log")).take(8).map(super::react::clean).collect::<Vec<_>>().join("\n"))
}
fn link(from: &Path, to: &Path) -> std::io::Result<()> {
    let from = from.canonicalize()?;
    if let Ok(m) = std::fs::symlink_metadata(to) {
        if to.canonicalize().is_ok_and(|t| t == from) || !m.file_type().is_symlink() && !cfg!(windows) {
            return Ok(());
        }
        let _ = std::fs::remove_file(to).or_else(|_| std::fs::remove_dir(to));
    }
    #[cfg(unix)]
    return std::os::unix::fs::symlink(from, to);
    // A link of a folder asks for no right there, unlike the others.
    #[cfg(windows)]
    {
        let from = from.to_string_lossy().trim_start_matches(r"\\?\").to_string();
        let ok = std::os::windows::process::CommandExt::creation_flags(Command::new("cmd").args(["/C", "mklink", "/J"]).arg(to).arg(from), 0x0800_0000).stdout(Stdio::null()).stderr(Stdio::null()).status()?.success();
        return if ok { Ok(()) } else { Err(std::io::ErrorKind::PermissionDenied.into()) };
    }
    #[cfg(not(any(unix, windows)))]
    return Err(std::io::ErrorKind::Unsupported.into());
}

/// Kalka may be stopped at once, with no time to stop anything: the tool then ends by itself, with all it started.
const ALONE: &str = "const by = process.ppid; setInterval(() => { let gone = process.ppid !== by; try { process.kill(by, 0) } catch (e) { gone ||= e.code === 'ESRCH' } if (!gone) return; try { process.kill(-process.pid, 'SIGKILL') } catch {} process.exit() }, 2000).unref();";
/// The tool that draws the site, as long as this is held.
pub struct Serves {
    child: Child,
    said: Arc<Mutex<String>>,
    pub address: String,
}
impl Serves {
    /// `node` runs this script of the project, with a port nobody has. `kept` is the host that has the pictures Lovable
    /// keeps: its own plugin then asks it for them.
    pub fn start(node: &Path, copy: &Path, native: &Path, script: &Path, args: &dyn Fn(&str) -> Vec<String>, kept: Option<&str>) -> std::io::Result<Serves> {
        // Asked for and given back: the tool takes it at once.
        let port = std::net::TcpListener::bind(("127.0.0.1", 0))?.local_addr()?.port().to_string();
        let mut c = Command::new(node);
        c.arg("--import").arg(format!("data:text/javascript,{}", kalka_net::encoded(ALONE))).arg(script).args(args(&port)).current_dir(copy).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // Nothing is told to those who make the tool, nor opened in a browser.
        c.env("ASTRO_TELEMETRY_DISABLED", "1").env("NEXT_TELEMETRY_DISABLED", "1").env("BROWSER", "none").env("NO_COLOR", "1").env("CI", "1");
        // Settings made by Replit do without neither.
        c.env("PORT", &port).env("BASE_PATH", "/");
        if let Some(h) = kept {
            c.env("LOVABLE_PREVIEW_HOST", h);
        }
        // Where a library is looked for last.
        if native.is_dir() {
            c.env("NODE_PATH", native.join("node_modules"));
        }
        let path = std::env::var_os("PATH").unwrap_or_default();
        if let Ok(p) = std::env::join_paths(node.parent().map(PathBuf::from).into_iter().chain(std::env::split_paths(&path))) {
            c.env("PATH", p);
        }
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut c, 0);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        let mut child = c.spawn()?;
        let said = Arc::new(Mutex::new(String::new()));
        let hear = |from: Option<Box<dyn Read + Send>>| {
            let (Some(mut from), said) = (from, said.clone()) else { return };
            kalka_here::thread::spawn(move || {
                let mut some = [0; 2048];
                while let Ok(n) = from.read(&mut some) {
                    let Ok(mut t) = said.lock() else { return };
                    if n == 0 {
                        return;
                    }
                    t.push_str(&String::from_utf8_lossy(&some[..n]));
                    let over = t.len().saturating_sub(TROUBLES);
                    let from = (over..=t.len()).find(|i| t.is_char_boundary(*i)).unwrap_or(0);
                    // A line cut in the middle says nothing.
                    let from = if from == 0 { 0 } else { t[from..].find('\n').map_or(from, |i| from + i + 1) };
                    t.drain(..from);
                }
            });
        };
        hear(child.stdout.take().map(|o| Box::new(o) as _));
        hear(child.stderr.take().map(|o| Box::new(o) as _));
        Ok(Serves { child, said, address: format!("http://127.0.0.1:{port}") })
    }
    pub fn lives(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
    pub fn said(&self) -> String {
        self.said.lock().map(|t| t.trim().to_string()).unwrap_or_default()
    }
    /// What it said before is of no use for what comes.
    pub fn forget(&self) {
        if let Ok(mut t) = self.said.lock() {
            t.clear()
        }
    }
}
impl Drop for Serves {
    /// With all it started.
    fn drop(&mut self) {
        if self.lives() {
            #[cfg(unix)]
            let _ = Command::new("/bin/kill").args(["-KILL", "--", &format!("-{}", self.child.id())]).stdout(Stdio::null()).stderr(Stdio::null()).status();
            #[cfg(windows)]
            let _ = std::os::windows::process::CommandExt::creation_flags(&mut Command::new("taskkill"), 0x0800_0000).args(["/T", "/F", "/PID", &self.child.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_project_leaves_out_for_this_computer_is_found() {
        let at = std::env::temp_dir().join(format!("kalka-lacks-{}", std::process::id()));
        let (top, native) = (at.join("p"), at.join("native"));
        let system = match std::env::consts::OS { "macos" => "darwin", "windows" => "win32", o => o };
        let here = format!("{system}-{}", match std::env::consts::ARCH { "aarch64" => "arm64", "x86_64" => "x64", a => a });
        let put = |n: &str, t: &str| write(&top.join(n), t.as_bytes()).unwrap();
        put("pnpm-workspace.yaml", &format!("packages:\n  - a/*\noverrides:\n  'esbuild@0.25>@esbuild/{here}': '-' # no\n  \"esbuild>@esbuild/{here}-musl\": \"-\"\n  esbuild>@esbuild/other-x1: '-'\n  \"esbuild>--{here}\": '-'\n  react: 19.0.0\n"));
        for v in ["0.9.1", "0.25.2"] {
            put(&format!("node_modules/.pnpm/esbuild@{v}/node_modules/esbuild/package.json"), &format!("{{\"optionalDependencies\":{{\"@esbuild/{here}\":\"{v}\",\"--{here}\":\"1\"}}}}"))
        }
        let name = format!("@esbuild/{here}");
        assert_eq!(lacks(&top, &native), [(name.clone(), "0.25.2".to_string())]);
        write(&native.join("node_modules").join(&name).join("package.json"), b"{\"version\":\"0.25.2\"}").unwrap();
        assert!(lacks(&top, &native).is_empty());
        // One of several projects knows where they all are; a project alone is its own.
        put("a/web/package.json", "{}");
        assert_eq!(super::top(&top.join("a/web")), top);
        write(&at.join("alone/package.json"), b"{}").unwrap();
        assert_eq!(super::top(&at.join("alone")), at.join("alone"));
        std::fs::remove_dir_all(&at).unwrap()
    }
    #[test]
    fn the_copy_follows_the_project_and_keeps_what_waits() {
        let at = std::env::temp_dir().join(format!("kalka-copy-{}", std::process::id()));
        let (a, b) = (at.join("a"), at.join("b"));
        let put = |n: &str, t: &str| write(&a.join(n), t.as_bytes()).unwrap();
        put("src/x.astro", "x");
        put("src/y.astro", "y");
        put("node_modules/astro/p.json", "{}");
        put("node_modules/@s/c/p.json", "{}");
        put("node_modules/.vite/z", "z");
        put("dist/i.html", "no");
        let mut had = Had::new();
        let as_is = |_: &str, b: Vec<u8>| b;
        let ours = |n: &str| n == "src/y.astro";
        assert_eq!(copied(&a, &b, &mut had, &|_| false, &as_is).unwrap().len(), 2);
        assert!(copied(&a, &b, &mut had, &|_| false, &as_is).unwrap().is_empty());
        write(&b.join("src/y.astro"), b"waits").unwrap();
        put("src/y.astro", "theirs");
        put("src/x.astro", "new");
        std::fs::remove_dir_all(a.join("dist")).unwrap();
        assert_eq!(copied(&a, &b, &mut had, &ours, &as_is).unwrap().into_iter().collect::<Vec<_>>(), ["src/x.astro"]);
        assert_eq!(std::fs::read_to_string(b.join("src/y.astro")).unwrap(), "waits");
        for _ in 0..2 {
            linked(&a, &b).unwrap();
            assert!(b.join("node_modules/@s/c/p.json").is_file() && b.join("node_modules/astro/p.json").is_file() && !b.join("node_modules/.vite").exists())
        }
        // What the tool made stays; what was ours goes once nobody waits for it, and is not there.
        write(&b.join("src/list.gen.ts"), b"made").unwrap();
        write(&b.join("src/new.astro"), b"waits").unwrap();
        let both = |n: &str| matches!(n, "src/y.astro" | "src/new.astro");
        assert!(copied(&a, &b, &mut had, &both, &as_is).unwrap().is_empty());
        assert_eq!(copied(&a, &b, &mut had, &ours, &as_is).unwrap().into_iter().collect::<Vec<_>>(), ["src/new.astro"]);
        assert!(b.join("src/list.gen.ts").exists());
        std::fs::remove_file(a.join("src/x.astro")).unwrap();
        assert_eq!(copied(&a, &b, &mut had, &ours, &as_is).unwrap().len(), 1);
        assert!(!b.join("src/x.astro").exists() && a.join("node_modules/astro/p.json").is_file());
        std::fs::remove_dir_all(at).unwrap()
    }
    /// A site with its own database, as those made with EmDash, writes in the one of the copy: never in the person's.
    #[test]
    fn a_database_is_never_shared_nor_put_under_a_site_that_runs() {
        let at = std::env::temp_dir().join(format!("kalka-base-{}", std::process::id()));
        let (a, b) = (at.join("a"), at.join("b"));
        let big = vec![b'x'; HEAVY as usize + 1];
        for n in ["data.db", "film.mp4", "list.json"] {
            write(&a.join(n), &big).unwrap()
        }
        write(&a.join("data.db-wal"), b"last").unwrap();
        write(&a.join("data.db-shm"), b"who").unwrap();
        let go = |had: &mut Had| copied(&a, &b, had, &|_| false, &|_, b| b).unwrap();
        let mut had = Had::new();
        go(&mut had);
        assert!(b.join("data.db-wal").exists() && !b.join("data.db-shm").exists());
        // The site writes in them, in place.
        let ours = |n: &str| std::fs::OpenOptions::new().write(true).open(b.join(n)).unwrap().write_all(b"ours").unwrap();
        ours("data.db");
        ours("list.json");
        assert!(std::fs::read(a.join("data.db")).unwrap() == big && std::fs::read(a.join("list.json")).unwrap() == big);
        // The person's own site runs too, and leaves nothing there.
        write(&a.join("data.db"), b"theirs").unwrap();
        std::fs::remove_file(a.join("data.db-wal")).unwrap();
        go(&mut had);
        assert!(std::fs::read(b.join("data.db")).unwrap().starts_with(b"ours") && b.join("data.db-wal").exists());
        // Opened again another day, it is as theirs.
        go(&mut Had::new());
        assert_eq!(std::fs::read(b.join("data.db")).unwrap(), b"theirs");
        assert!(!b.join("data.db-wal").exists());
        std::fs::remove_dir_all(at).unwrap()
    }
}
