// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The three ways of services, against one that says what we tell it to. No model is asked.
use kalka_chat::{Answer, Ask, How, Mind, News, Picture, Talk, Why};
use kalka_prefs::{Served, Speech};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const SOON: Duration = Duration::from_secs(20);

/// What to answer: its status, headers, and pieces with a pause before each.
struct Say(u16, &'static str, Vec<(u64, String)>);

/// Answers each request with the next of `all`; gives what was asked.
fn service(all: Vec<Say>) -> (String, Receiver<(String, Value)>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}/v1", l.local_addr().unwrap());
    let (tell, asked) = channel();
    let all = Arc::new(Mutex::new(all.into_iter()));
    std::thread::spawn(move || {
        for c in l.incoming().flatten() {
            let (tell, all) = (tell.clone(), all.clone());
            std::thread::spawn(move || {
                let mut c = c;
                let mut r = BufReader::new(c.try_clone().unwrap());
                loop {
                    let (mut head, mut long) = (String::new(), 0);
                    loop {
                        let mut line = String::new();
                        if r.read_line(&mut line).unwrap_or(0) == 0 {
                            return;
                        }
                        if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                            long = n.trim().parse().unwrap()
                        }
                        if line == "\r\n" {
                            break;
                        }
                        head.push_str(&line)
                    }
                    let mut body = vec![0; long];
                    r.read_exact(&mut body).unwrap();
                    let _ = tell.send((head, serde_json::from_slice(&body).unwrap_or(Value::Null)));
                    let Some(Say(status, headers, pieces)) = all.lock().unwrap().next() else { return };
                    write!(c, "HTTP/1.1 {status} X\r\n{headers}transfer-encoding: chunked\r\n\r\n").unwrap();
                    let mut cut = false;
                    for (wait, p) in pieces {
                        std::thread::sleep(Duration::from_millis(wait));
                        cut = p == "CUT";
                        if cut || write!(c, "{:x}\r\n{p}\r\n", p.len()).and_then(|_| c.flush()).is_err() {
                            break;
                        }
                    }
                    if cut || write!(c, "0\r\n\r\n").is_err() {
                        return;
                    }
                }
            });
        }
    });
    (at, asked)
}
fn events(all: &[Value]) -> Vec<(u64, String)> {
    all.iter().map(|v| (0, format!("event: {}\ndata: {v}\n\n", v["type"].as_str().unwrap_or("x")))).collect()
}

fn how() -> How {
    let tools = json!([{ "name": "write_html", "description": "Draw", "inputSchema": { "type": "object", "properties": { "html": { "type": "string" } } }, "_meta": {} }]);
    How { system: "You draw.".into(), tools, effort: String::new(), steps: 0, folder: std::env::temp_dir().join("kalka-chat"), kalka: "kalka".into(), talk: 1, resume: None, skills: false, eyes: None, hands: Default::default(), services: vec![] }
}
fn talk(at: &str, speech: Speech) -> Talk {
    let served = Served { id: "a".into(), address: at.into(), speech, model: "m".into(), sees: true, ..Default::default() };
    Talk::start(Mind::Key { served, key: Some("sk".into()) }, how(), Arc::new(|| {})).unwrap()
}
#[derive(Default, Debug)]
struct Seen {
    said: String,
    thought: String,
    writing: Vec<String>,
    calls: Vec<(String, Value)>,
    forgot: Vec<String>,
    again: usize,
    read: i64,
    over: Option<Option<Why>>,
}
/// Follows a turn to its end; every tool answers with a picture.
fn follow(t: &Talk) -> Seen {
    let (mut s, until) = (Seen::default(), Instant::now() + SOON);
    while s.over.is_none() && Instant::now() < until {
        match t.wait(Duration::from_millis(100)) {
            Some(News::Said(w)) => s.said.push_str(&w),
            Some(News::Thought(w)) => s.thought.push_str(&w),
            Some(News::Writing { args, .. }) => s.writing.push(args["html"].as_str().unwrap().into()),
            Some(News::Call { tool, args, reply, .. }) => {
                s.calls.push((tool, args));
                reply.send(Answer { text: "Drawn.".into(), pictures: vec![b"foo".to_vec()], failed: false }).unwrap()
            }
            Some(News::Forget(f)) => s.forgot.extend(f),
            Some(News::Again) => {
                s.again += 1;
                s.said.clear()
            }
            Some(News::Used(u)) => s.read += u.read,
            Some(News::Over(w)) => s.over = Some(w),
            _ => {}
        }
    }
    s
}
fn ask(text: &str) -> Ask {
    Ask { text: text.into(), pictures: vec![Picture { kind: "image/png", bytes: b"foob".to_vec() }], around: "Empty.".into() }
}

fn start() -> Value {
    json!({ "type": "message_start", "message": { "usage": { "input_tokens": 5, "cache_read_input_tokens": 90, "output_tokens": 1 } } })
}
fn call(i: u64, id: &str, pieces: &[&str]) -> Vec<Value> {
    let mut v = vec![json!({ "type": "content_block_start", "index": i, "content_block": { "type": "tool_use", "id": id, "name": "write_html", "input": {} } })];
    v.extend(pieces.iter().map(|p| json!({ "type": "content_block_delta", "index": i, "delta": { "type": "input_json_delta", "partial_json": p } })));
    v.push(json!({ "type": "content_block_stop", "index": i }));
    v
}
fn text(i: u64, t: &str) -> Vec<Value> {
    vec![
        json!({ "type": "content_block_start", "index": i, "content_block": { "type": "text", "text": "" } }),
        json!({ "type": "content_block_delta", "index": i, "delta": { "type": "text_delta", "text": t } }),
        json!({ "type": "content_block_stop", "index": i }),
    ]
}
fn stop(why: &str) -> Vec<Value> {
    vec![json!({ "type": "message_delta", "delta": { "stop_reason": why }, "usage": { "output_tokens": 7 } }), json!({ "type": "message_stop" })]
}
fn message(parts: &[Vec<Value>], why: &str) -> Say {
    Say(200, "", events(&[vec![start()], parts.concat(), stop(why)].concat()))
}

#[test]
fn messages_draw_while_they_are_written_and_go_on_after_a_tool() {
    let think = vec![
        json!({ "type": "content_block_start", "index": 0, "content_block": { "type": "thinking", "thinking": "", "signature": "" } }),
        json!({ "type": "content_block_delta", "index": 0, "delta": { "type": "thinking_delta", "thinking": "Hm." } }),
        json!({ "type": "content_block_delta", "index": 0, "delta": { "type": "signature_delta", "signature": "SIG" } }),
        json!({ "type": "content_block_stop", "index": 0 }),
    ];
    let mut first = message(&[think, call(1, "c1", &["{\"html\": \"<p>a", " b", "</p>\"}"])], "tool_use");
    // The pieces of the page come slowly.
    for p in &mut first.2[6..9] {
        p.0 = 90
    }
    let (at, asked) = service(vec![first, message(&[text(0, "Done.")], "end_turn"), message(&[text(0, "Hello.")], "end_turn")]);
    let t = talk(&at, Speech::Messages);
    t.say(ask("Draw"));
    let s = follow(&t);
    assert_eq!((s.said.as_str(), s.thought.as_str(), s.over, s.read), ("Done.", "Hm.", Some(None), 190));
    assert_eq!(s.writing, ["<p>a", "<p>a b", "<p>a b</p>", "<p>a b</p>"]);
    assert_eq!(s.calls, [("write_html".to_string(), json!({ "html": "<p>a b</p>" }))]);
    let (head, one) = asked.recv().unwrap();
    assert!(head.starts_with("POST /v1/messages") && head.contains("x-api-key: sk"), "{head}");
    assert_eq!(one["messages"][0]["content"][0]["source"]["data"], "Zm9vYg==");
    let (_, two) = asked.recv().unwrap();
    // Nothing before was changed.
    assert_eq!(two["messages"][0], one["messages"][0]);
    assert_eq!(two["messages"][1]["content"][0], json!({ "type": "thinking", "thinking": "Hm.", "signature": "SIG" }));
    assert_eq!(two["messages"][1]["content"][1]["input"], json!({ "html": "<p>a b</p>" }));
    let r = &two["messages"][2]["content"][0];
    assert_eq!((&r["tool_use_id"], &r["content"][1]["source"]["media_type"]), (&json!("c1"), &json!("image/jpeg")));
    t.say(Ask { text: "Hi".into(), ..Ask::default() });
    assert_eq!(follow(&t).said, "Hello.");
    assert_eq!(asked.recv().unwrap().1["messages"].as_array().unwrap().len(), 5);
}

#[test]
fn what_claude_is_asked() {
    // Its own address cannot be tried: only the request is looked at.
    let served = |model: &str| Served { maker: "anthropic".into(), model: model.into(), ..Default::default() };
    let b = kalka_chat::request(&served("claude-opus-5-6"), &how());
    assert_eq!(b["tools"][0]["eager_input_streaming"], true);
    assert_eq!((&b["thinking"]["type"], &b["output_config"]["effort"], &b["fallbacks"]), (&json!("adaptive"), &json!("medium"), &json!("default")));
    assert_eq!((&b["system"][0]["cache_control"]["type"], &b["cache_control"]["type"]), (&json!("ephemeral"), &json!("ephemeral")));
    for gone in ["temperature", "tool_choice", "top_p"] {
        assert!(b.get(gone).is_none())
    }
    let low = How { effort: "low".into(), ..how() };
    assert_eq!(kalka_chat::request(&served("claude-opus-5-6"), &low)["output_config"]["effort"], "low");
    // Only those who are told how much to think are said to be.
    let of = |maker: &str| Served { maker: maker.into(), model: "m".into(), speech: Speech::Responses, ..Default::default() };
    for s in [served("claude-opus-5-6"), served("claude-haiku-4-5"), of("openai"), of("openrouter"), of("google"), of("mistral"), of("")] {
        let told = kalka_chat::request(&s, &low) != kalka_chat::request(&s, &how());
        assert_eq!(told, kalka_chat::is_told_how_much(&s), "{} {}", s.maker, s.model)
    }
    assert!(kalka_chat::request(&served("claude-haiku-5-5"), &how()).get("fallbacks").is_none());
    assert!(kalka_chat::request(&served("claude-haiku-4-5"), &how()).get("thinking").is_none());
}

#[test]
fn an_answer_that_breaks_is_asked_again() {
    let mut broken = message(&[text(0, "Hal"), call(1, "c1", &["{\"html\": \"<p>"])], "tool_use").2;
    broken.truncate(6);
    broken.push((0, "CUT".into()));
    let busy = Say(529, "retry-after: 0\r\n", vec![(0, "{\"error\":{\"message\":\"Overloaded\"}}".into())]);
    let error = Say(200, "", events(&[start(), json!({ "type": "error", "error": { "type": "overloaded_error", "message": "Overloaded" } })]));
    let (at, asked) = service(vec![Say(200, "", broken), busy, error, message(&[text(0, "Whole.")], "end_turn")]);
    let t = talk(&at, Speech::Messages);
    t.say(ask("Draw"));
    let s = follow(&t);
    assert_eq!((s.said.as_str(), s.again, s.calls.len(), s.over), ("Whole.", 2, 0, Some(None)));
    let all: Vec<Value> = asked.try_iter().map(|a| a.1).collect();
    assert!(all.len() == 4 && all.iter().all(|a| *a == all[0]))
}

#[test]
fn errors_are_said_once_and_do_not_stay() {
    let no = || Say(401, "", vec![(0, "{\"error\":{\"message\":\"Bad key\"}}".into())]);
    let (at, asked) = service(vec![no(), message(&[text(0, "Ok.")], "end_turn"), message(&[], "refusal")]);
    let t = talk(&at, Speech::Messages);
    t.say(ask("Draw"));
    assert_eq!(follow(&t).over, Some(Some(Why::Failed("The service answered 401: Bad key".into()))));
    t.say(ask("Draw"));
    assert_eq!(follow(&t).said, "Ok.");
    assert_eq!(asked.try_iter().last().unwrap().1["messages"].as_array().unwrap().len(), 1);
    t.say(ask("Draw"));
    assert_eq!(follow(&t).over, Some(Some(Why::Refused)));
}

#[test]
fn calls_that_are_not_whole_do_not_run() {
    let cut = message(&[text(0, "First."), call(1, "c1", &["{\"html\": \"<p>a"])], "max_tokens");
    let bad = message(&[call(0, "c2", &["{\"html\": \"<p class=\"a\">\"}"])], "tool_use");
    let (at, asked) = service(vec![cut, bad, message(&[text(0, "Sorry.")], "end_turn")]);
    let t = talk(&at, Speech::Messages);
    t.say(ask("Draw"));
    let s = follow(&t);
    assert_eq!((s.calls.len(), s.forgot, s.over), (0, vec!["c1".to_string()], Some(None)));
    let last = asked.try_iter().last().unwrap().1;
    let m = last["messages"].as_array().unwrap();
    assert_eq!(m[1]["content"].as_array().unwrap().len(), 1);
    assert!(m[2]["content"][0]["text"].as_str().unwrap().contains("cut"));
    let r = &m[4]["content"][0];
    assert!(r["is_error"] == true && r["content"][0]["text"].as_str().unwrap().contains("INVALID_JSON"), "{r}");
}

#[test]
fn a_model_that_takes_over_does_not_make_the_calls_of_the_first() {
    let over = vec![json!({ "type": "content_block_start", "index": 2, "content_block": { "type": "fallback", "from": { "model": "a" }, "to": { "model": "b" } } }), json!({ "type": "content_block_stop", "index": 2 })];
    let (at, asked) = service(vec![message(&[text(0, "I "), call(1, "c1", &["{\"html\": \"<p>a</p>\"}"]), over, text(3, "will."), call(4, "c2", &["{\"html\": \"<p>b</p>\"}"])], "tool_use"), message(&[text(0, " Done.")], "end_turn")]);
    let t = talk(&at, Speech::Messages);
    t.say(ask("Draw"));
    let s = follow(&t);
    assert_eq!((s.said.as_str(), s.forgot.len(), s.calls.len()), ("I will. Done.", 1, 1));
    let last = asked.try_iter().last().unwrap().1;
    let kinds: Vec<&str> = last["messages"][1]["content"].as_array().unwrap().iter().map(|b| b["type"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["text", "fallback", "text", "tool_use"]);
}

#[test]
fn stopping_ends_it_at_once_and_the_next_turn_works() {
    let mut slow = message(&[text(0, "Long…")], "end_turn");
    slow.2.insert(4, (8000, String::from(": still there\n\n")));
    let (at, asked) = service(vec![slow, message(&[text(0, "Yes?")], "end_turn")]);
    let t = talk(&at, Speech::Messages);
    t.say(ask("Draw"));
    while !matches!(t.wait(SOON), Some(News::Said(_))) {}
    let from = Instant::now();
    t.stop();
    let s = follow(&t);
    assert_eq!(s.over, Some(Some(Why::Stopped)));
    assert!(from.elapsed() < Duration::from_millis(500), "{:?}", from.elapsed());
    t.say(ask("Wait"));
    assert_eq!(follow(&t).said, "Yes?");
    assert!(asked.try_iter().last().unwrap().1.to_string().contains("stopped your last answer"));
}

#[test]
fn completions_with_what_each_adds() {
    let chunk = |d: Value, why: Value| json!({ "choices": [{ "delta": d, "finish_reason": why }] });
    let part = |a: &str| chunk(json!({ "tool_calls": [{ "index": 0, "function": { "arguments": a } }] }), Value::Null);
    let first = [
        chunk(json!({ "role": "assistant", "content": "<thi" }), Value::Null),
        chunk(json!({ "content": "nk>Hm.</think>\n\nI draw." }), Value::Null),
        chunk(json!({ "tool_calls": [{ "index": 0, "id": "c1", "type": "function", "extra_content": { "google": { "thought_signature": "SIG" } }, "function": { "name": "write_html", "arguments": "" } }] }), Value::Null),
        part("{\"html\":\"<p>"),
        part("a</p>\"}"),
        chunk(json!({ "tool_calls": [{ "index": 1, "id": "c2", "function": { "name": "write_html", "arguments": "{\"html\":\"b\"}" } }] }), Value::Null),
        chunk(json!({}), json!("tool_calls")),
        json!({ "choices": [], "usage": { "prompt_tokens": 40, "completion_tokens": 2 } }),
    ];
    let mut first = events(&first);
    first.push((0, "data: [DONE]\n\n".into()));
    let second = events(&[chunk(json!({ "reasoning_content": "So." }), Value::Null), chunk(json!({ "content": "Done." }), json!("stop"))]);
    let plain = Say(400, "", vec![(0, "{\"error\":{\"message\":\"stream_options?\"}}".into())]);
    let (at, asked) = service(vec![plain, Say(200, "", first), Say(200, "", second)]);
    let t = talk(&at, Speech::Completions);
    t.say(ask("Draw"));
    let s = follow(&t);
    assert_eq!((s.said.as_str(), s.thought.as_str(), s.calls.len(), s.read, s.over), ("I draw.Done.", "Hm.So.", 2, 40, Some(None)));
    let all: Vec<Value> = asked.try_iter().map(|a| a.1).collect();
    assert!(all[0].get("stream_options").is_some() && all[1].get("stream_options").is_none());
    let m = all[2]["messages"].as_array().unwrap();
    assert_eq!(m.iter().map(|m| m["role"].as_str().unwrap()).collect::<Vec<_>>(), ["system", "user", "assistant", "tool", "tool", "user"]);
    assert_eq!(m[2]["tool_calls"][0]["extra_content"]["google"]["thought_signature"], "SIG");
    assert_eq!(m[2]["tool_calls"][0]["function"]["arguments"], "{\"html\":\"<p>a</p>\"}");
    assert_eq!(m[5]["content"].as_array().unwrap().len(), 3);
}

#[test]
fn responses_keep_what_was_thought_sealed() {
    let first = events(&[
        json!({ "type": "response.created", "response": {} }),
        json!({ "type": "response.reasoning_summary_text.delta", "output_index": 0, "delta": "Hm." }),
        json!({ "type": "response.output_item.done", "output_index": 0, "item": { "id": "rs_1", "type": "reasoning", "encrypted_content": "SEAL", "summary": [] } }),
        json!({ "type": "response.output_item.added", "output_index": 1, "item": { "id": "fc_1", "type": "function_call", "call_id": "c1", "name": "write_html", "arguments": "" } }),
        json!({ "type": "response.function_call_arguments.delta", "output_index": 1, "delta": "{\"html\":\"<p>" }),
        json!({ "type": "response.function_call_arguments.delta", "output_index": 1, "delta": "a</p>\"}" }),
        json!({ "type": "response.output_item.done", "output_index": 1, "item": { "id": "fc_1", "type": "function_call", "status": "completed", "call_id": "c1", "name": "write_html", "arguments": "{\"html\":\"<p>a</p>\"}" } }),
        json!({ "type": "response.completed", "response": { "usage": { "input_tokens": 30, "output_tokens": 4, "input_tokens_details": { "cached_tokens": 10 } } } }),
    ]);
    let second = events(&[json!({ "type": "response.output_text.delta", "output_index": 0, "delta": "Done." }), json!({ "type": "response.output_item.done", "output_index": 0, "item": { "id": "m", "type": "message", "role": "assistant", "content": [{ "type": "output_text", "text": "Done." }] } }), json!({ "type": "response.completed", "response": {} })]);
    let (at, asked) = service(vec![Say(200, "", first), Say(200, "", second)]);
    let t = talk(&at, Speech::Responses);
    t.say(ask("Draw"));
    let s = follow(&t);
    assert_eq!((s.said.as_str(), s.thought.as_str(), s.calls.len(), s.read, s.over), ("Done.", "Hm.", 1, 30, Some(None)));
    assert_eq!(s.writing.first().map(String::as_str), Some("<p>"));
    let all: Vec<Value> = asked.try_iter().map(|a| a.1).collect();
    assert!(all[0]["store"] == false && all[0]["tools"][0]["name"] == "write_html");
    let i = all[1]["input"].as_array().unwrap();
    assert_eq!(i[1], json!({ "type": "reasoning", "encrypted_content": "SEAL", "summary": [] }));
    assert_eq!((&i[2]["call_id"], &i[3]["type"], &i[3]["output"][1]["type"]), (&json!("c1"), &json!("function_call_output"), &json!("input_image")));
}

#[test]
fn another_model_looks_at_pictures_for_one_that_cannot() {
    let says = |t: &str| {
        let e = json!({ "choices": [{ "index": 0, "delta": { "content": t }, "finish_reason": "stop" }] });
        Say(200, "", vec![(0, format!("data: {e}\n\n")), (0, "data: [DONE]\n\n".into())])
    };
    let served = |at: &str, sees| Served { id: "a".into(), address: at.into(), speech: Speech::Completions, model: if sees { "eyes" } else { "blind" }.into(), sees, ..Default::default() };
    let (eyes, looked) = service(vec![says("A red shoe, with SALE over it.")]);
    let (at, asked) = service(vec![says("Fine."), says("Fine.")]);
    let mind = |s| Mind::Key { served: s, key: None };
    let t = Talk::start(mind(served(&at, false)), How { eyes: Some(mind(served(&eyes, true))), ..how() }, Arc::new(|| {})).unwrap();
    t.say(ask("Draw this shop"));
    assert_eq!(follow(&t).said, "Fine.");
    let l = looked.recv_timeout(SOON).unwrap().1;
    assert!(l["model"] == "eyes" && l.get("tools").is_none() && l.to_string().contains("image_url") && l.to_string().contains("Draw this shop"), "{l}");
    let a = asked.recv_timeout(SOON).unwrap().1.to_string();
    assert!(a.contains("A red shoe, with SALE over it.") && !a.contains("image_url") && !a.contains("cannot look at"), "{a}");
    // It is away: the model is told that there was a picture, and goes on.
    t.say(Ask { around: String::new(), ..ask("And this") });
    assert_eq!(follow(&t).said, "Fine.");
    assert!(asked.recv_timeout(SOON).unwrap().1.to_string().contains("cannot look at"))
}
