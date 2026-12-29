// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The real Claude Code, Codex, Gemini CLI and Pi, when they are on the computer, with a service that is not one.
//!
//! `KALKA_CLAUDE=…/claude KALKA_MCP=… cargo test -p kalka-chat --test programs -- --ignored --nocapture`, the
//! programs told by their own variables to ask an address of this computer: no model is asked.
use kalka_chat::{Ask, How, Mind, News, Talk, Why};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn follow(name: &str, mind: Mind, warm: u64) {
    let how = How { system: "You draw.".into(), tools: serde_json::json!([]), effort: "low".into(), steps: 5, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: std::env::var("KALKA_MCP").unwrap().into(), talk: 7, resume: None, skills: false, eyes: None, hands: Default::default(), services: vec![] };
    let t = Talk::start(mind, how, Arc::new(|| {})).unwrap();
    t.warm();
    std::thread::sleep(Duration::from_millis(warm));
    for turn in 1..=2 {
        let from = Instant::now();
        t.say(Ask { text: "Draw a home".into(), pictures: vec![], around: "Empty.".into() });
        let (mut did, mut said) = (String::new(), String::new());
        loop {
            let n = t.wait(Duration::from_secs(40)).expect("it answers");
            println!("{name} {turn} {:>5} ms {n:?}", from.elapsed().as_millis());
            match n {
                News::Did { text, .. } => did = text,
                News::Said(s) => said.push_str(&s),
                News::Over(why) => {
                    assert_eq!(why, None);
                    break;
                }
                _ => {}
            }
        }
        assert_eq!(said.trim(), "All done.");
        if turn == 1 {
            assert_eq!(did, "talk 7")
        }
    }
}

#[test]
#[ignore = "needs Claude Code"]
fn claude_code() {
    follow("claude", Mind::Claude { program: std::env::var("KALKA_CLAUDE").unwrap().into(), model: "opus".into() }, 3000)
}
/// The service it is told to ask calls `Write`, then `Bash`, then `WebFetch`: each waits for leave.
#[test]
#[ignore = "needs Claude Code"]
fn claude_code_asks_before_it_acts() {
    let folder = std::env::temp_dir().join(format!("kalka-chat-hands-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let hands = kalka_chat::Hands { folder: Some(folder.clone()), acts: kalka_chat::Acts::Asks, web: true, web_free: false };
    let how = How { system: "You draw.".into(), tools: serde_json::json!([]), effort: "low".into(), steps: 9, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: std::env::var("KALKA_MCP").unwrap().into(), talk: 9, resume: None, skills: false, eyes: None, hands, services: vec![] };
    let t = Talk::start(Mind::Claude { program: std::env::var("KALKA_CLAUDE").unwrap().into(), model: "opus".into() }, how, Arc::new(|| {})).unwrap();
    t.say(Ask { text: format!("Write in {}", folder.display()), ..Ask::default() });
    let (mut asked, mut failed) = (vec![], vec![]);
    loop {
        let n = t.wait(Duration::from_secs(40)).expect("it answers");
        println!("{n:?}");
        match n {
            News::May { tool, reply, .. } => {
                let yes = tool == "Write";
                // It waits, and the news go on.
                std::thread::sleep(Duration::from_millis(300));
                assert!(folder.read_dir().unwrap().count() == asked.len().min(1));
                asked.push(tool);
                reply.send(if yes { Ok(()) } else { Err("Not that.".into()) }).unwrap()
            }
            News::Did { failed: f, text, .. } => failed.push((f, text)),
            News::Over(why) => break assert_eq!(why, None),
            _ => {}
        }
    }
    assert_eq!(asked, ["Write", "Bash", "WebFetch"]);
    assert_eq!(failed.iter().map(|f| f.0).collect::<Vec<_>>(), [false, true, true], "{failed:?}");
    assert_eq!(std::fs::read_to_string(folder.join("a.css")).unwrap(), "a{}");
    std::fs::remove_dir_all(folder).unwrap()
}
#[test]
#[ignore = "needs Gemini CLI"]
fn gemini() {
    follow("gemini", Mind::Gemini { program: std::env::var("KALKA_GEMINI").unwrap().into(), model: "flash".into() }, 3000)
}
#[test]
#[ignore = "needs Pi"]
fn pi() {
    let program = std::path::PathBuf::from(std::env::var("KALKA_PI").unwrap());
    let models = kalka_chat::pi_models(&program);
    println!("{models:?}");
    assert!(models.contains(&("stand/m1".into(), "Stand In".into())));
    follow("pi", Mind::Pi { program, model: "stand/m1".into() }, 1500)
}
/// A server the person connected, which is not free: called as `KALKA_MCP`, by the name `notes`.
#[test]
#[ignore = "needs Gemini CLI or Pi"]
fn a_service_waits_for_leave() {
    let mind = match std::env::var("KALKA_GEMINI") {
        Ok(p) => Mind::Gemini { program: p.into(), model: "flash".into() },
        _ => Mind::Pi { program: std::env::var("KALKA_PI").unwrap().into(), model: "stand/m1".into() },
    };
    let services = vec![kalka_chat::Service { key: "notes".into(), reach: kalka_chat::Reach::Program { words: vec![std::env::var("KALKA_MCP").unwrap()], variables: vec![("KALKA_TALK".into(), "mine".into())] }, free: false }];
    let how = How { system: "You draw.".into(), tools: serde_json::Value::Null, effort: String::new(), steps: 9, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: "none".into(), talk: 12, resume: None, skills: false, eyes: None, hands: Default::default(), services };
    let t = Talk::start(mind, how, Arc::new(|| {})).unwrap();
    for yes in [true, false] {
        t.say(Ask { text: "Look".into(), ..Ask::default() });
        let mut did = vec![];
        loop {
            let n = t.wait(Duration::from_secs(20)).expect("it answers");
            println!("{n:?}");
            match n {
                News::May { tool, reply, .. } => {
                    assert_eq!(tool, "mcp__notes__draw_html");
                    did.push("asked".to_string());
                    reply.send(if yes { Ok(()) } else { Err("Not that.".into()) }).unwrap()
                }
                News::Did { text, .. } => did.push(text),
                News::Over(_) => break,
                _ => {}
            }
        }
        assert_eq!((&*did[0], did[1] == "talk mine"), ("asked", yes), "{did:?}");
    }
}
/// The service calls a tool that writes `KALKA_WRITES`, in the project's folder: refused, then let.
#[test]
#[ignore = "needs Gemini CLI or Pi"]
fn they_ask_before_they_write() {
    let at = std::path::PathBuf::from(std::env::var("KALKA_WRITES").unwrap());
    let hands = kalka_chat::Hands { folder: at.parent().map(Into::into), acts: kalka_chat::Acts::Asks, web: true, web_free: false };
    let mind = match std::env::var("KALKA_GEMINI") {
        Ok(p) => Mind::Gemini { program: p.into(), model: "flash".into() },
        _ => Mind::Pi { program: std::env::var("KALKA_PI").unwrap().into(), model: "stand/m1".into() },
    };
    let how = How { system: "You draw.".into(), tools: serde_json::json!([]), effort: String::new(), steps: 9, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: std::env::var("KALKA_MCP").unwrap().into(), talk: 11, resume: None, skills: false, eyes: None, hands, services: vec![] };
    let t = Talk::start(mind, how, Arc::new(|| {})).unwrap();
    for yes in [false, true] {
        t.say(Ask { text: "Write".into(), ..Ask::default() });
        let mut asked = 0;
        loop {
            let n = t.wait(Duration::from_secs(20)).expect("it answers");
            println!("{n:?}");
            match n {
                News::May { tool, args, reply } => {
                    asked += 1;
                    assert_eq!((&*tool, args["file_path"].as_str()), (if tool == "Edit" { "Edit" } else { "Write" }, at.to_str()));
                    std::thread::sleep(Duration::from_millis(200));
                    assert!(!at.exists());
                    reply.send(if yes { Ok(()) } else { Err("Not that.".into()) }).unwrap()
                }
                News::Over(_) => break,
                _ => {}
            }
        }
        assert_eq!((asked, at.exists()), (1, yes));
    }
}
#[test]
#[ignore = "needs Codex"]
fn codex() {
    follow("codex", Mind::Codex { program: std::env::var("KALKA_CODEX").unwrap().into(), model: String::new() }, 0)
}

#[cfg(unix)]
fn script(name: &str, body: &str) -> std::path::PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let at = std::env::temp_dir().join(format!("kalka-chat-{name}-{}", std::process::id()));
    std::fs::write(&at, format!("#!/bin/sh\n{body}")).unwrap();
    std::fs::set_permissions(&at, std::fs::Permissions::from_mode(0o755)).unwrap();
    at
}
#[cfg(unix)]
fn codex_like(program: std::path::PathBuf) -> Talk {
    let how = How { system: String::new(), tools: serde_json::json!([]), effort: String::new(), steps: 5, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: "kalka".into(), talk: 8, resume: None, skills: false, eyes: None, hands: Default::default(), services: vec![] };
    Talk::start(Mind::Codex { program, model: String::new() }, how, Arc::new(|| {})).unwrap()
}

#[test]
#[cfg(unix)]
fn a_codex_that_does_not_know_a_name_is_asked_without_it() {
    let at = script("older", r#"case "$*" in *--web-search*) printf "error: unexpected argument '--web-search' found\n\nUsage: codex exec [OPTIONS]\n\nFor more information, try '--help'.\n" >&2; exit 2;; esac
case "$*" in *'web_search="disabled"'*) ;; *) echo "error: the web is open" >&2; exit 1;; esac
case "$*" in *features.goals*) echo 'Error: unknown configuration field `features.goals` for -c' >&2; exit 1;; esac
cat > /dev/null
echo '{"type":"thread.started","thread_id":"t"}'
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Hello."}}'
echo '{"type":"turn.completed","usage":{"input_tokens":5,"output_tokens":1}}'
"#);
    let t = codex_like(at.clone());
    let mut said = vec![];
    // It tells what it took since the start: the second time, nothing more.
    for read in [5, 0] {
        t.say(Ask { text: "Hi".into(), ..Ask::default() });
        loop {
            match t.wait(Duration::from_secs(10)).expect("it answers") {
                News::Said(s) => said.push(s),
                News::Used(u) => assert_eq!(u.read, read),
                News::Over(why) => break assert_eq!(why, None),
                _ => {}
            }
        }
    }
    assert_eq!(said, ["Hello.\n\n"; 2]);
    // One that cannot be kept from the person's own settings is not started: they may take the mouse.
    let old = script("old", "printf \"error: unexpected argument '--ignore-user-config' found\\n\\nFor more information, try '--help'.\\n\" >&2; exit 2\n");
    let t = codex_like(old.clone());
    t.say(Ask { text: "Hi".into(), ..Ask::default() });
    let why = loop {
        if let News::Over(why) = t.wait(Duration::from_secs(10)).expect("it answers") {
            break why;
        }
    };
    assert!(matches!(why, Some(Why::Failed(w)) if w.starts_with("This Codex is too old")));
    let _ = std::fs::remove_file(old);
    let _ = std::fs::remove_file(at);
}

#[test]
#[cfg(unix)]
fn stopping_ends_what_the_program_started_too() {
    let pid = std::env::temp_dir().join(format!("kalka-chat-child-{}", std::process::id()));
    let at = script("slow", &format!("sleep 60 &\necho $! > '{}'\necho '{{\"type\":\"thread.started\",\"thread_id\":\"t\"}}'\nwait\n", pid.display()));
    let t = codex_like(at.clone());
    t.say(Ask { text: "Hi".into(), ..Ask::default() });
    assert!(matches!(t.wait(Duration::from_secs(10)), Some(News::Named(_))));
    let child = std::fs::read_to_string(&pid).unwrap();
    t.stop();
    assert!(matches!(t.wait(Duration::from_secs(5)), Some(News::Over(Some(kalka_chat::Why::Stopped)))));
    std::thread::sleep(Duration::from_millis(100));
    let there = std::process::Command::new("kill").args(["-0", child.trim()]).stderr(std::process::Stdio::null()).status().unwrap().success();
    // One that ended and was not yet buried still has its number.
    let state = std::fs::read_to_string(format!("/proc/{}/stat", child.trim())).unwrap_or_default();
    assert!(!there || state.contains(") Z"), "{state}");
    for f in [at, pid] {
        let _ = std::fs::remove_file(f);
    }
}

/// Neither is on the computer that runs the tests: these say what the real ones were seen to say.
#[test]
#[cfg(unix)]
fn a_gemini_answers_and_a_pi_says_its_models() {
    let gemini = script("gemini", r#"while read -r l; do id=$(echo "$l" | sed 's/.*"id":\([0-9]*\).*/\1/'); case "$l" in
*initialize*) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}";;
*session/new*) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"sessionId\":\"s\"}}";;
*session/prompt*) echo '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hello."}}}}'
echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"stopReason\":\"end_turn\"}}";;
esac; done
"#);
    let stranger = script("stranger", r#"while read -r l; do id=$(echo "$l" | sed 's/.*"id":\([0-9]*\).*/\1/'); case "$l" in
*initialize*) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}";;
*session/new*) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"error\":{\"code\":-32000,\"message\":\"Gemini API key is missing or not configured.\"}}";;
esac; done
"#);
    let ends = |program: &std::path::Path| {
        let how = How { system: "You draw.".into(), tools: serde_json::json!([]), effort: String::new(), steps: 9, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: "kalka".into(), talk: 21, resume: None, skills: false, eyes: None, hands: Default::default(), services: vec![] };
        let t = Talk::start(Mind::Gemini { program: program.into(), model: String::new() }, how, Arc::new(|| {})).unwrap();
        t.say(Ask { text: "Hi".into(), ..Ask::default() });
        let mut said = String::new();
        loop {
            match t.wait(Duration::from_secs(10)).expect("it answers") {
                News::Said(s) => said += &s,
                News::Over(why) => break (said, why),
                _ => {}
            }
        }
    };
    let (said, why) = ends(&gemini);
    assert_eq!((said.trim(), why), ("Hello.", None));
    let (_, why) = ends(&stranger);
    assert!(matches!(&why, Some(kalka_chat::Why::Failed(w)) if w.contains("sign in")), "{why:?}");
    let pi = script("pi", r#"while read -r l; do case "$l" in *get_available_models*) echo '{"type":"response","command":"get_available_models","success":true,"data":{"models":[{"provider":"openai","id":"gpt-9","name":"GPT-9"}]}}';; esac; done
"#);
    assert_eq!(kalka_chat::pi_models(&pi), [("openai/gpt-9".to_string(), "GPT-9".to_string())]);
    for f in [gemini, stranger, pi] {
        let _ = std::fs::remove_file(f);
    }
}

/// The second program goes on with what was said to the first. The last question is stopped on the way.
#[test]
#[ignore = "needs Gemini CLI or Pi"]
fn a_conversation_goes_on_in_another_program() {
    let mind = || match std::env::var("KALKA_GEMINI") {
        Ok(p) => Mind::Gemini { program: p.into(), model: "flash".into() },
        _ => Mind::Pi { program: std::env::var("KALKA_PI").unwrap().into(), model: "stand/m1".into() },
    };
    let mut resume = None;
    for turn in 1..=3 {
        let how = How { system: "You draw.".into(), tools: serde_json::json!([]), effort: String::new(), steps: 9, folder: std::env::temp_dir().join("kalka-chat-programs"), kalka: std::env::var("KALKA_MCP").unwrap().into(), talk: 13, resume: resume.clone(), skills: false, eyes: None, hands: Default::default(), services: vec![] };
        let t = Talk::start(mind(), how, Arc::new(|| {})).unwrap();
        t.say(Ask { text: format!("Question {turn}"), ..Ask::default() });
        loop {
            match t.wait(Duration::from_secs(20)).expect("it answers") {
                News::Named(n) => {
                    assert_eq!(turn, 1, "it began another");
                    resume = Some(n)
                }
                News::Calling { .. } if turn == 3 => t.stop(),
                News::Over(why) => break assert_eq!(why, (turn == 3).then_some(kalka_chat::Why::Stopped)),
                _ => {}
            }
        }
        // It writes its conversation down as it ends.
        drop(t);
        std::thread::sleep(Duration::from_millis(1500))
    }
}

/// As the real one was seen to: the picture is a file of its own folder, named after the conversation.
#[cfg(unix)]
const DRAWS: &str = r#"case "$*" in *features.goals*) echo 'Error: unknown configuration field `features.goals` for -c' >&2; exit 1;; esac
echo "$*" > "$0.args"; cat > "$0.said"
to="${CODEX_HOME:-$HOME/.codex}/generated_images/kalka-test-$$"; mkdir -p "$to"; printf picture > "$to/exec-1.png"; echo "$to" > "$0.to"
echo "{\"type\":\"thread.started\",\"thread_id\":\"kalka-test-$$\"}"
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Done."}}'
echo '{"type":"turn.completed","usage":{}}'
"#;
#[test]
#[cfg(unix)]
fn a_codex_makes_a_picture() {
    use std::sync::atomic::AtomicBool;
    let folder = std::env::temp_dir().join(format!("kalka-chat-picture-{}", std::process::id()));
    let ask = |at: &std::path::Path, after: &[Vec<u8>], stop: bool| kalka_chat::codex_picture(at, "A \"red\" boat", "16:9", after, &folder, &AtomicBool::new(stop));
    let at = script("draws", DRAWS);
    assert_eq!(ask(&at, &[b"one".to_vec()], false).unwrap(), b"picture");
    let kept = |what: &str| std::fs::read_to_string(format!("{}.{what}", at.display())).unwrap();
    let (args, said) = (kept("args"), kept("said"));
    assert!(args.contains("features.image_generation=true") && args.contains("features.shell_tool=false") && args.contains("-s read-only") && args.contains("--ephemeral") && args.contains("--image="), "{args}");
    assert!(said.contains("16:9") && said.contains("A \"red\" boat") && said.contains(folder.to_str().unwrap()), "{said}");
    // It leaves nothing, neither there nor here.
    assert!(!std::path::Path::new(kept("to").trim()).exists() && folder.read_dir().unwrap().next().is_none());
    // One that cannot says why; one that nobody signed in to, what to do.
    let cannot = script("cannot", "cat > /dev/null; echo '{\"type\":\"thread.started\",\"thread_id\":\"../..\"}'; echo '{\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\"Images are not in this plan.\"}}'; echo '{\"type\":\"turn.completed\"}'\n");
    assert_eq!(ask(&cannot, &[], false).unwrap_err(), "Images are not in this plan.");
    let nobody = script("nobody", "echo 'Error: Not logged in. Run `codex login` or set CODEX_API_KEY.' >&2; exit 1\n");
    assert!(ask(&nobody, &[], false).unwrap_err().contains("sign in"));
    let slow = script("draws-slow", "sleep 30\n");
    assert_eq!(ask(&slow, &[], true).unwrap_err(), "Stopped.");
    for f in ["args", "said", "to"].map(|w| format!("{}.{w}", at.display()).into()).into_iter().chain([at.clone(), cannot, nobody, slow]) {
        let _ = std::fs::remove_file::<std::path::PathBuf>(f);
    }
    let _ = std::fs::remove_dir_all(folder);
}
/// The real one, told by its own file which address to ask: `KALKA_CODEX`, a script that adds it.
#[test]
#[ignore = "needs Codex"]
fn the_real_codex_makes_a_picture() {
    let made = kalka_chat::codex_picture(std::path::Path::new(&std::env::var("KALKA_CODEX").unwrap()), "A blue boat", "16:9", &[], &std::env::temp_dir().join("kalka-chat-programs"), &Default::default());
    assert!(made.unwrap().starts_with(b"\x89PNG"))
}
