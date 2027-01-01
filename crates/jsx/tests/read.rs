// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Code as people and models write it, down to the CSS of its layers.
use kalka_jsx::*;

fn tokens() -> Vec<Token> {
    vec![Token { id: "v1".into(), name: "brand/primary".into(), css: "--brand-primary".into() }]
}
/// The drawing as one line a layer: its tag, its name, its CSS, its words.
fn shown(code: &str) -> String {
    let d = match read(code, &tokens(), Flow::None) {
        Ok(d) => d,
        Err(e) => return format!("line {}: {}", e.line, e.why),
    };
    let line = |l: &Layer| {
        let mut s = l.tag.clone();
        s += &if l.kind.is_empty() { String::new() } else { format!(":{}", l.kind) };
        s += &if l.name.is_empty() { String::new() } else { format!(" ({})", l.name) };
        l.css.0.iter().for_each(|(n, v)| s += &format!(" {n}={v};"));
        s + &if l.words.is_empty() { String::new() } else { format!(" '{}'", l.words) }
    };
    d.layers.iter().map(line).collect::<Vec<_>>().join("\n")
}
fn first(code: &str) -> String {
    shown(code).lines().next().unwrap_or("").into()
}
#[track_caller]
fn has(all: &str, parts: &[&str]) {
    for p in parts {
        assert!(all.contains(p), "no `{p}` in\n{all}")
    }
}

#[test]
fn a_card_with_a_row_in_it() {
    let s = shown(
        r##"
        <Frame name="Card" w={320} h="hug" bg="#ffffff" rounded={12} flex="col" gap={8} p={16} px={20}>
          <Text w="fill" size={14} weight="bold" color="#111">
            Two lines
            of &amp; text
          </Text>
          <Frame flex="row" justify="between" items="center" w="fill"><Rectangle w={8} h={8} bg="red" /></Frame>
          <Text>As wide as its words</Text>
        </Frame>"##,
    );
    has(
        &s,
        &[
            "div (Card) width=320px; display=flex; flex-direction=column; gap=8px; align-items=flex-start; padding=16px 20px; background=#ffffff; border-radius=12px;",
            "span align-self=stretch; font-size=14px; font-weight=700; color=#111; 'Two lines of & text'",
            "div align-self=stretch; display=flex; flex-direction=row; justify-content=space-between; align-items=center;",
            "div:rectangle width=8px; flex-shrink=0; height=8px; background=red;",
            "span align-self=flex-start; 'As wide as its words'",
        ],
    )
}

#[test]
fn code_repeats_and_chooses() {
    let s = shown(
        r##"
        import React from "react"
        const days = ["Mon", "Tue"];
        function Label({ of = "none", ...rest }) { if (of === "none") return null; return <Text {...rest}>{of}</Text> }
        const Pill = ({ label, on }) => <Frame p={4} bg={on ? "#000" : "#fff"}><Label of={label} /><Label /></Frame>;
        export default <Frame flex="row">
          {/* one a day */}
          {days.map((day, i) => <Pill key={i} label={`${day.toUpperCase()} ${i + 1}/${days.length}`} on={i === 0} />)}
          {Array.from({ length: 3 }, (_, i) => i * 2).filter((n) => n > 0).map((n) => <Rectangle w={n} h={Math.max(n, 3)} />)}
          {false && <Text>never</Text>}
        </Frame>"##,
    );
    has(&s, &["'MON 1/2'", "'TUE 2/2'", "background=#000;", "background=#fff;", "width=2px; flex-shrink=0; height=3px;", "width=4px; flex-shrink=0; height=4px;"]);
    assert!(!s.contains("never") && s.lines().count() == 7, "{s}");
    // What it brings in, named over several lines, with and without an end.
    for end in ["", ";"] {
        has(&shown(&format!("import {{\n  Frame,\n  Text as Words, // the letters\n}} from '@kalka/react'{end}\nimport './a.css'{end}\nexport default () => <Text>Here</Text>")), &["'Here'"])
    }
    // A component alone, as a module exports it.
    has(&shown("export default function App() { const [a, , b = 3] = [1]; return <Text>{a + b}</Text> }"), &["'4'"]);
    has(&shown("const App = ({ a = { b: 2 } }) => { const { b: c, ...rest } = a; return <Text>{c}</Text> }"), &["'2'"])
}

#[test]
fn values_are_those_of_javascript() {
    for (code, is) in [
        ("0.1 + 0.2", "0.3"),
        ("1/3", "0.3333333333"),
        ("-5", "-5"),
        ("1240.5.toLocaleString()", "1,240.5"),
        ("1234567..toLocaleString()", "1,234,567"),
        ("(2.345).toFixed(1)", "2.3"),
        ("(1.005).toFixed(2)", "1.01"),
        ("7 % 3 + 2 ** 3 ** 1", "9"),
        ("'5'.padStart(2, '0')", "05"),
        ("[3,1].concat([2]).join('-')", "3-1-2"),
        ("[3,1,20].sort((a, b) => b - a).join()", "20,3,1"),
        ("[3,1,20].sort().join()", "1,20,3"),
        ("null ?? 'x'", "x"),
        ("({ a: { b: 1 } }).a.b", "1"),
        ("({ a: 1 }).c?.d.e(3) ?? 'gone'", "gone"),
        ("'a,b'.split(',').length", "2"),
        ("[...'héé'].reverse().join('')", "ééh"),
        ("Object.entries({ a: 1, b: 2 }).map(([k, v]) => k + v).join(' ')", "a1 b2"),
        ("[1,2,3].reduce((a, b) => a + b, 10)", "16"),
        ("typeof 3 + (1 < 2) + !0", "numbertruetrue"),
        ("'\\u{1F600}\\uD83D\\uDE00\\x41'", "😀😀A"),
        ("`a${`b${1}`}`", "ab1"),
        ("[1,2,3].at(-1) + '' + 'abc'.slice(-2) + 1e3 + 0xff", "3bc1000255"),
        ("true && 0 || 'or'", "or"),
        ("Math.round(2.5) + Math.min(...[4, 3])", "6"),
    ] {
        assert_eq!(first(&format!("<Text>{{{code}}}</Text>")), format!("span '{is}'"), "{code}")
    }
}

#[test]
fn places_paints_and_effects() {
    for (code, is) in [
        ("<Frame w={10} h={10} shadow=\"0 4 8 rgba(0, 0, 0, 0.2), inset 0 1 0 #fff\" />", "div width=10px; height=10px; box-shadow=0px 4px 8px rgba(0, 0, 0, 0.2), inset 0px 1px 0px #fff;"),
        ("<Frame fills={[linearGradient([['#f00', 0], ['#00f', 1]])]} />", "div background=linear-gradient(90deg, #f00 0%, #00f 100%);"),
        ("<Frame fills={['#fff', '#0002', radialGradient([['#f00', 0]])]} />", "div background=radial-gradient(#f00 0%), linear-gradient(#0002, #0002), #fff;"),
        ("<Frame bg={designVar('brand/primary')} opacity={0.5} />", "div background=var(--brand-primary); opacity=0.5;"),
        ("<Frame bg={{ r: 1, g: 0.5, b: 0, a: 0.5 }} />", "div background=#ff800080;"),
        ("<Ellipse w={4} h={4} stroke=\"#123\" strokeWidth={2} />", "div:ellipse width=4px; height=4px; border=2px solid #123; border-radius=50%;"),
        ("<Frame stroke=\"red\" strokeWeights={{ bottom: 1 }} />", "div border-width=0px 0px 1px 0px; border-style=solid; border-color=red;"),
        ("<Frame effects={[layerBlur({ radius: 4 }), dropShadow({ color: 'red', offset: { x: 1, y: 2 }, radius: 3 })]} />", "div box-shadow=1px 2px 3px 0px red; filter=blur(4px);"),
        ("<Frame style={{ backgroundColor: 'red', borderRadius: '8px' }} />", "div background=red; border-radius=8px;"),
        ("<Text font=\"Open Sans\" weight=\"Semi Bold\" maxLines={2}>a</Text>", "span font-family=\"Open Sans\"; font-weight=600; display=-webkit-box; -webkit-box-orient=vertical; -webkit-line-clamp=2; overflow=hidden; 'a'"),
        ("<Text w={9} textAutoResize=\"width\" text=\"a\" />", "span 'a'"),
        ("<Grid />", "line 1: `<Grid>` is not a layer. Use Frame, Text, Rectangle, Ellipse…"),
    ] {
        assert_eq!(first(code), is)
    }
    has(&shown("<Frame w={50} h={50}><Text x={4} y={6}>a</Text></Frame>"), &["position=relative;", "position=absolute; left=4px; top=6px;"]);
    has(&shown("<Frame grid columns={3} gap={4}><Frame colSpan={2} /><Frame col={1} row={2} /></Frame>"), &["grid-template-columns=repeat(3, minmax(0, 1fr)); gap=4px;", "grid-column=span 2;", "grid-column=1; grid-row=2;"]);
    has(&shown("<Star w={10} h={10} bg=\"red\" points={4} />"), &["svg:star width=10px; height=10px; '<svg viewBox=\"0 0 10 10\"><polygon points=\"5,0 "])
}

#[test]
fn what_is_wrong_is_said_with_its_line() {
    let starts = |code: &str, is: &str| assert!(shown(code).starts_with(is), "{code}: {}", shown(code));
    starts("<Frame>\n  <Text>a</Frame>", "line 2: `<Text>` is closed by `</Frame>`.");
    starts("<Frame w={} />", "line 1: ");
    starts("<Frame\n  w={size}\n/>", "line 2: `size` is not known.");
    starts("", "line 1: There is no layer");
    starts("<Frame", "line 1: ");
    starts("<Frame>\n<Text>a</Text>", "line 2: `<Frame>` is not closed.");
    starts("<Frame>{[1,2].map(}</Frame>", "line 1: ");
    starts("<Text>{\"abc}</Text>", "line 1: A quote does not end.");
    starts("const a = 1 b", "line 1: `b` is not expected here.");
    starts("const l = []; l.push(1)", "line 1: `push` would change a list");
    starts("<Frame bg={designVar('no')} />", "line 1: The document has no variable `no`.")
}

#[test]
fn code_from_anywhere_ends() {
    let ends = |code: String| assert!(shown(&code).starts_with("line 1: "), "{}", &code[..60.min(code.len())]);
    ends("(() => { const f = () => f(); return f() })()".into());
    ends("const f = (n) => <Frame>{f(n + 1)}</Frame>; f(0)".into());
    ends("Array.from({ length: 20000 }).reduce((a) => [a], 1)".into());
    ends("Array.from({ length: 20000 }).reduce((a) => <Frame>{a}</Frame>, 1)".into());
    ends("Array.from({ length: 90 }).reduce((a) => a + a, 'x')".into());
    ends("Array.from({ length: 90 }).reduce((a) => [...a, ...a], [1])".into());
    ends("const l = Array.from({ length: 20000 }); l.map(() => l.map(() => 1))".into());
    ends("Array(1e9)".into());
    for c in ["(", "[", "{", "<a>", "!", "a?.(", "`${", "a?", "({a:", "([", "(a=", "<a b={", "if(1)", "-", "2**"] {
        ends(c.repeat(20_000))
    }
    ends(format!("1{}", "+1".repeat(100_000)));
    ends(format!("a{}", ".a".repeat(100_000)));
}

#[test]
fn half_written_code_never_breaks() {
    let code = "const a = (b, { c = `x${1}` }) => [b, c]; // é\n<Frame name='é' {...{ w: 2 }}>é {a?.(1, {})[0] ? 'ü\\n' : 3.5e1}<svg viewBox=\"0 0 1 1\" /></Frame>";
    for i in (0..=code.len()).filter(|i| code.is_char_boundary(*i)) {
        shown(&code[..i]);
        shown(&code[i..]);
    }
    assert!(!shown(code).starts_with("line"), "{}", shown(code))
}

#[test]
fn several_layers_side_by_side_and_a_drawing() {
    let s = shown("<Frame name=\"A\" />\n<Frame name=\"B\"><svg viewBox=\"0 0 4 2\" size={20}><path d=\"M0 0h4\" strokeWidth={2} fill=\"none\" onClick=\"x\" /><script>1</script></svg></Frame>\n");
    has(&s, &["(A)", "(B)", "width=20px; height=10px;", "<svg viewBox=\"0 0 4 2\"><path d=\"M0 0h4\" stroke-width=\"2\" fill=\"none\"></path></svg>"]);
    // A layer may begin on the line after a list of them, and a comparison may go on there.
    let d = read("[1, 2].map(i => <Frame w={i} h={1} />)\n<Text>été</Text>\nconst small = 1\n  < 2", &[], Flow::None).unwrap();
    assert_eq!(d.roots.len(), 3);
    // CSS that would say more than its property is not said.
    assert_eq!(first("<Frame bg=\"red; position: fixed\" w={1} />"), "div width=1px;")
}

#[test]
fn icons_and_vectors() {
    let mut d = read("<Frame flex=\"row\"><Icon name=\"lucide:heart\" size={20} color=\"#f00\" label=\"Like\" /><Vector w={40} h={30} fill=\"#ff0000\" name=\"Wave\" /></Frame>", &[], Flow::None).unwrap();
    assert_eq!(d.dress(&[]), ["lucide:heart"]);
    assert!(d.dress(&[("lucide:heart".into(), "<svg/>".into())]).is_empty());
    assert_eq!((&*d.layers[1].name, &*d.layers[1].words, d.layers[1].css.get("width"), d.layers[1].css.get("color")), ("Like", "<svg/>", "20px", "#f00"));
    assert_eq!((&*d.layers[2].name, &*d.layers[2].words), ("Wave", "<svg><path d=\"\" fill=\"#ff0000\"/></svg>"));
    assert!(shown("<Icon name=\"heart\" />").starts_with("line 1: An `Icon` says"))
}

#[test]
fn what_css_cannot_say_and_what_follows_a_variable() {
    let d = read(
        "<Frame w={100} h={50} stroke=\"#FF0000\" strokeWidth={4} strokeAlign=\"center\" strokeDash={[12, 8]} cornerSmoothing={0.6} reverseZIndex mask=\"luminance\" bind={{ 'strokes/0/color': 'v1', width: designVar('brand/primary') }} />",
        &tokens(),
        Flow::None,
    )
    .unwrap();
    let l = &d.layers[0];
    assert_eq!((l.css.get("outline"), l.css.get("outline-offset")), ("4px dashed #FF0000", "-2px"));
    let fields: Vec<String> = l.fields.iter().map(|f| format!("{}={}", f.0, f.1)).collect();
    assert_eq!(fields.join(" "), "cornerSmoothing=0.6 isMask=true maskType=\"LUMINANCE\" itemReverseZIndex=true");
    let to = "var(--brand-primary)".to_string();
    assert_eq!(l.bound, [Bound { css: "outline-color", to: to.clone(), plain: "#FF0000".into() }, Bound { css: "width", to, plain: "100px".into() }]);
    assert!(shown("<Frame bind={{ nope: 'v1' }} />").contains("cannot tie `nope`"))
}

#[test]
fn components_and_what_they_are_given() {
    let code = "<ComponentSet name=\"B\" properties={[{ id: 'p', name: 'Label', type: 'TEXT', defaultValue: 'Go' }]}><Component name=\"Size=S\"><Text propertyRefs={[{ propertyId: 'p', field: 'TEXT' }]}>Go</Text></Component></ComponentSet>\n<Instance of=\"B\" x={3} label=\"Stop\" properties={{ Size: 'S' }} />";
    let d = read(code, &[], Flow::None).unwrap();
    assert_eq!(d.layers.iter().map(|l| l.kind).collect::<Vec<_>>(), ["component-set", "component", "", "instance"]);
    assert_eq!(d.layers[2].fields[0].1.to_string(), r#"[{"field":"TEXT","propertyId":"p"}]"#);
    assert_eq!(d.layers[3].given, [("Size".to_string(), "S".to_string()), ("label".into(), "Stop".into())]);
    assert!(shown(&code.replace("propertyId: 'p'", "propertyId: 'q'")).contains("no property `q`"));
    assert!(shown(&code.replace("'TEXT' }]}>Go", "'VISIBLE' }]}>Go")).contains("cannot set VISIBLE"))
}

#[test]
fn controls_and_their_parts() {
    let d = read("<Tabs.Root name=\"T\" modelValue=\"Tab\" flex=\"col\"><Tabs.List flex=\"row\"><Tabs.Trigger><Text>A</Text></Tabs.Trigger></Tabs.List>\n<Tabs.Content name=\"One\" /> <Tabs.Content name=\"Two\" /></Tabs.Root>", &[], Flow::None).unwrap();
    assert_eq!(d.layers[0].control.as_ref().unwrap().to_string(), r#"{"kind":"tabs","values":{"value":"Tab"}}"#);
    let of = |name: &str| d.layers.iter().find(|l| l.name == name).unwrap();
    assert_eq!((of("List").slot, of("Panels").slot, of("Panels").kids.len()), ("list", "panels", 2));
    assert_eq!((of("One").hidden, of("Two").hidden), (false, true));
    let d = read("<RadioGroup.Root name=\"Pick\"><RadioGroup.Item of=\"Dot\" /><RadioGroup.Item of=\"Dot\" /></RadioGroup.Root>", &[], Flow::None).unwrap();
    assert_eq!((d.layers[1].slot, d.layers[1].kids.len(), d.layers[2].kind), ("items", 2, "instance"));
    let d = read("<Slider.Root min={0} max={10} modelValue={{ property: 'V' }}><Slider.Track /></Slider.Root>", &[], Flow::None).unwrap();
    assert_eq!(d.layers[0].control.as_ref().unwrap().to_string(), r#"{"kind":"slider","values":{"value":{"property":"V"}},"numbers":{"value":{"min":0,"max":10}}}"#);
    assert_eq!(shown("<Switch.Thumb />"), "line 1: `<Switch.Thumb>` must be inside its Root.");
    assert!(shown("<Switch.Nope />").contains("is not a layer"))
}

#[test]
fn a_line_needs_no_semicolon() {
    for before in ["const A = () => <Frame />", "const f = (x) => x", "const b = 1; const a = b", "const a = 'x'", "const a = [1]", "const f = function (x) { return x }", "const f = x => { return x }", "const f = x => (x)"] {
        for l in ["\n", " // c\n"] {
            let d = read(&format!("{before}{l}<Frame name=\"Last\" />"), &[], Flow::None);
            assert!(d.is_ok_and(|d| d.roots.len() == 1), "{before}")
        }
    }
}
