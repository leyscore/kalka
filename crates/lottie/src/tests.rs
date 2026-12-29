// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use serde_json::json;

fn file(layers: &Json, more: &Json) -> Lottie {
    let mut j = json!({"w": 100, "h": 50, "fr": 10, "ip": 0, "op": 20, "layers": layers});
    j.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    Lottie::read(j.to_string().as_bytes()).unwrap()
}
fn at(l: &Lottie, secs: f64) -> String {
    l.svg(Duration::from_secs_f64(secs), 200.0)
}
fn square(more: &Json) -> Json {
    let mut j = json!({"ty": 4, "ip": 0, "op": 20, "ks": {}, "shapes": [{"ty": "gr", "it": [{"ty": "rc", "p": {"k": [10, 10]}, "s": {"k": [20, 20]}, "r": {"k": 0}}, {"ty": "fl", "c": {"k": [1, 0, 0, 1]}, "o": {"k": 50}}, {"ty": "tr"}]}]});
    j.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    j
}

#[test]
fn a_shape_goes_where_its_layer_does() {
    let l = file(&json!([square(&json!({"parent": 7})), {"ty": 3, "ind": 7, "op": 20, "ks": {"p": {"k": [{"t": 0, "s": [0, 0]}, {"t": 10, "s": [50, 0]}]}}}]), &json!({}));
    assert_eq!(l.long(), Duration::from_secs(2));
    let s = at(&l, 0.5);
    assert!(s.starts_with("<svg") && s.contains("width=\"200\" height=\"100\" viewBox=\"0 0 100 50\""), "{s}");
    assert!(s.contains("matrix(1.00000 0.00000 0.00000 1.00000 25.000 0.000)") && s.contains("#ff0000") && s.contains("fill-opacity=\"0.500\""), "{s}")
}
#[test]
fn a_layer_shows_only_in_its_time_and_through_its_matte() {
    let l = file(&json!([square(&json!({"td": 1})), square(&json!({"tt": 2, "op": 10}))]), &json!({}));
    assert!(at(&l, 0.1).contains("<mask") && !at(&l, 1.5).contains("<path"));
    let l = file(&json!([square(&json!({"masksProperties": [{"mode": "s", "inv": false, "o": {"k": 100}, "pt": {"k": {"c": true, "v": [[0, 0], [9, 0], [9, 9]], "i": [[0, 0], [0, 0], [0, 0]], "o": [[0, 0], [0, 0], [0, 0]]}}}]}))]), &json!({}));
    assert!(at(&l, 0.0).contains("#000"))
}
#[test]
fn letters_of_the_file_come_one_after_another() {
    let letter = |c: &str| json!({"ch": c, "fFamily": "F", "style": "Bold", "w": 50, "data": {"shapes": [{"ty": "gr", "it": [{"ty": "sh", "ks": {"k": {"c": true, "v": [[0, 0], [9, 0], [9, 9]], "i": [[0, 0], [0, 0], [0, 0]], "o": [[0, 0], [0, 0], [0, 0]]}}}]}]}});
    let more = json!({"fonts": {"list": [{"fName": "F-Bold", "fFamily": "F", "fStyle": "Bold"}]}, "chars": [letter("a"), letter("b")]});
    let text = |t: &str| json!([{"ty": 5, "op": 20, "ks": {}, "t": {"d": {"k": [{"t": 0, "s": {"t": t, "f": "F-Bold", "s": 20, "fc": [0, 0, 1], "j": 0}}]}, "m": {}, "a": [{"s": {"b": 1, "sh": 1, "r": 1, "a": {"k": 100}, "s": {"k": [{"t": 0, "s": [0]}, {"t": 10, "s": [100]}]}, "e": {"k": 100}}, "a": {"o": {"k": 0}}}]}}]);
    let l = file(&text("a b"), &more);
    let seen = |t| at(&l, t).matches("<path").count();
    assert_eq!((seen(0.0), seen(0.4), seen(1.0)), (0, 1, 2));
    // A letter that is not there: all of it as a font writes it, and nothing of it is code.
    let s = at(&file(&text("a<b"), &more), 1.0);
    assert!(s.contains(">a&lt;b</text>") && s.contains("font-weight=\"700\""), "{s}")
}
#[test]
fn broken_files_are_not_read_and_do_not_go_on_forever() {
    assert!([&b""[..], b"{}", b"[]", b"{\"w\":1,\"h\":1,\"fr\":0,\"op\":9,\"layers\":[]}"].iter().all(|b| Lottie::read(b).is_none()));
    // An animation in itself, many times.
    let inner = json!([{"ty": 0, "refId": "a", "op": 20, "w": 9, "h": 9, "ks": {}}, {"ty": 0, "refId": "a", "op": 20, "w": 9, "h": 9, "ks": {}}, square(&json!({}))]);
    let l = file(&inner, &json!({"assets": [{"id": "a", "layers": inner}]}));
    assert!(at(&l, 0.0).len() < 40 << 20);
    // Every value replaced by another kind, one at a time.
    let whole = json!({"w": 100, "h": 50, "fr": 10, "op": 20, "layers": [square(&json!({"ef": [], "tt": 1})), square(&json!({"ind": 1, "parent": 1, "td": 1}))]});
    let mut ways = vec![];
    fn walk(j: &Json, at: &str, out: &mut Vec<String>) {
        out.push(at.into());
        match j {
            Json::Object(o) => o.iter().for_each(|(k, v)| walk(v, &format!("{at}/{k}"), out)),
            Json::Array(a) => a.iter().enumerate().for_each(|(k, v)| walk(v, &format!("{at}/{k}"), out)),
            _ => {}
        }
    }
    walk(&whole, "", &mut ways);
    for w in ways {
        for new in [json!(null), json!(-1e300), json!("x"), json!([]), json!([[]]), json!({"k": [{"t": 0}]})] {
            let mut j = whole.clone();
            *j.pointer_mut(&w).unwrap() = new;
            if let Some(l) = Lottie::read(j.to_string().as_bytes()) {
                at(&l, 0.3);
            }
        }
    }
}
