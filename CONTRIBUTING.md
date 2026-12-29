# Contributing

Thank you for wanting to improve Kalka. For a question or an idea, start a [discussion](https://github.com/leyscore/kalka/discussions). For a bug you can show, open an [issue](https://github.com/leyscore/kalka/issues). For a security problem, write to us [in private](https://github.com/leyscore/kalka/security/advisories/new).

Before a large change, ask first. It saves you from writing something that is already under way.

## Setup

You need [Rust](https://rustup.rs), in the version `rust-toolchain.toml` names.

```sh
git clone https://github.com/leyscore/kalka.git
cd kalka
KALKA_HOME=/tmp/kalka-trial cargo run -p kalka-app --bin kalka
```

`KALKA_HOME` keeps the settings and files of your trial apart from those of the Kalka you use.

## Making a change

- Keep to one subject.
- Add a test, or change one. No test goes out on the internet.
- Every new file says its licence at its top: `sh tools/license.sh` writes it. The files of `engine/` are under MIT and do not have it.
- When `Cargo.lock` changes, run `python3 tools/notices.py`. When something comes from elsewhere, add a line to `docs/ORIGINS.md`.
- Do not run `cargo fmt` over the whole tree: it would hide your change.

## Checks

```sh
cargo test -p <the crate you changed>
sh tools/license.sh --check
python3 tools/notices.py --check
```

The tests that draw want a graphics card, or a software one such as Mesa's llvmpipe on Linux.

## Pull requests

Say what was wrong or missing, what happens now, what you ran and what you did not. If a model helped, say which.

By sending a change you agree that it goes out under the licence of the folder it touches.
