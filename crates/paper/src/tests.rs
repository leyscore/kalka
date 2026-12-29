// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::*;
use kalka_doc::Id;
use kalka_net::Net;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

fn open(code: &str) -> (Doc, String) {
    let c = from_code(code).unwrap();
    let html = page(&c.doc, 0);
    (c.doc, html)
}
fn page(d: &Doc, i: usize) -> String {
    boards(d, i).iter().map(|b| d.outer_html(*b)).collect::<Vec<_>>().join("\n")
}
fn boards(d: &Doc, i: usize) -> Vec<Id> {
    d.layers(d.pages()[i].body).collect()
}
fn has(html: &str, all: &[&str]) {
    for w in all {
        assert!(html.contains(w), "{w}\n{html}")
    }
}

#[test]
fn copied_code_is_layers() {
    let (d, html) = open(
        r##"import { MeshGradient } from '@paper-design/shaders-react';
/* From Paper: https://app.paper.design/file/1 */
export default function Card() {
  return (
    <div id="A1-0" layer-name="Pricing card" className="x" style={{ position: 'absolute', left: 40, top: 12, width: '320px', height: 200, display: 'flex', flexDirection: 'column', gap: 12, lineHeight: 1.5, backgroundColor: 'var(--color-ink)', WebkitFontSmoothing: 'antialiased' }}>
      <div layer-name="Title" style={{ fontSize: '24px', fontWeight: 600, whiteSpace: 'pre-wrap' }} onClick={() => go()}>Fish &amp; <span style={{ color: '#FF0000' }}>chips</span>{' '}&lt;3</div>
      {[1, 2].map(i => <p key={i}>Row {i}</p>)}
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><g clipPath="url(#a)"><path d="M0 0L9 9" strokeWidth="2" strokeLinecap="round" stroke="#fff"/></g><defs><clipPath id="a"><rect width="24" height="24"/></clipPath></defs></svg>
      <MeshGradient layer-name="Sky" speed={0.3} colors={['#ff0000', '#00ff00']} distortion={0.2} style={{ width: 100, height: 50 }} />
      <script>alert(1)</script>
    </div>
  );
}"##,
    );
    let b = boards(&d, 0);
    assert_eq!((b.len(), d.place(b[0])), (1, (40.0, 12.0)));
    has(&html, &["data-kalka-name=\"Pricing card\"", "width: 320px", "height: 200px", "flex-direction: column", "gap: 12px", "line-height: 1.5", "var(--color-ink)", "position: relative"]);
    has(&html, &["font-weight: 600", "Fish &amp; <span", "</span> &lt;3</div>", "Row 1", "Row 2", "viewBox=\"0 0 24 24\"", "clip-path=\"url(#a)\"", "stroke-width=\"2\"", "stroke-linecap=\"round\""]);
    assert!(!html.contains("alert") && !html.contains("smoothing") && !html.contains("absolute") && !html.contains("go()"), "{html}");
    let sky = d.walk(b[0]).find(|n| d.node(*n).attrs().iter().any(|a| &*a.value == "Sky")).unwrap();
    let s = kalka_shade::Shade::of(&d, sky).unwrap();
    assert_eq!((s.preset.name(), s.speed, s.colors.len(), s.param("distortion")), ("mesh-gradient", 0.3, 2, 0.2));
    let title = d.walk(b[0]).find(|n| d.node(*n).attrs().iter().any(|a| &*a.value == "Title")).unwrap();
    assert!(d.is_text_layer(title));
}

#[test]
fn layers_copied_together_get_an_artboard() {
    let (d, _) = open("<><div style={{ width: '100px', height: '40px' }}/><div style={{ width: '60px', height: '40px' }}/></>");
    assert_eq!(boards(&d, 0).iter().map(|b| d.place(*b).0).collect::<Vec<_>>(), [0.0, 180.0]);
    let (d, html) = open("<><div style={{ width: '100px' }}/><span style={{ color: 'red' }}>Hi</span></>");
    assert_eq!(boards(&d, 0).len(), 1);
    has(&html, &["Hi"]);
}

#[test]
fn what_is_no_such_code_says_so() {
    let why = |s: &str| from_code(s).err();
    assert_eq!(why("<div className=\"flex p-4\">Hi</div>"), Some(Why::Classes));
    assert_eq!(why("<div style={{ color: 'red' }}"), Some(Why::Unread));
    assert_eq!(why("const a = 1"), Some(Why::Unread));
    assert_eq!(why("while (true) {}"), Some(Why::Unread));
    assert!(is_code("<div style={{color:'red'}}/>") && !is_code("<div style=\"color:red\"></div>"));
}

#[test]
fn a_value_stays_in_its_place() {
    let (_, html) = open(r#"<div style={{ width: '10px', color: 'red; background: blue', content: '"a', '--x;y': 1, boxShadow: '0 0 4px rgb(0 0 0 / 20%)' }} layer-name={'"><script>'}><a href="javascript:x()" title="a&quot;b">k</a><img src="file:///etc/passwd" alt="no" /><img src="http://127.0.0.1:1/a.png" /></div>"#);
    has(&html, &["box-shadow: 0 0 4px rgb(0 0 0 / 20%)", "title='a\"b'", "data-kalka-name='\"><script>'", "http://127.0.0.1:1/a.png"]);
    assert!(!html.contains("blue") && !html.contains("javascript") && !html.contains("passwd"), "{html}");
}

/// What stands for the app: it answers as other tools say it does. `limit` is how many tools it lets be used.
struct Stand {
    address: String,
    asked: Arc<Mutex<Vec<(String, Value)>>>,
}
fn stand(limit: usize, old: bool, answer: fn(&str, &Value) -> Result<Vec<String>, String>) -> Stand {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/mcp", l.local_addr().unwrap());
    let asked = Arc::new(Mutex::new(vec![]));
    let said = asked.clone();
    kalka_here::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let (mut line, mut long) = (String::new(), 0);
            while r.read_line(&mut line).unwrap() > 2 {
                if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    long = n.trim().parse().unwrap()
                }
                line.clear()
            }
            let mut body = vec![0; long];
            r.read_exact(&mut body).unwrap();
            let q: Value = serde_json::from_slice(&body).unwrap();
            let takes = |all: &[&str]| json!({ "type": "object", "properties": all.iter().map(|k| (k.to_string(), json!({}))).collect::<serde_json::Map<_, _>>() });
            let result = match q["method"].as_str().unwrap() {
                "initialize" => json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "serverInfo": { "name": "paper", "version": "1" } }),
                "tools/list" if old => json!({ "tools": [{ "name": "get_basic_info", "inputSchema": takes(&[]) }, { "name": "get_jsx", "inputSchema": takes(&["nodeId", "format", "includeNodeIds"]) }] }),
                "tools/list" => json!({ "tools": [{ "name": "get_basic_info", "inputSchema": takes(&["pageId"]) }, { "name": "get_jsx", "inputSchema": takes(&["fileId", "nodeId", "styles", "expandInstances", "includeRootPositioning"]) }] }),
                "tools/call" => {
                    let (tool, with) = (q["params"]["name"].as_str().unwrap().to_string(), q["params"]["arguments"].clone());
                    let mut all = said.lock().unwrap();
                    let r = if all.len() >= limit { Err("Weekly MCP limit reached.".into()) } else { answer(&tool, &with) };
                    all.push((tool, with));
                    let text = |t: &String| json!({ "type": "text", "text": t });
                    match r {
                        Ok(t) => json!({ "content": t.iter().map(text).collect::<Vec<_>>() }),
                        Err(e) => json!({ "content": [text(&e)], "isError": true }),
                    }
                }
                _ => Value::Null,
            };
            let a = format!("event: message\ndata: {}\n\n", json!({ "jsonrpc": "2.0", "id": q["id"], "result": result }));
            write!(s, "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nmcp-session-id: s\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{a}", a.len()).unwrap()
        }
    });
    Stand { address, asked }
}
/// A file of two pages: two artboards on the one that is shown, one on the other.
fn shop(tool: &str, with: &Value) -> Result<Vec<String>, String> {
    let head = json!({ "file": { "id": "F1", "name": "Shop" }, "contentHash": {} }).to_string();
    let pages = json!([{ "id": "1-0", "name": "Home", "isActive": true }, { "id": "2-0", "name": "Kit", "isActive": false }]);
    Ok(match (tool, with["pageId"].as_str(), with["nodeId"].as_str()) {
        ("get_basic_info", Some("2-0"), _) => vec![head, json!({ "pageId": "2-0", "pages": pages, "artboards": [{ "id": "C-0", "name": "Buttons", "width": 300, "height": 200 }] }).to_string()],
        ("get_basic_info", ..) => vec![
            head,
            json!({ "pageId": "1-0", "pages": pages, "artboards": [{ "id": "A-0", "name": "Phone", "width": 390, "height": 844 }, { "id": "B-0", "name": "Desktop", "width": 1440, "height": 900 }],
                "tokens": { "items": [{ "name": "--color-ink", "value": "#112233" }, { "name": "--color-text", "value": "var(--color-ink)" }, { "name": "--radius", "value": "8px" }, { "name": "--font-body", "value": "Inter" }] } })
            .to_string(),
        ],
        ("get_jsx", _, Some("B-0")) => vec![head, "import CA1 from 'paper:components/Ca1';\n\n(<div style={{ width: 'fit-content', height: '100%' }}><CA1 label=\"x\" /></div>)".into()],
        ("get_jsx", _, Some(id)) => vec![head, format!("/* {id} */\n<div id=\"{id}\" style={{{{ left: '20px', top: '-30px', width: '390px', color: 'var(--color-text)', borderRadius: 'var(--radius)' }}}}>{id}</div>")],
        _ => return Err("Unknown tool".into()),
    })
}

#[test]
fn the_open_file_comes_from_the_app() {
    let s = stand(99, false, shop);
    let c = from_app(&Net::new(), &s.address).unwrap();
    let d = &c.doc;
    assert_eq!((&*d.name, c.artboards, c.left, c.missing), ("Shop", 3, 0, 0));
    assert_eq!(d.pages().iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Home", "Kit"]);
    let b = boards(d, 0);
    assert_eq!((d.place(b[0]), d.place(b[1])), ((20.0, -30.0), (490.0, 0.0)));
    has(&d.outer_html(b[0]), &["data-kalka-name=\"Phone\"", "width: 390px", "height: 844px", "var(--color-text)", "box-sizing: border-box"]);
    // One that grows with what it holds stays so; a share of nothing is its size there.
    has(&d.outer_html(b[1]), &["data-kalka-name=\"Desktop\"", "width: fit-content", "height: 900px", "data-kalka-name=\"CA1\""]);
    has(&page(d, 1), &["Buttons", "C-0"]);
    let v = Variables::of(d);
    let all: Vec<_> = v.collections[0].variables.iter().map(|x| (x.name.as_str(), x.kind, x.prop.as_str(), x.values[0].as_str())).collect();
    assert_eq!(all[0], ("color/ink", VariableKind::Color, "--color-ink", "#112233"));
    assert_eq!(all[1], ("color/text", VariableKind::Color, "--color-text", "var(--color-ink)"));
    assert_eq!((all[2].0, all[2].1, all[3].0, all[3].1), ("radius", VariableKind::Number, "font-body", VariableKind::Text));
    // One question for each page and for each artboard, no more.
    let asked = s.asked.lock().unwrap();
    assert_eq!(asked.len(), 5);
    assert_eq!(asked[1].1, json!({ "nodeId": "A-0", "styles": "inline", "expandInstances": true, "includeRootPositioning": true, "fileId": "F1" }));
}

#[test]
fn an_older_app_is_asked_as_it_understands() {
    let s = stand(99, true, shop);
    let c = from_app(&Net::new(), &s.address).unwrap();
    assert_eq!((c.artboards, c.left), (2, 1), "it gives no page but the one it shows");
    assert_eq!(s.asked.lock().unwrap()[1].1, json!({ "nodeId": "A-0", "format": "inline-styles" }));
}

#[test]
fn what_came_before_the_limit_is_kept() {
    let s = stand(2, false, shop);
    let c = from_app(&Net::new(), &s.address).unwrap();
    assert_eq!((c.artboards, c.left), (1, 2));
    assert_eq!(s.asked.lock().unwrap().len(), 3, "nothing more is asked once it says no");
    let none = stand(0, false, shop);
    assert_eq!(from_app(&Net::new(), &none.address).err(), Some(Why::Limit));
}

#[test]
fn it_says_what_to_do_when_there_is_nothing() {
    let no = |s: Stand| from_app(&Net::new(), &s.address).err();
    assert_eq!(no(stand(9, false, |_, _| Err("Open a Paper file first.".into()))), Some(Why::NoFile));
    assert_eq!(no(stand(9, false, |_, _| Ok(vec![json!({ "pageId": "1", "artboards": [] }).to_string()]))), Some(Why::Empty));
    assert_eq!(no(stand(9, false, |_, _| Ok(vec!["[1, 2".into()]))), Some(Why::Unread));
    let gone = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    assert_eq!(from_app(&Net::new(), &format!("http://{gone}/mcp")).err(), Some(Why::Closed));
}
