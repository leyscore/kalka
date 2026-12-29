// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Design JSX with the components and variables of a real document.
use kalka_doc::*;
use kalka_jsx::*;

fn doc() -> Doc {
    let mut d = Doc::new();
    d.add_page("Page 1");
    kalka_parts::watch(&mut d);
    d
}
fn put(d: &mut Doc, from: &Drawn, code: &str) -> Drawn {
    let to = read(code, &Document.variables(d), Flow::None).unwrap_or_else(|e| panic!("{}: {}", e.line, e.why));
    assert_eq!(missing(d, &Document, &to), []);
    let body = d.pages()[0].body;
    d.begin("Edit JSX");
    let (now, why) = draw(d, &Document, from, to, Spot { parent: body, before: NONE, x: 0.0, y: 0.0 });
    d.commit();
    assert_eq!(why, None);
    now
}
fn written(d: &Doc, ids: &[Id]) -> Code {
    write(d, ids, &|_| Some([0.0, 0.0, 100.0, 40.0]), &Document)
}

const BUTTON: &str = r##"<Component name="Button" flex="row" p={8} bg="#111111" properties={[{ id: "p:1", name: "Label", type: "TEXT", defaultValue: "Go" }]}>
  <Text color="#ffffff" propertyRefs={[{ propertyId: "p:1", field: "TEXT" }]}>Go</Text>
</Component>
<Frame w={300} h={90}><Instance of="Button" Label="Buy" /></Frame>"##;

#[test]
fn instances_say_what_they_are_given() {
    let mut d = doc();
    let now = put(&mut d, &Drawn::default(), BUTTON);
    let [button, frame] = [now.nodes[0].unwrap(), now.nodes[2].unwrap()];
    let copy = d.layers(frame).next().unwrap();
    assert!(kalka_parts::is_instance(&d, copy) && kalka_parts::component_of(&d, copy) == Some(button));
    assert_eq!((d.text_of(copy).trim(), d.text_of(button).trim()), ("Buy", "Go"));
    // An instance is written as the layers it shows, so that each can be changed in it alone.
    let c = written(&d, &[button, frame]);
    assert!(c.text.contains("<Component name=\"Button\"") && c.text.contains("propertyRefs={[{ field: \"TEXT\", propertyId: \"p:1\" }]}") && !c.text.contains("Instance"), "{}", c.text);
    let before = d.write_page(0);
    let from = Drawn { nodes: c.nodes.iter().map(|n| Some(*n)).collect(), drawing: read(&c.text, &[], Flow::None).unwrap() };
    put(&mut d, &from, &c.text);
    assert_eq!(d.write_page(0), before);
    put(&mut d, &from, &c.text.replace("Buy", "Sell").replacen("#111111", "#222222", 1));
    assert_eq!((d.text_of(copy).trim(), d.look(copy, "background").to_string()), ("Sell", "#222222".to_string()));
    assert!(kalka_parts::is_instance(&d, copy) && d.text_of(button).trim() == "Go")
}

#[test]
fn a_set_answers_to_its_variants() {
    let mut d = doc();
    let code = r##"<ComponentSet name="Chip" flex="row" gap={8}>
  <Component name="State=Off" w={20} h={10} bg="#cccccc" />
  <Component name="State=On" w={20} h={10} bg="#00ff00" />
</ComponentSet>
<Frame w={300} h={90}><Instance of="Chip" State="On" /></Frame>"##;
    let now = put(&mut d, &Drawn::default(), code);
    let on = now.nodes[2].unwrap();
    let copy = d.layers(now.nodes[3].unwrap()).next().unwrap();
    assert_eq!(kalka_parts::component_of(&d, copy), Some(on));
    assert_eq!(d.layer_name(now.nodes[0].unwrap()), "Chip");
    assert!(put(&mut d, &Drawn::default(), "<Instance of=\"Chip\" State=\"Off\" />").nodes[0].is_some_and(|n| kalka_parts::component_of(&d, n) == now.nodes[1]))
}

#[test]
fn a_component_that_is_nowhere_is_told() {
    let d = doc();
    let to = read("<Instance of=\"Late\" /><Component name=\"Late\" />", &[], Flow::None).unwrap();
    assert_eq!(missing(&d, &Document, &to), [("Late".to_string(), 0)])
}

const SWITCH: &str = r##"<Switch.Root name="Switch" flex="row" gap={8} modelValue={{ property: "State", on: "On", off: "Off" }}>
  <Component name="State=Off" w={40} h={20} bg="#cccccc"><Switch.Thumb w={16} h={16} bg="#ffffff" /></Component>
  <Component name="State=On" w={40} h={20} bg="#00aa00"><Switch.Thumb w={16} h={16} bg="#ffffff" /></Component>
</Switch.Root>"##;

/// Draws code, writes what came, and draws that again: nothing may move.
fn there_and_back(d: &mut Doc, code: &str) -> String {
    let now = put(d, &Drawn::default(), code);
    let roots: Vec<Id> = now.drawing.roots.iter().filter_map(|r| now.nodes[*r]).collect();
    let c = written(d, &roots);
    let before = d.write_page(0);
    let from = Drawn { nodes: c.nodes.iter().map(|n| Some(*n)).collect(), drawing: read(&c.text, &Document.variables(d), Flow::None).unwrap_or_else(|e| panic!("{}: {}\n{}", e.line, e.why, c.text)) };
    put(d, &from, &c.text);
    assert_eq!(d.write_page(0), before, "{}", c.text);
    c.text
}

#[test]
fn controls_are_written_with_their_parts() {
    let mut d = doc();
    for (code, has) in [
        ("<Checkbox.Root w={20} h={20}><Checkbox.Indicator w={10} h={10} /></Checkbox.Root>", &["<Checkbox.Root", "<Checkbox.Indicator"][..]),
        (
            "<Slider.Root w={200} h={20} min={0} max={10} step={2} defaultValue={4}><Slider.Track w={200} h={4}><Slider.Range w={80} h={4} /></Slider.Track><Slider.Thumb w={16} h={16} /></Slider.Root>",
            &["max={10}", "step={2}", "defaultValue={4}", "<Slider.Track", "<Slider.Range", "<Slider.Thumb"],
        ),
        ("<TextField.Root w={200} h={40}><TextField.Input name=\"Email\">you@example.com</TextField.Input></TextField.Root>", &["<TextField.Input", "you@example.com"]),
        (
            "<Tabs.Root w={300}><Tabs.List flex=\"row\"><Tabs.Trigger><Text>One</Text></Tabs.Trigger><Tabs.Trigger><Text>Two</Text></Tabs.Trigger></Tabs.List><Tabs.Content><Text>First</Text></Tabs.Content><Tabs.Content><Text>Second</Text></Tabs.Content></Tabs.Root>",
            &["<Tabs.List", "<Tabs.Trigger", "<Tabs.Content"],
        ),
    ] {
        let text = there_and_back(&mut d, code);
        assert!(has.iter().all(|h| text.contains(h)) && !text.contains("name=\"Panels\""), "{text}")
    }
}

#[test]
fn a_set_of_variants_is_one_control() {
    let mut d = doc();
    let text = there_and_back(&mut d, SWITCH);
    assert!(text.contains("<Switch.Root name=\"Switch\"") && text.matches("<Switch.Thumb").count() == 2 && text.matches("<Component ").count() == 2, "{text}");
    let s = d.pages()[0].body;
    let s = d.layers(s).next().unwrap();
    let c = kalka_parts::Control::of(&d, s).unwrap();
    let t = c.tied("value").unwrap();
    assert_eq!((c.kind.id, &*t.on, &*t.off, c.lacks(&d, s).len()), ("switch", "On", "Off", 0));
    // A part taken out of the code plays nothing any more; what is left does.
    let from = Drawn { nodes: written(&d, &[s]).nodes.iter().map(|n| Some(*n)).collect(), drawing: read(&text, &[], Flow::None).unwrap() };
    let less: String = text.lines().filter(|l| !l.contains("Switch.Thumb")).map(|l| format!("{l}\n")).collect();
    put(&mut d, &from, &less.replace("w={40}", "w={44}"));
    let c = kalka_parts::Control::of(&d, s).unwrap();
    assert!(c.tied("thumb").is_none() && c.tied("value") == Some(&t.clone()))
}

#[test]
fn a_group_names_the_component_of_its_items() {
    let mut d = doc();
    put(&mut d, &Drawn::default(), "<RadioGroup.Item name=\"Choice\" w={20} h={20}><RadioGroup.Indicator w={8} h={8} /></RadioGroup.Item>");
    let text = there_and_back(&mut d, "<RadioGroup.Root name=\"Choices\" flex=\"col\"><RadioGroup.Item of=\"Choice\" /><RadioGroup.Item of=\"Choice\" /></RadioGroup.Root>");
    assert_eq!(text.matches("<RadioGroup.Item of=").count(), 2, "{text}")
}
