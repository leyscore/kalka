// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Every setting, once: its name, its type and its usual value. Adding one is adding a line here. A name
//! never changes once an app that has it was given to people.
use crate::kept::{Kept, kept, words};
use crate::links::{Link, Shop, Website};
use crate::models::Served;
use crate::skills::OwnSkill;
use serde_json::{Map, Value};

words! {
    pub enum Theme { Dark = "dark", Light = "light", Auto = "auto", }
}
words! {
    pub enum Animations { System = "system", Off = "off", }
}
words! {
    /// The layers shown as lines.
    pub enum Outline { None = "none", All = "all", Selection = "selection", }
}
words! {
    /// The design as an export of this scale has it, pixel by pixel.
    pub enum Preview { Off = "off", One = "1x", Two = "2x", }
}

words! {
    /// The side of the canvas the tools are on.
    pub enum Edge { Bottom = "bottom", Top = "top", Left = "left", Right = "right", }
}
words! {
    /// A side panel in its column, as a card over the canvas, or out of sight.
    pub enum Stand { Docked = "docked", Floating = "floating", Hidden = "hidden", }
}
kept! {
    /// Where a floating panel is: `x` from its own side of the editor, `y` from the top.
    pub struct Card {
        pub x: f32 = 12.0,
        pub y: f32 = 12.0,
        pub w: f32 = 272.0,
        pub h: f32 = 560.0,
    }
}
words! {
    /// What an agent does without asking.
    pub enum Access {
        /// Draws freely, asks before it touches the person's files.
        Ask = "ask",
        /// Changes nothing.
        Look = "look",
        /// Asks only for what looks risky.
        Auto = "auto",
        /// Never asks.
        Full = "full",
    }
}
words! {
    pub enum Web { Ask = "ask", Off = "off", On = "on", }
}
words! {
    /// What the chat shows of the reasoning of an agent.
    pub enum Reasoning { Folded = "folded", WhileThinking = "thinking", Open = "open", }
}
words! {
    /// The picture kept beside each change of an agent: 480 points wide, none, 240 or 960.
    pub enum Pictures { Medium = "medium", Off = "off", Small = "small", Large = "large", }
}
words! {
    /// The place of the AI in the editor.
    pub enum WithAi {
        /// A document opens on its layers.
        Balanced = "balanced",
        /// Nothing of the AI is shown.
        Without = "without",
        /// A document opens on the chat.
        First = "first",
    }
}

words! {
    /// What has an automatic agent begin.
    pub enum When { Ready = "ready", Daily = "daily", Asked = "request", }
}
words! {
    /// How the last work of a daily agent went. One that began and is not at work was cut short.
    pub enum Fate { None = "none", Began = "began", Done = "done", Failed = "failed", }
}
words! {
    /// The web for an automatic agent: what the chat may, or its own.
    pub enum OwnWeb { Chat = "chat", Off = "off", On = "on", }
}
kept! {
    /// An agent the person set up once for work that comes back. It is theirs, on this computer.
    pub struct Automatic {
        pub id: String = String::new(),
        pub name: String = String::new(),
        pub when: When = When::Ready,
        /// It works in frames of its own; otherwise it leaves notes and changes nothing.
        pub draws: bool = false,
        /// Empty for the one of the chat.
        pub model: String = String::new(),
        pub web: OwnWeb = OwnWeb::Chat,
        pub task: String = String::new(),
        /// Of a daily one: the minute of the day it begins at, on the person's clock, and its days, Monday being the
        /// first bit.
        pub at: i64 = 480,
        pub days: i64 = 127,
        /// The document it works in; empty for one of its own, which is at `own` once it is made.
        pub place: String = String::new(),
        pub own: String = String::new(),
        /// What was planned until then is done with, in seconds.
        pub begun: i64 = 0,
        /// Its last work: when it ended, what it said, the frames it made, and whether the person looked.
        pub ended: i64 = 0,
        pub fate: Fate = Fate::None,
        pub said: String = String::new(),
        pub boards: Vec<String> = vec![],
        pub seen: bool = true,
    }
}

kept! {
    /// A document that was opened.
    pub struct Recent {
        pub path: String = String::new(),
        /// When it was last on screen, in seconds.
        pub at: i64 = 0,
    }
}

kept! {
    /// A phone the person said yes to.
    pub struct Phone {
        pub id: String = String::new(),
        pub name: String = String::new(),
        /// When it was let in, in seconds.
        pub at: i64 = 0,
    }
}

kept! {
    /// The Kalka server the person signs in to, and who they are there. It stays once their session ended,
    /// for them to sign in again; the session itself is in the system's store.
    pub struct Account {
        /// Empty without a server.
        pub url: String = String::new(),
        pub server: String = String::new(),
        pub id: String = String::new(),
        pub name: String = String::new(),
        pub email: String = String::new(),
        /// `admin`, `editor` or `viewer`.
        pub role: String = String::new(),
    }
}
impl Account {
    /// What its session is kept under: it never goes to another server than its own.
    pub fn key_name(&self) -> String {
        format!("kalka-server-{}", self.url)
    }
}

kept! {
    /// A document of a Kalka server that was opened: the app works on a copy it keeps in its folder.
    pub struct Copied {
        /// Where the copy is, the server, and the document there.
        pub path: String = String::new(),
        pub url: String = String::new(),
        pub id: String = String::new(),
        /// The time of the server's file the copy was last the same as, in its own milliseconds.
        pub saved: i64 = 0,
        /// The copy has what the server has not.
        pub waits: bool = false,
        /// The page the document's public link shows, while the link follows what is done to it.
        pub follows: String = String::new(),
        /// The document has a public link, as far as this computer knows.
        pub public: bool = false,
        /// The person was told of the comments made until then, in milliseconds since 1970. 0 before the first time.
        pub told: i64 = 0,
    }
}

kept! {
    pub struct Prefs {
        // ---- how the app looks
        pub theme: Theme = Theme::Dark,
        /// The interface's language, `fr`; empty for the computer's.
        pub language: String = String::new(),
        pub animations: Animations = Animations::System,
        /// The left column of Home and of the settings shows only its icons.
        pub folded: bool = false,
        /// Home lists the documents as rows, not as folders.
        pub home_rows: bool = false,
        /// How high the list of pages is, over the layers.
        pub pages_height: f32 = 184.0,
        /// The assets are a list of names rather than pictures.
        pub assets_list: bool = false,
        /// The libraries shown before the others.
        pub libraries_first: Vec<String> = vec![],

        // ---- where things are around the canvas
        pub tools: Edge = Edge::Bottom,
        pub left: Stand = Stand::Docked,
        pub right: Stand = Stand::Docked,
        pub left_card: Card = Card::default(),
        pub right_card: Card = Card::default(),
        /// How wide the columns are, in hundredths of the editor beside the rail.
        pub left_share: f32 = 22.0,
        pub right_share: f32 = 21.0,
        /// The panels of the rail in the order the person gave them, and those they took out of it. One in
        /// neither came with a later version: it has its usual place.
        pub rail: Vec<String> = vec![],
        pub rail_off: Vec<String> = vec![],
        /// The canvas over the whole window, the rest in islands on it.
        pub wide: bool = false,

        // ---- the person
        /// Empty until they say it: they then go by a name made from `seed`.
        pub name: String = String::new(),
        /// What their creature is drawn from.
        pub seed: String = String::new(),
        /// Their colour, among those of `person.rs`.
        pub color: u32 = 0,
        pub account: Account = Account::default(),
        /// They answered the first questions, or passed them; they saw the tour of the editor, or left it.
        pub welcomed: bool = false,
        pub toured: bool = false,
        /// What they said they do, how many they are, and how they heard of Kalka, by the names in
        /// `welcome/questions.rs`; empty when they did not say. It stays on this computer.
        pub job: String = String::new(),
        pub team_size: String = String::new(),
        pub heard_from: String = String::new(),

        // ---- drawing
        /// A point of a path lines up with the others.
        pub snap_points: bool = true,
        pub snap_objects: bool = true,
        pub snap_pixels: bool = true,
        pub keep_tool: bool = false,
        /// A copy takes the next number.
        pub number_copies: bool = false,
        /// How far an arrow key goes, alone and with Shift.
        pub nudge: f32 = 1.0,
        pub big_nudge: f32 = 10.0,
        /// The canvas takes the background each page saves.
        pub page_background: bool = false,
        /// What the Code panel writes: `jsx`, `tailwind` or `html`.
        pub code: String = String::new(),
        /// Copies of what is not saved are kept, for after a crash.
        pub keep_unsaved: bool = true,

        // ---- services
        /// The services whose key is in the system's store. The keys themselves are never here.
        pub keys: Vec<String> = vec![],
        /// Those of the former Kalka were taken, or the person does not want them.
        pub former_keys_done: bool = false,
        /// Its conversations and its libraries were brought here, or the person does not want them.
        pub former_work_done: bool = false,
        /// What draws an image, an SVG, and turns an image into vectors; empty for the usual one.
        pub draw_image: String = String::new(),
        pub draw_svg: String = String::new(),
        pub draw_vector: String = String::new(),
        /// The agent shows photos when it asks about the look of a design.
        pub pictures_in_questions: bool = true,

        // ---- models
        /// Those the person connected with a key, or on a server of theirs.
        pub served: Vec<Served> = vec![],
        /// Who does what: `claude:opus` and `codex:` for a program of this computer, with nothing after
        /// the colon for the model it is set to, or `key:` and the `id` of a `Served`. Empty for the first
        /// one there is.
        pub design_model: String = String::new(),
        /// Those that help it, empty for the same one.
        pub team_model: String = String::new(),
        pub review_model: String = String::new(),
        pub small_model: String = String::new(),
        /// What looks at pictures for one that cannot; empty for none.
        pub reading_model: String = String::new(),
        /// The tools of Kalka the person keeps from agents, by their names.
        pub tools_off: Vec<String> = vec![],
        /// Agents are shown every tool, not the short list with a way to find the others.
        pub every_tool: bool = false,
        /// Agents that are not on this computer may come by the Kalka server the person is signed in to.
        pub remote_agents: bool = false,
        /// The person's phones may come by it too, once they said yes to each. This computer has a name of its own
        /// there, made the first time.
        pub remote_phone: bool = false,
        pub phones: Vec<Phone> = vec![],
        pub device: String = String::new(),

        // ---- agents
        /// Beta: a microphone beside "Ask Pebble", for what is said to be done on the canvas at once.
        pub voice_control: bool = false,
        pub access: Access = Access::Ask,
        /// How much it thinks: `low`, `medium`, `high`, `max`, or empty for what its model does by itself.
        pub effort: String = String::new(),
        pub web: Web = Web::Ask,
        /// Those of Claude Code and Codex on this computer, which cost tokens at every reply.
        pub computer_skills: bool = false,
        /// How many work in a document at once, the main one included: 2 to 6.
        pub agents_at_once: u32 = 3,
        pub automatic: Vec<Automatic> = vec![],
        /// An agent stops after this many minutes; 0 for never.
        pub agent_minutes: u32 = 0,
        /// How many times the app's own agent calls its model for one message.
        pub agent_steps: u32 = 50,
        pub reasoning: Reasoning = Reasoning::Folded,
        pub change_pictures: Pictures = Pictures::Medium,
        /// What agents add appears at once.
        pub still_agents: bool = false,
        /// Their pointers, the marks around what they build and the tags on what they finished.
        pub agents_on_canvas: bool = true,
        /// The pointers of the people who have the document open too.
        pub others_on_canvas: bool = true,
        /// The view goes along with the agents at work.
        pub follow_agents: bool = false,
        /// Once an agent finished screens: their tablet and phone versions, and the links between them.
        pub add_small_screens: bool = false,
        pub add_links: bool = true,
        pub with_ai: WithAi = WithAi::Balanced,
        /// The person's own skills, and those of Kalka that are off. Read them with `Prefs::skills`.
        pub own_skills: Vec<OwnSkill> = vec![],
        pub skills_off: Vec<String> = vec![],

        /// The MCP servers agents can call, and the name of the library they look in first.
        pub links: Vec<Link> = vec![],
        pub first_library: String = String::new(),
        /// The person closed the line that offers to connect one.
        pub libraries_declined: bool = false,
        /// The shops designs take their products from, the one used last at the top.
        pub shops: Vec<Shop> = vec![],
        /// The sites changed from here, the one used last at the top.
        pub websites: Vec<Website> = vec![],

        /// What turns the voice into text: `computer`, a service of the page Dictation, or empty for the
        /// best there is.
        pub dictation: String = String::new(),
        /// The language the person speaks to this computer, as `voice/languages.txt` calls it: empty for that of
        /// the interface. And those it heard, that they do not want.
        pub spoken: String = String::new(),
        pub not_spoken: Vec<String> = vec![],
        /// The larger model that hears them, as `voice/models.txt` calls it: empty for the light ones.
        pub hears: String = String::new(),

        // ---- the storage a team shares
        /// The address of an S3 service, and a bucket there.
        pub storage: String = String::new(),
        pub storage_bucket: String = String::new(),
        /// Empty for the one the address says.
        pub storage_region: String = String::new(),

        // ---- the free catalogue of fonts
        pub online_fonts: bool = true,
        /// The families that come from Google Fonts, then the others.
        pub google_fonts: bool = true,
        pub more_fonts: bool = true,

        // ---- the icons of open sets
        /// The set looked in last, empty for all; and the icons taken last.
        pub icon_set: String = String::new(),
        pub icons_used: Vec<String> = vec![],

        // ---- what the canvas shows
        pub rulers: bool = true,
        pub pixel_grid: bool = true,
        pub layout_grids: bool = true,
        pub mask_outlines: bool = false,
        pub frame_outlines: bool = false,
        pub outlines: Outline = Outline::None,
        /// With the outlines: where hidden layers would stand, and the boxes of texts.
        pub outline_hidden: bool = false,
        pub outline_bounds: bool = false,
        pub pixel_preview: Preview = Preview::Off,
        /// The design issues, on the layers that have them.
        pub issue_marks: bool = false,
        /// The files whose arrows between screens are hidden, the last one at the end.
        pub arrows_hidden: Vec<String> = vec![],
        /// Which rules look for them, `recommended`, and those turned off.
        pub issue_rules: String = String::new(),
        pub issue_rules_off: Vec<String> = vec![],

        // ---- this computer
        pub keep_events: bool = true,
        /// Kalka looks for its new versions by itself.
        pub renews: bool = true,
        /// How many events at most.
        pub events_kept: u32 = 500,
        pub keep_usage: bool = true,
        /// The commands whose shortcut was pressed at least once.
        pub used_keys: Vec<String> = vec![],
        /// The last opened first.
        pub recent: Vec<Recent> = vec![],
        pub copied: Vec<Copied> = vec![],
    }
}
