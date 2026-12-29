// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Opens a page in its window, as Build does for a project: `cargo run -p kalka-live --example visit -- 1440 900 address`
use kalka_live::{Ask, visit};

fn main() {
    let mut args = std::env::args().skip(1);
    let mut size = || args.next().and_then(|n| n.parse().ok()).expect("a width and a height");
    let (width, height) = (size(), size());
    let program = std::env::current_exe().unwrap().parent().unwrap().join("../kalka-page");
    let (to, from) = std::sync::mpsc::channel();
    let ask = Ask { address: args.next().expect("an address"), width, height, typed: true, calm: false };
    let _run = visit(&program, "Kalka", &ask, move |e| drop(to.send(e))).unwrap();
    from.into_iter().for_each(|e| println!("{e:?}"))
}
