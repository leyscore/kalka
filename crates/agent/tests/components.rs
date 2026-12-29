// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components in code, made and used by an agent.
mod common;
use common::{Table, ask, good};
use kalka_agent::Worker;
use serde_json::{Value, json};

const TAG: &str = r##"export default function Tag({ label = "New", tone = "calm", count = 0, children }) {
  const strong = tone === "strong" || tone === "loud"
  return (
    <Frame flex="row" gap={6} px={10} py={4} bg={strong ? "#2f5bea" : "#eef1fb"} rounded={99}>
      <Text size={13} color={strong ? "#ffffff" : "#2f5bea"}>{label}</Text>
      {count > 0 && <Text size={12}>{count}</Text>}
      {children}
    </Frame>
  )
}"##;

fn first(text: &str) -> Value {
    serde_json::from_str(text.lines().next().unwrap()).unwrap()
}
fn table() -> (Table, Worker) {
    let mut t = Table::new();
    kalka_jsx::watch(&mut t.doc);
    (t, Worker::default())
}

#[test]
fn a_component_is_written_used_and_changed() {
    let (mut t, mut w) = table();
    let a = good(&mut t, &mut w, "write_html", json!({ "html": "<div data-kalka-name=\"Home\" style=\"width:400px;height:300px\"></div>" }));
    let home = first(&a.text)["ids"][0].clone();
    let made = first(&good(&mut t, &mut w, "run_tool", json!({ "name": "write_component", "arguments": { "code": TAG } })).text);
    assert_eq!(made["name"], "Tag");
    assert_eq!(made["settings"][1], json!({ "name": "tone", "type": "choice", "default": "calm", "options": ["calm", "strong", "loud"] }));
    let used = first(&good(&mut t, &mut w, "use_component", json!({ "instances": [
        { "id": "Tag", "parent_id": home, "values": { "label": "Sale", "tone": "strong" } },
        { "id": made["id"], "parent_id": home, "values": { "count": 3 }, "name": "Counted" }
    ] })).text);
    let html = t.html();
    assert!(html.contains("Sale") && html.contains(">3<") && html.contains("Counted"), "{html}");
    // Its slot takes layers, and the code can change under it.
    let slot = used["instances"][0]["slots"]["children"].clone();
    good(&mut t, &mut w, "write_html", json!({ "parent_id": slot, "html": "<p>Inside</p>" }));
    good(&mut t, &mut w, "write_component", json!({ "id": used["instances"][0]["id"], "find": "rounded={99}", "replace": "rounded={7}" }));
    assert_eq!(t.html().matches("border-radius: 7px").count(), 3, "{}", t.html());
    assert!(t.html().contains("Inside") && t.html().contains("Sale"));
    good(&mut t, &mut w, "use_component", json!({ "instances": [{ "id": used["instances"][0]["id"], "values": { "label": "Sold" } }] }));
    assert!(t.html().contains("Sold") && !t.html().contains("Sale"));
    let read = good(&mut t, &mut w, "get_components", json!({ "id": "Tag" })).text;
    assert!(read.contains("rounded={7}") && good(&mut t, &mut w, "get_components", json!({})).text.contains("\"Tag\": label, tone, count, children (code)"));
    good(&mut t, &mut w, "undo", json!({}));
    assert!(t.html().contains("Sale"));
}

#[test]
fn a_layer_becomes_a_component_in_code() {
    let (mut t, mut w) = table();
    let a = good(&mut t, &mut w, "write_html", json!({ "html": "<div data-kalka-name=\"Card\" style=\"width:200px;padding:12px\"><p>Hello</p></div>" }));
    let card = first(&a.text)["ids"][0].clone();
    let said = good(&mut t, &mut w, "write_component", json!({ "id": card })).text;
    assert!(said.contains("export default function Card(") && said.contains("Hello"), "{said}");
}

#[test]
fn what_is_wrong_is_said_and_changes_nothing() {
    let (mut t, mut w) = table();
    good(&mut t, &mut w, "write_component", json!({ "code": TAG }));
    let before = t.html();
    for (tool, args, why) in [
        ("write_component", json!({}), "code is missing"),
        ("write_component", json!({ "code": "export default function A() { return <Frame> }" }), "Line 1"),
        ("write_component", json!({ "code": "export default function A() { return <Frame><Icon name=\"lucide:house\" size={20} /></Frame> }" }), "find_icons"),
        ("write_component", json!({ "id": "Tag", "find": "nowhere", "replace": "" }), "0 times"),
        ("use_component", json!({ "instances": [{ "id": "Tag", "values": { "tone": "blue" } }] }), "tone is one of: calm, strong, loud"),
        ("use_component", json!({ "instances": [{ "id": "Tag" }, { "id": "Tag", "values": { "size": 3 } }] }), "Instance 2: There is no setting \"size\""),
        ("use_component", json!({ "instances": [{ "id": "Tag", "values": { "count": "many" } }] }), "count cannot be"),
        ("use_component", json!({ "instances": [{ "id": "Tag", "parent_id": "Tag" }] }), "cannot go there"),
        ("get_components", json!({ "id": "Nope" }), "There is no component"),
    ] {
        let a = ask(&mut t, &mut w, tool, args.clone());
        assert!(a.failed && a.text.contains(why), "{args}: {}", a.text);
    }
    assert_eq!(t.html(), before);
}

#[test]
fn the_guide_for_components_works_as_written() {
    let (mut t, mut w) = table();
    let guide = good(&mut t, &mut w, "get_design_guide", json!({ "topic": "components" })).text;
    let code = guide.split("\n\n").find(|p| p.starts_with("export default")).unwrap();
    let made = first(&good(&mut t, &mut w, "write_component", json!({ "code": code })).text);
    let kinds: Vec<&str> = made["settings"].as_array().unwrap().iter().map(|s| s["type"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["text", "choice", "color", "number", "boolean", "slot"]);
}
