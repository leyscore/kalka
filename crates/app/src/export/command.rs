// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! `kalka export Shop.kalka -f astro`: the same exports without a window, for scripts and agents.
use super::{excerpt, frames, work};
use kalka_export::site::Target;
use kalka_export::{File, PANEL, Setting, archive_of, safe_name};
use kalka_files::write_file;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const HELP: &str = "kalka export <document> -f <format> [-o <file or folder>] [--page <name>] [--frame <name>]

A website, from the large frames of a page:  {sites}
A file, from each frame:                     {files}
The whole document, for Kalka or Figma:      kalka, fig

-o  where it goes; a website is a folder, or an archive when the name ends with .zip
";
const WHOLE: [&str; 2] = ["kalka", "fig"];
fn help() -> String {
    let all = |v: Vec<&str>| v.join(", ");
    HELP.replace("{sites}", &all(Target::ALL.iter().map(|t| t.id()).collect())).replace("{files}", &all(PANEL.iter().map(|f| f.id()).collect()))
}

/// What the command line asks for.
#[derive(Default, Debug, PartialEq)]
struct Asked {
    document: String,
    format: String,
    out: Option<PathBuf>,
    page: Option<String>,
    frame: Option<String>,
}
fn asked(args: &[String]) -> Result<Asked, String> {
    let mut a = Asked::default();
    let mut all = args.iter();
    while let Some(x) = all.next() {
        let mut next = || all.next().cloned().ok_or(format!("{x} needs a value."));
        match x.as_str() {
            "-f" | "--format" => a.format = next()?.to_lowercase(),
            "-o" | "--output" => a.out = Some(next()?.into()),
            "--page" => a.page = Some(next()?),
            "--frame" => a.frame = Some(next()?),
            o if o.starts_with('-') => return Err(format!("There is no option {o}.")),
            _ if a.document.is_empty() => a.document = x.clone(),
            _ => return Err(format!("One document at a time: {x} is one too many.")),
        }
    }
    if a.document.is_empty() || a.format.is_empty() { Err(help()) } else { Ok(a) }
}

/// Does it, and says where it went.
pub fn run(args: &[String]) -> Result<String, String> {
    if args.is_empty() || args.iter().any(|a| a == "-h" || a == "--help") {
        return Ok(help().trim_end().into());
    }
    asked(args).and_then(done)
}
fn done(a: Asked) -> Result<String, String> {
    let (d, folder, added) = crate::files::any_file(Path::new(&a.document)).map_err(|e| e.0)?;
    if WHOLE.contains(&a.format.as_str()) {
        let out = a.out.unwrap_or_else(|| format!("{}.{}", safe_name(&d.name), a.format).into());
        if a.format == "kalka" && kalka_here::exists(&out) {
            return Err(format!("{} is there already.", out.display()));
        }
        crate::command_line::write(&d, &folder, &added, &out)?;
        return Ok(out.display().to_string());
    }
    let files = Arc::new(crate::files::Files::new(Some(folder), added));
    let load: kalka_canvas::Load = Arc::new(move |f| files.data(f));
    let page = match &a.page {
        Some(n) => Some(d.pages().iter().position(|p| p.name.eq_ignore_ascii_case(n)).ok_or(format!("There is no page “{n}” in this document."))?),
        None => None,
    };
    let site = Target::ALL.iter().find(|t| t.id() == a.format);
    let named = |i: &kalka_doc::Id| a.frame.as_ref().is_none_or(|n| d.layer_name(*i).eq_ignore_ascii_case(n));
    let mut ids: Vec<_> = frames(&d).filter(|i| page.is_none_or(|p| d.page_of(*i) == Some(p))).collect();
    if site.is_some() {
        // Pages of a site are together: those of the first page that has any.
        let first = ids.first().and_then(|i| d.page_of(*i));
        ids.retain(|i| d.page_of(*i) == first);
        ids.retain(|i| kalka_widths::first_screen(&d, *i).is_some_and(|f| named(&f)))
    } else {
        ids.retain(named)
    }
    const NOTHING: &str = "There is nothing to export.";
    let name = d.name.clone();
    if let Some(to) = site {
        let files = work::Site::of(&d, &ids, &name).ok_or(NOTHING)?.make(load, *to).map_err(|e| e.0)?.0;
        let out = a.out.unwrap_or_else(|| format!("{}-{}", safe_name(&name), to.id()).into());
        return put(files, &out, &name);
    }
    let format = *PANEL.iter().find(|f| f.id() == a.format).ok_or_else(|| format!("There is no format {}.\n\n{}", a.format, help()))?;
    let part = excerpt(&d, &ids).ok_or(NOTHING)?;
    let sets = ids.iter().map(|i| work::Set { count: 1, name: d.layer_name(*i), files: vec![Setting::of(format)], film: None }).collect();
    let f = work::make(work::Order { part, sets, load, embed: true, archive: name, progress: Default::default() }).map_err(|e| e.0)?;
    let out = a.out.unwrap_or_else(|| f.path.clone().into());
    write_file(&out, &f.bytes).map_err(|e| e.0)?;
    Ok(out.display().to_string())
}
/// Writes a site in a folder of its own, or in an archive.
fn put(files: Vec<File>, out: &Path, name: &str) -> Result<String, String> {
    if out.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) {
        let f = archive_of(&files, name).ok_or("There is nothing to export.")?;
        write_file(out, &f.bytes).map_err(|e| e.0)?;
        return Ok(out.display().to_string());
    }
    // What someone changed in the site since is theirs.
    if kalka_here::fs::read_dir(out).is_ok_and(|mut d| d.next().is_some()) {
        return Err(format!("{} is there already, and is not empty.", out.display()));
    }
    for f in &files {
        let to = out.join(&f.path);
        to.parent().map_or(Ok(()), kalka_here::fs::create_dir_all).map_err(|e| e.to_string())?;
        write_file(&to, &f.bytes).map_err(|e| e.0)?
    }
    Ok(out.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_document_becomes_a_site() {
        let dir = std::env::temp_dir().join(format!("kalka-export-{}", kalka_here::run_number()));
        kalka_here::fs::create_dir_all(dir.join("Shop.kalka/pages")).unwrap();
        kalka_here::fs::write(dir.join("Shop.kalka/project.json"), r#"{"version":1}"#).unwrap();
        kalka_here::fs::write(dir.join("Shop.kalka/pages/a.html"), r#"<html><body><div data-kalka-name="Home" style="width: 900px; height: 700px"><p>Hello</p></div></body></html>"#).unwrap();
        let word = |s: &str| s.to_string();
        let at = |p: &str| dir.join(p).display().to_string();
        let args = [at("Shop.kalka"), word("-f"), word("astro"), word("-o"), at("site")];
        run(&args).unwrap();
        assert!(kalka_here::fs::read_to_string(dir.join("site/src/pages/index.astro")).unwrap().contains("<p>Hello</p>"));
        // Not over what is there.
        assert!(run(&args).unwrap_err().contains("not empty"));
        kalka_here::fs::remove_dir_all(&dir).unwrap()
    }
    #[test]
    fn what_is_missing_is_said() {
        assert!(asked(&["a.kalka".into()]).unwrap_err().contains("astro"));
        assert_eq!(asked(&["-f".into()]).unwrap_err(), "-f needs a value.")
    }
}
