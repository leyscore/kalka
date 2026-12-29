// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the makers of a version run.
//!
//! ```text
//! kalka-seal key <file>                              a key to seal with, once; what it prints goes in release.pub
//! kalka-seal pack <folder> <package.zip>             an app, or a folder of programs, as a package
//! kalka-seal word <key file> <version> <address> <package>…   what tells the apps, on the output
//! kalka-seal check <release.pub> <word> <package>…   whether the apps will take them, before they are given
//! ```
//! A package is named after its kind of computer: `kalka-mac-arm64.zip`, `kalka-windows-x64.zip`, `kalka-linux-x64.zip`. An
//! `.AppImage` is one as it is, by any name.
//! `<address>` is the folder of the web they are put in.
use serde_json::{Map, json};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::Path;

type Done = Result<(), Box<dyn std::error::Error>>;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let done = match args[..] {
        ["key", file] => key(file),
        ["pack", folder, to] => pack(Path::new(folder), to),
        ["word", key, version, address, ref packages @ ..] if !packages.is_empty() => word(key, version, address, packages),
        ["check", open, word, ref packages @ ..] if !packages.is_empty() => check(open, word, packages),
        _ => Err("kalka-seal key <file> | pack <folder> <package.zip> | word <key file> <version> <address> <package>… | check <release.pub> <word> <package>…".into()),
    };
    if let Err(e) = done {
        eprintln!("{e}");
        std::process::exit(1)
    }
}

fn key(file: &str) -> Done {
    let (own, open) = kalka_renew::new_key().ok_or("no key could be made")?;
    let mut o = std::fs::File::options();
    // Never over one that is there: the apps given to people know no other.
    o.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(file)?.write_all(own.as_bytes())?;
    println!("{open}");
    Ok(())
}

fn pack(folder: &Path, to: &str) -> Done {
    let mut w = kalka_files::Writer::new(std::io::BufWriter::new(std::fs::File::create(to)?));
    let top = folder.file_name().and_then(|n| n.to_str()).ok_or("the folder has no name")?;
    let mut left = vec![(folder.to_path_buf(), top.to_string())];
    while let Some((at, name)) = left.pop() {
        for e in std::fs::read_dir(&at)? {
            let e = e?;
            let name = format!("{name}/{}", e.file_name().to_str().ok_or("a name is not text")?);
            match e.file_type()? {
                k if k.is_dir() => left.push((e.path(), name)),
                k if k.is_file() => w.add(&name, &std::fs::read(e.path())?)?,
                _ => return Err(format!("{name} is a link: a package has none").into()),
            }
        }
    }
    w.end()?.0.flush()?;
    Ok(())
}

/// Its name, the kind of computer a package is for, its size and its sum.
fn told(package: &str) -> Result<(&str, &str, u64, String), Box<dyn std::error::Error>> {
    let name = Path::new(package).file_name().and_then(|n| n.to_str()).ok_or("a package has no name")?;
    let kind = if name.ends_with(".AppImage") { Some("linux-x64-image") } else { name.strip_prefix("kalka-").and_then(|n| n.strip_suffix(".zip")) }.ok_or("a package is named kalka-<system>-<chip>.zip")?;
    let b = std::fs::read(package)?;
    Ok((name, kind, b.len() as u64, Sha256::digest(&b).iter().map(|b| format!("{b:02x}")).collect()))
}

fn word(key: &str, version: &str, address: &str, packages: &[&str]) -> Done {
    let mut all = Map::new();
    for p in packages {
        let (name, kind, size, sum) = told(p)?;
        all.insert(kind.into(), json!({ "url": format!("{}/{name}", address.trim_end_matches('/')), "size": size, "sha256": sum }));
    }
    if !kalka_renew::is_newer(version, "0.0.0") {
        return Err("a version is 1.2.3".into());
    }
    let own = std::fs::read_to_string(key)?;
    let word = kalka_renew::seal(&json!({ "version": version, "packages": all }), &own).ok_or("this is not a key")?;
    std::io::stdout().write_all(&word)?;
    Ok(())
}

fn check(open: &str, word: &str, packages: &[&str]) -> Done {
    let word = kalka_renew::Word::open(&std::fs::read(word)?, &std::fs::read_to_string(open)?).ok_or("this was not sealed with the key the apps know")?;
    for p in packages {
        let (_, kind, size, sum) = told(p)?;
        let said = word.of(kind).package.ok_or_else(|| format!("nothing is said of {kind}"))?;
        if (said.size, said.sum) != (size, sum) {
            return Err(format!("{p} is not the one that was sealed").into());
        }
        println!("{} {kind}: {}", word.version, said.url)
    }
    Ok(())
}
