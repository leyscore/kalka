// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The MCP servers a person gives their agents: libraries of references, and any other.
use crate::kept::{Kept, kept, words};
use crate::prefs::Prefs;
use serde_json::{Map, Value};

words! {
    /// How a server knows who asks.
    pub enum Auth {
        /// It does not.
        None = "none",
        Token = "token",
        /// By the variables its program is started with.
        Env = "env",
        /// By a sign-in in the browser.
        Browser = "browser",
    }
}
kept! {
    pub struct Link {
        pub id: String = String::new(),
        pub name: String = String::new(),
        /// One of the two: a server of the web, or the command that starts one here.
        pub url: String = String::new(),
        pub command: String = String::new(),
        pub on: bool = true,
        pub auth: Auth = Auth::None,
    }
}

/// A service which Kalka knows, and offers to connect in a click.
pub struct Library {
    pub name: &'static str,
    pub url: &'static str,
    pub about: &'static str,
    /// It asks for an account, and a paid one.
    pub paid: bool,
    pub auth: Auth,
}
/// The first is the one agents look in first when the person said nothing.
pub const LIBRARIES: &[Library] = &[
    Library { name: "Inspo", url: "https://inspomcp.dev/api/mcp", about: "A gallery of fine websites", paid: false, auth: Auth::None },
    Library { name: "Mobbin", url: "https://api.mobbin.com/mcp", about: "The screens of known apps, step by step", paid: true, auth: Auth::Browser },
    Library { name: "Refero", url: "https://api.refero.design/mcp", about: "Pages and product screens, by theme", paid: true, auth: Auth::Browser },
];

/// The tools people build their site with that let Kalka in by a sign-in. Agents then have them too.
pub const BUILDERS: &[Library] = &[
    Library { name: "Webflow", url: "https://mcp.webflow.com/mcp", about: "The lists of your site: products, articles, projects", paid: false, auth: Auth::Browser },
    Library { name: "Lovable", url: "https://mcp.lovable.dev", about: "Your agent works on your projects, with your credits", paid: false, auth: Auth::Browser },
    Library { name: "v0", url: "https://v0.app/api/mcp", about: "Your agent works on your projects, with your credits", paid: false, auth: Auth::Browser },
];

/// Where people keep what a design is made of. Each says in its own documentation that any MCP client may call it;
/// Figma's does not, and is left out.
pub const TOOLS: &[Library] = &[
    Library { name: "Notion", url: "https://mcp.notion.com/mcp", about: "Your pages, your notes and your databases", paid: false, auth: Auth::Browser },
    Library { name: "Airtable", url: "https://mcp.airtable.com/mcp", about: "Your tables and what is in them", paid: false, auth: Auth::Browser },
    Library { name: "Linear", url: "https://mcp.linear.app/mcp", about: "Your tasks and your projects", paid: false, auth: Auth::Browser },
    Library { name: "Sanity", url: "https://mcp.sanity.io", about: "The contents of your site", paid: false, auth: Auth::Browser },
    Library { name: "Contentful", url: "https://mcp.contentful.com/mcp", about: "The contents of your site", paid: false, auth: Auth::Browser },
    Library { name: "Storyblok", url: "https://mcp.labs.storyblok.com/mcp", about: "The contents of your site", paid: false, auth: Auth::Token },
];

words! {
    pub enum ShopKind {
        Shopify = "shopify",
        /// A WordPress with WooCommerce.
        Woo = "woocommerce",
    }
}
kept! {
    /// A shop whose public pages give its products: there is no key to keep.
    pub struct Shop {
        /// `https://` and its name, with the folder it is in if there is one.
        pub url: String = String::new(),
        pub kind: ShopKind = ShopKind::Shopify,
    }
}
impl Shop {
    /// As a person says it.
    pub fn name(&self) -> &str {
        self.url.split_once("://").map_or(&*self.url, |u| u.1).trim_start_matches("www.")
    }
}

kept! {
    /// A site the person changes from Kalka. What opens it is in the system's store, never here.
    pub struct Website {
        pub id: String = String::new(),
        /// What it is made with: `wordpress`, `shopify`, `webflow`, `wix`, `squarespace`, `storyblok`, `contentful`,
        /// `sanity`, `github` or `folder`.
        pub tool: String = String::new(),
        pub name: String = String::new(),
        /// As visitors know it.
        pub address: String = String::new(),
        /// Where Kalka is let in: an address, or a folder of the computer.
        pub door: String = String::new(),
        /// Which one, when the door leads to several.
        pub place: String = String::new(),
    }
}
impl Website {
    /// The way in, as a server one signs in to.
    pub fn link(&self) -> Link {
        Link { id: format!("site-{}", self.id), name: self.name.clone(), url: self.door.clone(), auth: Auth::Browser, ..Link::default() }
    }
}

impl Link {
    /// What its key is kept under in the system's store.
    pub fn key_name(&self) -> String {
        format!("link-{}", self.id)
    }
    /// The library it leads to, if it is one.
    pub fn library(&self) -> Option<&'static Library> {
        self.one_of(LIBRARIES)
    }
    /// The tool it leads to, if people build sites with it.
    pub fn builder(&self) -> Option<&'static Library> {
        self.one_of(BUILDERS)
    }
    /// The tool it leads to, if people keep their contents or their work in it.
    pub fn tool(&self) -> Option<&'static Library> {
        self.one_of(TOOLS)
    }
    fn one_of(&self, all: &'static [Library]) -> Option<&'static Library> {
        let bare = |a: &str| a.trim_end_matches('/').to_ascii_lowercase();
        all.iter().find(|l| bare(l.url) == bare(&self.url))
    }
}
impl Prefs {
    /// Whether it can be called: it asks for no key, or its key is there.
    pub fn link_works(&self, l: &Link) -> bool {
        l.auth == Auth::None || self.keys.contains(&l.key_name())
    }
    /// The servers agents have now, the library to look in first before the others.
    pub fn links_on(&self) -> Vec<&Link> {
        let mut all: Vec<&Link> = self.links.iter().filter(|l| l.on && self.link_works(l)).collect();
        all.sort_by_key(|l| match l.library() {
            Some(b) if b.name == self.first_library => 0,
            Some(b) => 1 + LIBRARIES.iter().position(|o| o.name == b.name).unwrap_or(0),
            None => usize::MAX,
        });
        all
    }
}

/// The address of a server Kalka may call. Keys travel with each request, so only this computer is reached
/// without encryption.
pub fn link_address(typed: &str) -> Option<String> {
    let s = typed.trim();
    let (kind, rest) = s.split_once("://")?;
    let host = rest.split(['/', '?', '#']).next()?;
    let name = if host.starts_with('[') { host.split_inclusive(']').next()? } else { host.split(':').next()? };
    let here = ["localhost", "127.0.0.1", "[::1]"].contains(&name.to_ascii_lowercase().as_str());
    let plain = !name.is_empty() && !host.contains('@') && !s.contains(|c: char| c.is_whitespace() || c.is_control() || matches!(c, '"' | '\\'));
    let safe = kind.eq_ignore_ascii_case("https") || here && kind.eq_ignore_ascii_case("http");
    (plain && safe && s.len() <= 2048).then(|| s.into())
}

/// A command in words, as a shell cuts plain ones: quotes keep spaces, a backslash keeps the sign after it,
/// and nothing is expanded. In single quotes, and before a letter, a backslash is itself: `C:\Tools`.
pub fn command_words(text: &str) -> Option<Vec<String>> {
    let (mut all, mut word, mut quote) = (Vec::new(), None::<String>, None);
    let mut signs = text.trim().chars().peekable();
    while let Some(c) = signs.next() {
        match (c, quote) {
            (c, Some(q)) if c == q => quote = None,
            ('\\', q) if q != Some('\'') && signs.peek().is_some_and(|n| n.is_whitespace() || matches!(n, '"' | '\'' | '\\')) => {
                word.get_or_insert_default().extend(signs.next())
            }
            ('"' | '\'', None) => {
                quote = Some(c);
                word.get_or_insert_default();
            }
            (c, None) if c.is_whitespace() => all.extend(word.take()),
            (c, _) => word.get_or_insert_default().push(c),
        }
    }
    all.extend(word);
    (quote.is_none() && all.first().is_some_and(|w| !w.is_empty())).then_some(all)
}

/// The variables of a program, one `KEY=value` a line as a README gives them. `None` when a line is not one.
pub fn variables_of(text: &str) -> Option<Vec<(String, String)>> {
    let one = |l: &str| {
        let (name, value) = l.split_once('=')?;
        let name = name.trim().trim_start_matches("export ").trim();
        let good = !name.is_empty() && !name.starts_with(|c: char| c.is_ascii_digit()) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        let value = value.trim();
        let bare = ['"', '\''].into_iter().find_map(|q| value.strip_prefix(q)?.strip_suffix(q)).unwrap_or(value);
        good.then(|| (name.into(), bare.into()))
    };
    text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')).map(one).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_only_go_where_it_is_safe() {
        for a in ["https://a.b/mcp", " https://a.b:8443/mcp?x=1 ", "http://localhost:3000/mcp", "http://127.0.0.1/", "http://[::1]:80/mcp"] {
            assert_eq!(link_address(a).as_deref(), Some(a.trim()))
        }
        for a in ["", "a.b/mcp", "http://a.b/", "http://localhost.evil.com/", "https://me:pw@a.b/", "https://", "ftp://a.b/", "https://a b/", "file:///etc"] {
            assert_eq!(link_address(a), None, "{a}")
        }
    }
    #[test]
    fn a_command_is_cut_as_a_shell_does() {
        let of = |s: &str| command_words(s).map(|w| w.join("|"));
        assert_eq!(of("  npx -y  @notionhq/notion-mcp-server ").as_deref(), Some("npx|-y|@notionhq/notion-mcp-server"));
        assert_eq!(of(r#"a "b c" 'd "e' f\ g "" "#).as_deref(), Some("a|b c|d \"e|f g|"));
        assert_eq!(of(r#""C:\Program Files\node.exe" C:\Tools\x.js"#).as_deref(), Some(r"C:\Program Files\node.exe|C:\Tools\x.js"));
        assert_eq!((of("a 'b"), of(""), of("'' a")), (None, None, None))
    }
    #[test]
    fn variables_are_read_as_a_readme_gives_them() {
        let v = variables_of("# keys\nexport A_1=\"x y\"\n\nB=c=d\nC=\n").unwrap();
        assert_eq!(v, [("A_1", "x y"), ("B", "c=d"), ("C", "")].map(|(a, b)| (a.to_string(), b.to_string())));
        assert!(["nothing", "1A=b", "A B=c", "=x"].iter().all(|t| variables_of(t).is_none()))
    }
    #[test]
    fn agents_have_what_is_on_and_works() {
        let link = |id: &str, url: &str, auth| Link { id: id.into(), url: url.into(), auth, ..Link::default() };
        let mut p = Prefs { links: vec![link("1", "https://a.b/", Auth::None), link("2", "https://API.refero.design/mcp/", Auth::Browser), link("3", LIBRARIES[0].url, Auth::None)], ..Prefs::default() };
        let ids = |p: &Prefs| p.links_on().iter().map(|l| l.id.clone()).collect::<String>();
        assert_eq!(ids(&p), "31");
        p.keys.push("link-2".into());
        assert_eq!(ids(&p), "321");
        p.first_library = "Refero".into();
        assert_eq!(ids(&p), "231");
        p.links[1].on = false;
        assert_eq!(ids(&p), "31");
    }
}
