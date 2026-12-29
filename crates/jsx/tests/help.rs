// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the code panel shows around the code.
use kalka_jsx::*;

fn inks(code: &str, l: Language) -> Vec<(&str, Ink)> {
    tints(code, l).iter().map(|t| (&code[t.from..t.to], t.ink)).collect()
}
fn offered(code: &str) -> Vec<&'static str> {
    offers(code, code.len()).names
}

#[test]
fn each_piece_has_its_colour() {
    use Ink::*;
    assert_eq!(
        inks("const n = 1 < 2 // é\n<Frame w={4}>if 3 {`a`}</Frame>", Language::Jsx),
        [
            ("const", Keyword), ("1", Number), ("2", Number), ("// é", Comment), ("<", Soft), ("Frame", Tag), ("=", Soft), ("{", Soft), ("4", Number), ("}", Soft), (">", Soft), ("{", Soft), ("`a`", Text), ("}", Soft), ("</", Soft), ("Frame", Tag), (">", Soft)
        ]
    );
    // After a list drawn in the code, words are words and code is code.
    let after = "<A>{l.map((x) => <B k=\"1\" />)} 5</A>\nlet z = 6";
    assert_eq!(inks(after, Language::Jsx).iter().filter(|i| i.1 == Number || i.1 == Keyword).map(|i| i.0).collect::<Vec<_>>(), ["let", "6"]);
    assert_eq!(
        inks("<!-- a --><p class=\"b\">1 < 2</p><style>.a:hover { top: 1.5px }</style>", Language::Html),
        [
            ("<!-- a -->", Comment), ("<", Soft), ("p", Tag), ("=", Soft), ("\"b\"", Text), (">", Soft), ("</", Soft), ("p", Tag), (">", Soft), ("<", Soft), ("style", Tag), (">", Soft), (".a", Tag), ("hover", Tag), ("{", Soft), (":", Soft), ("1.5px", Number), ("}", Soft), ("</", Soft), ("style", Tag), (">", Soft)
        ]
    );
    assert_eq!(inks("@media print { a { color: #fff; } }", Language::Css).iter().filter(|i| i.1 != Soft).map(|i| i.0).collect::<Vec<_>>(), ["@media", "print", "a", "#fff"]);
}

#[test]
fn half_written_code_never_fails() {
    let whole = "const Card = ({a}) => <Frame w={200} bg=\"#fff\" fills={[linearGradient(['é', 1])]}>é {`x${a}`} /* c */ <svg><path d='M0'/></svg></Frame>\n<Card a={1 < 2} />";
    for i in (0..=whole.len()).filter(|i| whole.is_char_boundary(*i)) {
        let code = &whole[..i];
        for l in [Language::Jsx, Language::Html, Language::Css] {
            let mut last = 0;
            for t in tints(code, l) {
                assert!(t.from >= last && t.to > t.from && code.get(t.from..t.to).is_some(), "{l:?} {t:?} in {code}");
                last = t.to
            }
        }
        flags(code);
        offers(code, i);
        element_at(code, i);
    }
}

#[test]
fn names_are_offered_where_they_can_go() {
    assert_eq!(offered("<Fr"), ["Frame"]);
    assert_eq!(offered("<Frame rou")[0], "rounded");
    assert_eq!(offered("<Frame fills={[lin"), ["linearGradient"]);
    assert_eq!(offered("<Switch.T")[0], "Switch.Thumb");
    assert!(offered("<").contains(&"Frame") && offered("<Frame></").contains(&"Frame"));
    for none in ["<Frame bg=\"re", "<Text>wi", "<svg wi", "<Frame ", "<Frame", "lin", "// <Fr", "a < Fr"] {
        assert!(offered(none).is_empty(), "{none}: {:?}", offered(none))
    }
}

#[test]
fn what_nobody_knows_is_pointed_out() {
    let said = |code: &str| flags(code).iter().map(|f| (code[f.from..f.to].to_string(), f.line, f.bad)).collect::<Vec<_>>();
    assert_eq!(said("const Card = () => <Frame />\n<Frame wdth={2} w={3}><Crad /><Card a=\"b\" /></Frame>"), [("wdth".to_string(), 2, false), ("Crad".to_string(), 2, false)]);
    assert_eq!(said("<Frame w={2}><svg viewBox=\"0 0 9 9\"><path d=\"M0 0\" /></svg><Instance of=\"A\" Size=\"L\" /><Switch.Root hue={1} /></Frame>"), [("hue".to_string(), 1, false)]);
    assert_eq!(said("<Frame>\n  <Text>Hi</Text>\n"), [(">".to_string(), 2, true)]);
    let code = "<Frame>\n  <Text>Hi</Text><Text>Yo</Text>\n</Frame>";
    assert_eq!(element_at(code, 2), Some(0));
    assert_eq!(element_at(code, code.find("Yo").unwrap()), code.rfind("<Text>"));
    assert_eq!(element_at("<Frame", 3), None)
}

#[test]
fn the_guide_says_what_works() {
    let code = GUIDE.split("```").nth(1).unwrap().strip_prefix("jsx").unwrap();
    assert_eq!(read(code, &[], Flow::None).unwrap().layers.len(), 7);
    assert!(flags(code).is_empty(), "{:?}", flags(code))
}
