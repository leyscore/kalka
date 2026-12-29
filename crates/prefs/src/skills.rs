// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Skills: instructions a person calls in the chat with a slash. Kalka comes with some, and the person
//! writes their own.
use crate::kept::{Kept, kept};
use crate::prefs::Prefs;
use serde_json::{Map, Value};

kept! {
    pub struct OwnSkill {
        /// As [`slug`] writes it.
        pub name: String = String::new(),
        pub text: String = String::new(),
    }
}

/// A skill the app comes with.
pub struct Ours {
    pub name: &'static str,
    pub about: &'static str,
    /// Those it relies on.
    uses: &'static [&'static str],
    text: &'static str,
}
macro_rules! ours {
    ($($name:literal $about:literal $uses:expr;)*) => {
        &[$(Ours { name: $name, about: $about, uses: &$uses, text: include_str!(concat!("../skills/", $name, ".md")) },)*]
    };
}
pub const OURS: &[Ours] = ours! {
    "direction" "Chooses a look, and says why." ["anti-slop"];
    "design-system" "Variables and styles every screen shares." ["direction", "anti-slop"];
    "landing-page" "One page that makes people want the thing." ["anti-slop", "copy"];
    "copy" "Words people understand at once." [];
    "critique" "An honest review, the worst first." ["anti-slop"];
    "responsive" "The same screen, on a tablet and a phone." [];
    "polish" "The last hour of work, detail by detail." ["anti-slop"];
    "anti-slop" "What gives a machine’s work away, and what to do instead." [];
};

/// A skill the chat offers.
#[derive(Clone, PartialEq, Debug)]
pub struct Skill {
    pub name: String,
    pub text: String,
    /// The names of those to give the agent with it.
    pub uses: Vec<String>,
}
impl Skill {
    /// Reads one a person wrote. A line such as `Uses: /copy, /polish` names those that go with it.
    pub fn read(name: &str, text: &str) -> Skill {
        let line = text.lines().find(|l| l.starts_with("Uses:"));
        let uses = line.map(|l| l[5..].split(',').map(|n| n.trim().trim_start_matches('/')).filter(|n| !n.is_empty()).map(String::from).collect()).unwrap_or_default();
        let rest: Vec<&str> = text.lines().filter(|l| Some(*l) != line).collect();
        Skill { name: name.into(), text: rest.join("\n").trim().into(), uses }
    }
}

impl Prefs {
    /// The skills on offer in every document: Kalka's that are on, then the person's. One of theirs takes
    /// the place of Kalka's of the same name.
    pub fn skills(&self) -> Vec<Skill> {
        let on = |o: &&Ours| !self.skills_off.iter().any(|n| n == o.name) && !self.own_skills.iter().any(|s| s.name == o.name);
        let ours = OURS.iter().filter(on).map(|o| Skill { name: o.name.into(), text: o.text.trim().into(), uses: o.uses.iter().map(|u| u.to_string()).collect() });
        ours.chain(self.own_skills.iter().map(|s| Skill::read(&s.name, &s.text))).collect()
    }
}

/// A name as it is typed after the slash: small letters and digits, with hyphens between the words.
pub fn slug(name: &str) -> String {
    let words = name.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty());
    words.map(str::to_lowercase).collect::<Vec<_>>().join("-")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_what_one_types_after_a_slash() {
        assert_eq!(slug("  Pricing page, v2! "), "pricing-page-v2");
        assert_eq!(slug("Page d’accueil été"), "page-d-accueil-été");
        assert_eq!(slug(" /// "), "");
        assert!(OURS.iter().all(|o| slug(o.name) == o.name));
    }

    #[test]
    fn one_of_the_person_takes_the_place_of_ours() {
        let mut p = Prefs::default();
        assert_eq!(p.skills().len(), OURS.len());
        // What a skill relies on is there, and no text is empty.
        for s in p.skills() {
            assert!(s.text.len() > 500 && s.uses.iter().all(|u| OURS.iter().any(|o| o.name == u)), "{}", s.name)
        }
        p.skills_off = vec!["polish".into(), "copy".into()];
        p.own_skills = vec![OwnSkill { name: "copy".into(), text: "Write short.\nUses: /anti-slop, polish\nNever shout.".into() }];
        let all = p.skills();
        assert_eq!(all.len(), OURS.len() - 1);
        let mine = Skill { name: "copy".into(), text: "Write short.\nNever shout.".into(), uses: vec!["anti-slop".into(), "polish".into()] };
        assert_eq!(all.last(), Some(&mine));
        assert!(!all.iter().any(|s| s.name == "polish"))
    }
}
