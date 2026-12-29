// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Files made here byte by byte, with a schema much smaller than Figma's: a `.fig` says how it is to be
//! read, and nothing may count on the numbers Figma gives its fields.
use super::*;
use kalka_doc::{Doc, Id, name};

fn count(mut n: u64) -> Vec<u8> {
    let mut out = vec![];
    while n > 127 {
        out.push(n as u8 | 128);
        n >>= 7
    }
    out.push(n as u8);
    out
}
fn word(s: &str) -> Vec<u8> {
    [s.as_bytes(), &[0]].concat()
}
fn float(x: f32) -> Vec<u8> {
    if x == 0.0 { vec![0] } else { x.to_bits().rotate_right(23).to_le_bytes().into() }
}
fn floats<const N: usize>(x: [f32; N]) -> Vec<u8> {
    x.map(float).concat()
}
fn many(items: &[Vec<u8>]) -> Vec<u8> {
    [count(items.len() as u64), items.concat()].concat()
}
/// A message: each field after its number.
fn message(fields: &[(u64, Vec<u8>)]) -> Vec<u8> {
    let mut out: Vec<u8> = fields.iter().flat_map(|f| [count(f.0), f.1.clone()].concat()).collect();
    out.push(0);
    out
}

/// The schema, a definition a line: `enum`, `struct` or `message`, its name, then its fields. A field is
/// `name:kind`, with `*` after a list.
const SCHEMA: &str = "\
message Message nodeChanges:NodeChange*
message NodeChange guid:Guid parentIndex:Parent type:Type name:string size:Vector transform:Matrix fillPaints:Paint* textData:Text symbolData:Symbol guidPath:Path componentPropDefs:Def* componentPropRefs:Ref* componentPropAssignments:Given* visible:bool variableSetModes:Mode* variableSetID:Id variableResolvedType:Resolved variableDataValues:Values prototypeInteractions:Interaction* prototypeStartingPoint:Start prototypeStartNodeID:Guid scrollDirection:Scroll styleID:uint overriddenSymbolID:Guid
struct Guid sessionID:uint localID:uint
struct Parent guid:Guid position:string
enum Type NONE DOCUMENT CANVAS FRAME TEXT SYMBOL INSTANCE VARIABLE_SET VARIABLE
struct Vector x:float y:float
struct Matrix m00:float m01:float m02:float m10:float m11:float m12:float
message Paint type:PaintType color:Color colorVar:Data
enum PaintType SOLID
struct Color r:float g:float b:float a:float
message Text characters:string characterStyleIDs:uint* styleOverrideTable:NodeChange* lines:Line*
message Line lineType:LineType
enum LineType PLAIN ORDERED_LIST UNORDERED_LIST
message Symbol symbolID:Guid symbolOverrides:NodeChange*
message Path guids:Guid*
message Def id:Guid name:string type:DefType initialValue:Worth
enum DefType BOOL TEXT
message Worth boolValue:bool textValue:Text
message Ref defID:Guid componentPropNodeField:Field
enum Field VISIBLE TEXT_DATA
message Given defID:Guid value:Worth
message Mode id:Guid name:string sortPosition:string
message Id guid:Guid
enum Resolved COLOR FLOAT
message Values entries:Entry*
message Entry modeID:Guid variableData:Data
message Data value:Any
message Any floatValue:float colorValue:Color alias:Id
message Interaction event:Event actions:Action* isDeleted:bool
message Event interactionType:Use transitionTimeout:float
enum Use ON_CLICK AFTER_TIMEOUT MOUSE_IN ON_VOICE
message Action connectionType:Connection transitionNodeID:Guid navigationType:Goes transitionType:Moves transitionDuration:float easingType:Ease easingFunction:float* connectionURL:string conditionalActions:Block*
enum Connection NONE INTERNAL_NODE URL BACK CONDITIONAL
enum Goes NAVIGATE SWAP_STATE
enum Moves INSTANT_TRANSITION SLIDE_FROM_LEFT SMART_ANIMATE
enum Ease OUT_CUBIC CUSTOM_CUBIC
message Block condition:Data actions:Action*
message Start name:string description:string position:string
enum Scroll NONE VERTICAL";

fn schema() -> Vec<u8> {
    let lines: Vec<Vec<&str>> = SCHEMA.lines().map(|l| l.split(' ').collect()).collect();
    let kind = |k: &str| -> u64 {
        let own = |n: i64| ((n << 1) ^ (n >> 63)) as u64;
        match k {
            "bool" => own(-1),
            "uint" => own(-4),
            "float" => own(-5),
            "string" => own(-6),
            _ => own(lines.iter().position(|l| l[1] == k).unwrap() as i64),
        }
    };
    let def = |l: &Vec<&str>| {
        let form = ["enum", "struct", "message"].iter().position(|f| *f == l[0]).unwrap();
        let fields = l[2..].iter().enumerate().flat_map(|(i, f)| {
            let (name, of) = f.split_once(':').unwrap_or((f, "bool"));
            [word(name), count(kind(of.trim_end_matches('*'))), vec![of.ends_with('*') as u8], count(i as u64 + (form > 0) as u64)].concat()
        });
        [word(l[1]), vec![form as u8], count(l.len() as u64 - 2), fields.collect()].concat()
    };
    many(&lines.iter().map(def).collect::<Vec<_>>())
}

/// A message of the schema, its fields by name.
fn of(def: &str, fields: &[(&str, Vec<u8>)]) -> Vec<u8> {
    let line = SCHEMA.lines().find(|l| l.split(' ').nth(1) == Some(def)).unwrap();
    let at = |name: &str| line.split(' ').skip(2).position(|f| f.split(':').next() == Some(name)).unwrap() as u64 + 1;
    message(&fields.iter().map(|(n, v)| (at(n), v.clone())).collect::<Vec<_>>())
}
/// The value of an enum.
fn one(def: &str, name: &str) -> Vec<u8> {
    let line = SCHEMA.lines().find(|l| l.split(' ').nth(1) == Some(def)).unwrap();
    count(line.split(' ').skip(2).position(|n| n == name).unwrap() as u64)
}

fn guid(id: u64) -> Vec<u8> {
    [count((id > 0) as u64), count(id)].concat()
}
fn link(id: u64) -> Vec<u8> {
    of("Id", &[("guid", guid(id))])
}
fn paint(rgb: [f32; 3], more: &[(&str, Vec<u8>)]) -> Vec<u8> {
    many(&[of("Paint", &[&[("type", one("PaintType", "SOLID")), ("color", floats([rgb[0], rgb[1], rgb[2], 1.0]))], more].concat())])
}
fn red() -> (&'static str, Vec<u8>) {
    ("fillPaints", paint([1.0, 0.0, 0.0], &[]))
}
fn says(s: &str) -> (&'static str, Vec<u8>) {
    ("textData", of("Text", &[("characters", word(s))]))
}
fn shows(component: u64, changes: &[Vec<u8>]) -> (&'static str, Vec<u8>) {
    ("symbolData", of("Symbol", &[("symbolID", guid(component)), ("symbolOverrides", many(changes))]))
}
/// A change to what the ids lead to.
fn change(path: &[u64], what: (&str, Vec<u8>)) -> Vec<u8> {
    let path = many(&path.iter().map(|id| guid(*id)).collect::<Vec<_>>());
    of("NodeChange", &[("guidPath", of("Path", &[("guids", path)])), what])
}

/// A record of 200 by 100, at 30 and 40 in its parent, where `order` says.
fn record(id: u64, up: u64, order: &str, kind: &str, name: &str, more: &[(&str, Vec<u8>)]) -> Vec<u8> {
    let usual = [
        ("guid", guid(id)),
        ("parentIndex", [guid(up), word(order)].concat()),
        ("type", one("Type", kind)),
        ("name", word(name)),
        ("size", floats([200.0, 100.0])),
        ("transform", floats([1.0, 0.0, 30.0, 0.0, 1.0, 40.0])),
    ];
    of("NodeChange", &[&usual[..], more].concat())
}

fn file(records: &[Vec<u8>]) -> Vec<u8> {
    let root = [record(0, 0, "", "DOCUMENT", "Document", &[]), record(1, 0, "!", "CANVAS", "Home", &[])];
    let message = of("Message", &[("nodeChanges", many(&[&root, records].concat()))]);
    let packed = |b: Vec<u8>| {
        let b = miniz_oxide::deflate::compress_to_vec(&b, 1);
        [(b.len() as u32).to_le_bytes().to_vec(), b].concat()
    };
    [b"fig-kiwi\x0f\0\0\0".to_vec(), packed(schema()), packed(message)].concat()
}

/// A component with a frame and a text, and an instance that says something else.
fn card() -> Vec<u8> {
    file(&[
        // Before the layer it stands above: only the order says which comes first.
        record(4, 2, "\"", "TEXT", "Title", &[says("Fish & chips"), red()]),
        record(2, 1, "!", "SYMBOL", "Card", &[red()]),
        record(3, 2, "!", "FRAME", "Back", &[]),
        record(5, 1, "\"", "INSTANCE", "Mine", &[shows(2, &[change(&[4], says("Mushy peas"))])]),
    ])
}

fn open(b: &[u8]) -> Doc {
    read("Test", b).unwrap().0
}
fn layer(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
fn props(d: &Doc, id: Id) -> Value {
    serde_json::from_str(d.attr(id, name::KALKA_PROPS)).unwrap_or_default()
}
fn inside(d: &Doc, id: Id) -> Vec<Id> {
    d.layers(id).collect()
}

#[test]
fn layers_have_their_order_place_colour_and_words() {
    let (d, folder, _) = read("Card", &card()).unwrap();
    assert_eq!((d.name.as_str(), d.pages().len(), d.pages()[0].name.as_str()), ("Card", 1, "Home"));
    assert!(folder.is_nowhere() && !d.is_saved() && !d.can_undo());
    let main = layer(&d, "1:2");
    assert_eq!(d.place(main), (30.0, 40.0));
    assert_eq!(d.attr(main, name::KALKA_TYPE), "component");
    assert_eq!((d.style(main, "width"), d.style(main, "background-color")), ("200px", "#ff0000"));
    let kids = inside(&d, main);
    assert_eq!(kids.iter().map(|k| d.layer_name(*k)).collect::<Vec<_>>(), ["Back", "Title"]);
    assert_eq!((d.style(kids[0], "left"), d.style(kids[1], "color"), &*d.text_of(kids[1])), ("30px", "#ff0000", "Fish & chips"));
}

#[test]
fn an_instance_is_its_component_with_what_it_changes() {
    let d = open(&card());
    let mine = layer(&d, "1:5");
    let kids = inside(&d, mine);
    assert_eq!((d.style(mine, "background-color"), &*d.text_of(kids[1])), ("#ff0000", "Mushy peas"));
    let p = props(&d, mine);
    assert_eq!(p["componentId"], "1:2");
    let own = |k: Id| d.attr(k, name::KALKA_ID).to_string();
    let said = json!([[own(kids[0]), { "$map": [["sourceComponentId", "1:3"]] }], [own(kids[1]), { "$map": [["text", "Mushy peas"], ["sourceComponentId", "1:4"]] }]]);
    assert_eq!(p["instanceOverrides"]["descendants"]["$map"], said);
}

#[test]
fn what_is_outside_wins_in_an_instance_of_an_instance() {
    let d = open(&file(&[
        record(2, 1, "!", "SYMBOL", "Button", &[]),
        record(3, 2, "!", "TEXT", "Label", &[says("Go"), red()]),
        record(4, 1, "\"", "SYMBOL", "Bar", &[]),
        record(5, 4, "!", "INSTANCE", "Button", &[shows(2, &[change(&[3], says("Bar"))])]),
        record(6, 1, "#", "INSTANCE", "One", &[shows(4, &[])]),
        record(7, 1, "$", "INSTANCE", "Two", &[shows(4, &[change(&[5, 3], says("Two"))])]),
    ]));
    let label = |id: &str| {
        let button = inside(&d, layer(&d, id))[0];
        (d.text_of(button), d.style(inside(&d, button)[0], "color").to_string())
    };
    assert_eq!(label("1:6"), ("Bar".into(), "#ff0000".into()));
    assert_eq!(label("1:7"), ("Two".into(), "#ff0000".into()));
    assert_eq!(d.text_of(layer(&d, "1:5")), "Bar");
}

#[test]
fn an_instance_that_was_swapped_and_put_back_shows_its_component() {
    let none = [count(u32::MAX.into()), count(u32::MAX.into())].concat();
    let d = open(&file(&[
        record(2, 1, "!", "SYMBOL", "Button", &[]),
        record(3, 2, "!", "TEXT", "Label", &[says("Go")]),
        record(4, 1, "\"", "INSTANCE", "Mine", &[shows(2, &[]), ("overriddenSymbolID", none)]),
    ]));
    let mine = layer(&d, "1:4");
    assert_eq!((props(&d, mine)["componentId"].as_str(), d.text_of(mine).as_str()), (Some("1:2"), "Go"));
}

#[test]
fn an_instance_keeps_what_it_changed_when_its_component_is_put_elsewhere() {
    let mut d = open(&file(&[
        record(9, 1, "!", "FRAME", "Around", &[]),
        record(8, 9, "!", "FRAME", "Screen", &[]),
        record(2, 8, "!", "SYMBOL", "Card", &[]),
        record(3, 2, "!", "TEXT", "Title", &[says("Fish & chips")]),
        record(4, 8, "\"", "INSTANCE", "Mine", &[shows(2, &[change(&[3], says("Mushy peas"))])]),
    ]));
    kalka_parts::watch(&mut d);
    let (around, screen, title) = (layer(&d, "1:9"), layer(&d, "1:8"), layer(&d, "1:3"));
    let page = d.parent(around).unwrap();
    d.begin("Remove frame");
    d.remove(screen);
    d.insert(screen, page, around);
    d.commit();
    d.begin("Words");
    d.set_words(title, "Pie");
    d.commit();
    assert_eq!(d.text_of(screen), "PieMushy peas");
}

#[test]
fn a_component_s_properties_reach_its_instances() {
    let def = |id, name: &str, kind: &str, first| of("Def", &[("id", guid(id)), ("name", word(name)), ("type", one("DefType", kind)), ("initialValue", first)]);
    let yes = |b: bool| of("Worth", &[("boolValue", vec![b as u8])]);
    let text = |s: &str| of("Worth", &[says(s)].map(|(_, v)| ("textValue", v)));
    let refer = |id, field: &str| ("componentPropRefs", many(&[of("Ref", &[("defID", guid(id)), ("componentPropNodeField", one("Field", field))])]));
    let give = |id, v| of("Given", &[("defID", guid(id)), ("value", v)]);
    let d = open(&file(&[
        record(2, 1, "!", "SYMBOL", "Card", &[("componentPropDefs", many(&[def(20, "Badge", "BOOL", yes(false)), def(21, "Title", "TEXT", text("Hello"))]))]),
        record(3, 2, "!", "FRAME", "Badge", &[refer(20, "VISIBLE")]),
        record(4, 2, "\"", "TEXT", "Title", &[says("Hello"), refer(21, "TEXT_DATA")]),
        record(5, 1, "\"", "INSTANCE", "Usual", &[shows(2, &[])]),
        record(6, 1, "#", "INSTANCE", "Other", &[shows(2, &[]), ("componentPropAssignments", many(&[give(20, yes(true)), give(21, text("Bye"))]))]),
    ]));
    let of = |id: &str| {
        let kids = inside(&d, layer(&d, id));
        (d.has_attr(kids[0], name::HIDDEN), d.text_of(kids[1]))
    };
    assert_eq!((of("1:5"), of("1:6")), ((true, "Hello".into()), (false, "Bye".into())));
    assert_eq!(props(&d, layer(&d, "1:2"))["componentPropertyDefinitions"][0], json!({ "id": "1:20", "type": "BOOLEAN", "name": "Badge", "defaultValue": "false" }));
    assert_eq!(props(&d, layer(&d, "1:6"))["componentPropertyAssignments"], json!({ "1:20": "true", "1:21": "Bye" }));
}

#[test]
fn runs_and_lists() {
    let styled = |chars: &str, ids: &[u64], lines: &[&str]| {
        let table = many(&[of("NodeChange", &[("styleID", count(1)), red()])]);
        let lines: Vec<Vec<u8>> = lines.iter().map(|l| of("Line", &[("lineType", one("LineType", l))])).collect();
        ("textData", of("Text", &[("characters", word(chars)), ("characterStyleIDs", many(&ids.iter().map(|i| count(*i)).collect::<Vec<_>>())), ("styleOverrideTable", table), ("lines", many(&lines))]))
    };
    let d = open(&file(&[
        record(2, 1, "!", "TEXT", "Plain", &[styled("a😀b", &[1, 1, 0], &[])]),
        record(3, 1, "\"", "TEXT", "List", &[styled("One\nTwo\nEnd", &[], &["UNORDERED_LIST", "UNORDERED_LIST", "PLAIN"])]),
    ]));
    let plain = layer(&d, "1:2");
    let red: Vec<_> = d.walk(plain).filter(|i| d.style(*i, "color") == "#ff0000").map(|i| d.text_of(i)).collect();
    assert_eq!((d.text_of(plain).as_str(), red), ("a😀b", vec!["a😀".to_string()]));
    let list = layer(&d, "1:3");
    let html = d.outer_html(list);
    assert_eq!(d.node(list).tag(), "div");
    let tags = |s: &str| html.matches(s).count();
    assert_eq!((tags("<ul"), tags("<li"), tags("<p"), tags("</li>")), (1, 2, 1, 2));
}

#[test]
fn variables_are_custom_properties_with_modes() {
    let mode = |id, name: &str| of("Mode", &[("id", guid(id)), ("name", word(name)), ("sortPosition", word(name))]);
    let entry = |m, v: (&str, Vec<u8>)| of("Entry", &[("modeID", guid(m)), ("variableData", of("Data", &[("value", of("Any", &[v]))]))]);
    let variable = |id, name: &str, kind: &str, worth: &[Vec<u8>]| {
        record(id, 0, "", "VARIABLE", name, &[("variableSetID", link(10)), ("variableResolvedType", one("Resolved", kind)), ("variableDataValues", of("Values", &[("entries", many(worth))]))])
    };
    let color = |rgb: [f32; 3]| ("colorValue", floats([rgb[0], rgb[1], rgb[2], 1.0]));
    let follows = of("Data", &[("value", of("Any", &[("alias", link(13))]))]);
    let b = file(&[
        record(10, 0, "", "VARIABLE_SET", "Theme", &[("variableSetModes", many(&[mode(11, "Dark"), mode(12, "Light")]))]),
        variable(14, "Gray/900", "COLOR", &[entry(11, color([0.0; 3])), entry(12, color([1.0; 3]))]),
        variable(15, "Space/4", "FLOAT", &[entry(11, ("floatValue", float(16.0)))]),
        variable(13, "Text/Main", "COLOR", &[entry(11, ("alias", link(14)))]),
        record(2, 1, "!", "FRAME", "Box", &[("fillPaints", paint([0.0; 3], &[("colorVar", follows)]))]),
    ]);
    let (d, ..) = read("Vars", &b).unwrap();
    assert_eq!(d.style(layer(&d, "1:2"), "background-color"), "var(--color-text-main)");
    let css = &d.sheets()[0].css;
    assert!(css.contains("  --color-gray-900: #000000;\n  --spacing-4: 16px;\n"), "{css}");
    assert!(css.contains("[data-theme=\"light\"] {\n") && css.contains("--color-gray-900: #ffffff;"), "{css}");
    let tokens: Value = serde_json::from_str(&d.text_file("design-system/tokens.json")).unwrap();
    assert_eq!(tokens["Theme/Dark"]["Space"]["4"], json!({ "$type": "dimension", "$value": { "value": 16, "unit": "px" } }));
    assert_eq!(tokens["Theme/Dark"]["Text"]["Main"]["$value"], "{Gray.900}");
}

fn when(used: &str, after: Option<f32>, actions: &[Vec<u8>]) -> Vec<u8> {
    let event = [Some(("interactionType", one("Use", used))), after.map(|t| ("transitionTimeout", float(t)))];
    of(
        "Interaction",
        &[("event", of("Event", &event.into_iter().flatten().collect::<Vec<_>>())), ("actions", many(actions))],
    )
}
fn goes(kind: &str, to: u64, more: &[(&str, Vec<u8>)]) -> Vec<u8> {
    of(
        "Action",
        &[&[("connectionType", one("Connection", "INTERNAL_NODE")), ("transitionNodeID", guid(to)), ("navigationType", one("Goes", kind))], more].concat(),
    )
}
fn does(list: &[Vec<u8>]) -> (&'static str, Vec<u8>) {
    ("prototypeInteractions", many(list))
}

#[test]
fn a_prototype_plays_as_in_its_file() {
    let slide = [("transitionType", one("Moves", "SLIDE_FROM_LEFT")), ("transitionDuration", float(0.4)), ("easingType", one("Ease", "CUSTOM_CUBIC")), ("easingFunction", many(&[0.2, 0.0, 0.0, 1.0].map(float)))];
    let link = of(
        "Action",
        &[("connectionType", one("Connection", "URL")), ("connectionURL", word("https://kalka.design"))],
    );
    let gone = of(
        "Interaction",
        &[("event", of("Event", &[("interactionType", one("Use", "ON_CLICK"))])), ("actions", many(std::slice::from_ref(&link))), ("isDeleted", vec![1])],
    );
    let start = of("Start", &[("name", word("Buy")), ("position", word("!"))]);
    let d = open(&file(&[
        record(
            2,
            1,
            "!",
            "FRAME",
            "One",
            &[does(&[when("ON_CLICK", None, &[goes("NAVIGATE", 3, &slide)]), gone, when("ON_VOICE", None, &[link.clone()]), when("AFTER_TIMEOUT", None, &[link])]), ("prototypeStartingPoint", start)],
        ),
        record(3, 1, "\"", "FRAME", "Two", &[("scrollDirection", one("Scroll", "VERTICAL"))]),
    ]));
    let (first, second) = (layer(&d, "1:2"), layer(&d, "1:3"));
    let p = props(&d, first);
    assert_eq!(p["prototypeStartingPoint"], json!({ "name": "Buy", "description": "", "position": "!" }));
    assert_eq!(p["reactions"].as_array().unwrap().len(), 2, "one is deleted, and none hears a voice here");
    assert_eq!(props(&d, second)["overflowDirection"], "VERTICAL");
    // As the prototype reads it.
    let read = kalka_proto::model::read(&d, first);
    let go = &read[0].actions[0];
    assert_eq!(kalka_proto::links::aim(&d, first, &go.to), Some(second));
    let moves = go.transition.unwrap();
    assert_eq!((moves.kind, moves.way, moves.seconds), (kalka_proto::model::Move::SlideIn, kalka_proto::model::Way::Right, 0.4));
    let move_ = &p["reactions"][0]["actions"][0]["transition"];
    assert_eq!(
        (&move_["type"], &move_["direction"], &move_["duration"], &move_["easing"]["bezier"]["x1"]),
        (&json!("SLIDE_IN"), &json!("RIGHT"), &json!(0.4), &json!(0.2))
    );
    assert_eq!(p["reactions"][1]["trigger"]["delay"], 0.8);
}

#[test]
fn an_instance_does_what_its_component_does_unless_it_says_otherwise() {
    let d = open(&file(&[
        record(2, 1, "!", "SYMBOL", "Off", &[does(&[when("MOUSE_IN", None, &[goes("SWAP_STATE", 3, &[])])])]),
        record(3, 1, "\"", "SYMBOL", "On", &[("prototypeStartingPoint", of("Start", &[("name", word("Flow"))]))]),
        record(4, 1, "#", "INSTANCE", "Usual", &[shows(2, &[])]),
        record(
            5,
            1,
            "$",
            "INSTANCE",
            "Mine",
            &[shows(2, &[]), does(&[when("ON_CLICK", None, &[goes("NAVIGATE", 3, &[])])])],
        ),
        record(6, 1, "%", "INSTANCE", "Quiet", &[shows(3, &[])]),
    ]));
    let how = |id: &str| {
        let r = props(&d, layer(&d, id))["reactions"][0].clone();
        (
            r["trigger"]["type"].clone(),
            r["actions"][0]["navigation"].clone(),
            r["actions"][0]["transition"].clone(),
        )
    };
    assert_eq!(how("1:4"), (json!("MOUSE_ENTER"), json!("CHANGE_TO"), Value::Null));
    assert_eq!(how("1:5"), (json!("ON_CLICK"), json!("NAVIGATE"), Value::Null));
    // Its flow starts at the component, not at each copy.
    assert_eq!(props(&d, layer(&d, "1:6")).get("prototypeStartingPoint"), None);
}

#[test]
fn what_hangs_on_a_condition_that_is_not_understood_is_not_done() {
    let act = |c: Vec<u8>| {
        of(
            "Action",
            &[
                ("connectionType", one("Connection", "CONDITIONAL")),
                (
                    "conditionalActions",
                    many(&[of("Block", &[("condition", c), ("actions", many(&[goes("NAVIGATE", 2, &[])]))])]),
                ),
            ],
        )
    };
    let d = open(&file(&[record(
        2,
        1,
        "!",
        "FRAME",
        "One",
        &[does(&[when("ON_CLICK", None, &[act(of("Data", &[]))])])],
    )]));
    assert_eq!(props(&d, layer(&d, "1:2")).get("reactions"), None);
}

#[test]
fn a_component_inside_itself_ends() {
    let d = open(&file(&[record(2, 1, "!", "SYMBOL", "Card", &[]), record(3, 2, "!", "INSTANCE", "Again", &[shows(2, &[])])]));
    assert_eq!(d.pages().len(), 1);
}

#[test]
fn what_is_read_is_the_same_once_saved_and_opened() {
    let (d, f, added) = read("Card", &card()).unwrap();
    let to = std::env::temp_dir().join(format!("kalka-fig-{}.kalka", std::process::id()));
    f.save_as(&kalka_files::Copier::default().copy(&d), &added, &to).unwrap();
    let again = kalka_files::open(&to).unwrap().0;
    std::fs::remove_file(to).unwrap();
    assert_eq!(again.write_page(0), d.write_page(0));
    assert_eq!(again.place(layer(&again, "1:2")), (30.0, 40.0));
}

#[test]
fn the_document_kept_inside_counts_until_the_records_change() {
    let mut w = kalka_files::Writer::new(vec![]);
    let (canvas, own) = (card(), "<body><p data-kalka-id=\"1:9\">Mine</p></body>");
    let list = |b: &[u8]| json!({ "records": sha1_hex(b), "images": [] }).to_string();
    let project = json!({ "pages": [{ "id": "1:1", "name": "Own", "file": "pages/own.html" }] }).to_string();
    for (name, b) in [(CANVAS, &canvas[..]), (OWN_LIST, list(&canvas).as_bytes()), ("kalka/folder/project.json", project.as_bytes()), ("kalka/folder/pages/own.html", own.as_bytes())] {
        w.add(name, b).unwrap()
    }
    let whole = w.end().unwrap().0;
    assert_eq!(open(&whole).pages()[0].name, "Own");
    let mut w = kalka_files::Writer::new(vec![]);
    for (name, b) in [(CANVAS, &canvas[..]), (OWN_LIST, list(b"other").as_bytes()), ("kalka/folder/project.json", project.as_bytes())] {
        w.add(name, b).unwrap()
    }
    assert_eq!(open(&w.end().unwrap().0).pages()[0].name, "Home");
}

#[test]
fn a_file_cut_anywhere_is_refused_and_a_damaged_one_never_crashes() {
    let whole = card();
    for n in 0..whole.len() {
        assert!(read("x", &whole[..n]).is_err(), "cut at {n}")
    }
    // The bytes once unpacked, where a change is not caught by the packing.
    let part = |at: usize| u32::from_le_bytes(whole[at..at + 4].try_into().unwrap()) as usize;
    let first = 16 + part(12);
    let unpacked = [&whole[16..first], &whole[first + 4..]].map(|b| miniz_oxide::inflate::decompress_to_vec(b).unwrap());
    for which in 0..2 {
        for i in 0..unpacked[which].len() {
            for x in [0, 1, 3, 127, 255] {
                let mut b = unpacked.clone();
                b[which][i] = x;
                let mut out = whole[..12].to_vec();
                for p in b {
                    let p = miniz_oxide::deflate::compress_to_vec(&p, 0);
                    out.extend((p.len() as u32).to_le_bytes());
                    out.extend(p)
                }
                let _ = read("x", &out);
            }
        }
    }
}

#[test]
fn what_figma_copies_is_read_from_the_page_it_puts_in_the_clipboard() {
    use base64::Engine;
    let page = |b: &[u8]| {
        let b = base64::engine::general_purpose::STANDARD.encode(b);
        format!("<meta charset='utf-8'><span data-metadata=\"<!--(figmeta)e30=(/figmeta)-->\"></span><span data-buffer=\"<!--(figma){b}(/figma)-->\"></span><span>Title</span>")
    };
    let html = page(&card());
    assert!(is_copied(&html) && !is_copied("<p>(figma) is an app</p>"));
    let c = copied(&html).unwrap();
    assert!(!c.lacks_pictures && c.layers.len() == 2 && c.layers[0].frame && !c.layers[1].frame);
    let r = c.layers[0].rect;
    assert_eq!((r.x, r.y, r.w, r.h), (30.0, 40.0, 200.0, 100.0));
    assert!(c.layers[0].html.contains("Fish &amp; chips") && c.layers[1].html.contains("Mushy peas"));
    assert!(copied(&page(b"nothing")).is_err() && copied("(figmeta)(/figmeta)(figma)?(/figma)").is_err());
}
