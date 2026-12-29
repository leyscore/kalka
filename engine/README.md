<h1 align="center">
  <a href="https://kalka.design"><img src="assets/readme/hero.webp" width="100%" alt="Kalka Engine: HTML and CSS to pixels. A display engine written in Rust, no browser inside."></a>
</h1>

<!-- film -->
<p align="center">
  <a href="https://github.com/leyscore/kalka-engine/blob/main/assets/readme/film.mp4"><img src="assets/readme/film.webp" width="100%" alt="Watch the film with sound, 50 seconds: Kalka Engine, written in Rust"></a>
</p>
<!-- /film -->

<p align="center">
  <strong>An HTML and CSS display engine written in Rust.</strong><br />
  It opens a page, lays it out and draws it as pixels, without a browser. It is made for <a href="https://kalka.design">Kalka</a>, the design tool,<br />and aims for the same pixels as Chromium: same line breaks, same text edges, same shadows and gradients.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-C2410C?style=flat-square&labelColor=121214"></a>
  <a href="#use-it"><img alt="Written in Rust" src="https://img.shields.io/badge/written%20in-Rust-C2410C?style=flat-square&labelColor=121214"></a>
  <a href="#close-to-chrome"><img alt="Model: Chromium 159" src="https://img.shields.io/badge/model-Chromium%20159-C2410C?style=flat-square&labelColor=121214"></a>
  <a href="#what-it-draws"><img alt="No JavaScript" src="https://img.shields.io/badge/JavaScript-none-C2410C?style=flat-square&labelColor=121214"></a>
  <a href="https://kalka.design"><img alt="Kalka" src="https://img.shields.io/badge/made%20for-Kalka-C2410C?style=flat-square&labelColor=121214"></a>
</p>

<p align="center">
  <img src="assets/readme/numbers.webp" width="100%" alt="57 of 57 pages drawn like Chrome (Blitz 20, Servo 4). 98.7 % of 2,449 tests never seen. 43 ms from a cold start to a PNG (Chromium 238). 15 MB for the whole program.">
</p>

<a id="what-it-draws"></a>

<br />

<h2 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-draws-dark.webp">
    <img src="assets/readme/heading-draws.webp" width="271" alt="What it draws">
  </picture>
</h2>

<p align="center">
  <img src="assets/readme/renders.webp" width="100%" alt="Four test designs drawn by the engine: a dark landing page, a poster, a second landing page and a music player">
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>Layout.</strong><br />HTML, XHTML and SVG, with blocks, inline text, flexbox, grid, tables, columns, floats, positioning and anchors, vertical and right-to-left writing.</td>
    <td width="50%" valign="top"><strong>Text.</strong><br />Shaping, web fonts, colour fonts, hyphenation and ruby.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>Effects.</strong><br />Transforms (3D included), filters, masks, blend modes, clip paths and colour spaces.</td>
    <td width="50%" valign="top"><strong>Pictures.</strong><br />PNG, JPEG, GIF, WebP, AVIF, BMP and ICO, decoded at the size they are seen.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>Formulas and forms.</strong><br />MathML, form controls (<code>appearance: base-select</code> included) and initial scroll-snap positions.</td>
    <td width="50%" valign="top"><strong>Live editing.</strong><br />Change an attribute, a style or a text, and only the affected areas are redrawn.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>Layout queries.</strong><br />Boxes, hit testing, the place of every letter, computed styles, and text outlines for export.</td>
    <td width="50%" valign="top"><strong>Not there.</strong><br />JavaScript, network access and video playback (the player controls are drawn). Your program hands over the files a page asks for. Drawing runs on the processor.</td>
  </tr>
</table>

<a id="close-to-chrome"></a>

<br />

<h2 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-close-dark.webp">
    <img src="assets/readme/heading-close.webp" width="313" alt="Close to Chrome">
  </picture>
</h2>

<p align="center">
  <img src="assets/readme/compare.webp" width="100%" alt="Three pages drawn by Chrome 159, Kalka Engine, Blitz and Servo. Kalka Engine: 0 % of pixels differ on the three. Blitz: 5.8, 66 and 0.3 %. Servo: 12, 66 and 5.8 %.">
</p>

<p align="center">
  <img src="assets/readme/tests.webp" width="100%" alt="2,449 official tests never looked at while writing the engine: Kalka Engine 98.7 %, Servo 44.8 %, Blitz 43.7 %">
</p>

Measured on 26 December 2026 against Chromium 159, on the display tests of the [web-platform-tests](https://github.com/web-platform-tests/wpt) project for CSS, HTML and SVG:

| | Passed | Share |
| --- | --- | --- |
| The test's own rule **and** at most 1 % of pixels away from Chromium | 17,280 of 17,431 | 99.1 % |
| The test's own rule alone | 17,300 of 17,431 | 99.2 % |
| At most 1 % of pixels away from Chromium | 17,373 of 17,431 | 99.6 % |

<details>
<summary><strong>The tests left out of the total</strong></summary>

| Left out | Tests |
| --- | --- |
| Need JavaScript | 3,733 |
| Chromium itself does not pass them in our setup | 3,208 |
| Frames, video, canvas or printing | 431 |
| Several possible reference images | 261 |
| Reference missing or special | 49 |

</details>

A second list of 944 newer or harder tests (MathML, form controls, scroll snap) is measured with the same rules: 931 pass (98.6 %). The other 13 are Chrome's own permission buttons (`<geolocation>`, `<usermedia>`), which the engine does not draw.

Most of the remaining failures are about content split between columns.

The engine built on a Windows 11 PC draws all 25,597 test images exactly like Linux, pixel for pixel, with the same fonts, and gets the same 17,280. On a Mac (M4, macOS 27), an earlier build of the same day matched 25,595 of them; the last two came from the system's own sine and power functions, which the engine no longer uses. Without those fonts, each system uses its own, as browsers do.

<a id="next-to-other-engines"></a>

<br />

<h2 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-next-dark.webp">
    <img src="assets/readme/heading-next.webp" width="392" alt="Next to other engines">
  </picture>
</h2>

<p align="center">
  <img src="assets/readme/race.webp" width="100%" alt="Bootstrap’s 40 example pages, from a cold start: Kalka Engine 1.8 s, Blitz 2.2 s, Chromium 9.8 s, Servo 11.2 s">
</p>

Measured on 26 December 2026 on Linux with this engine (commit b4baefb), its Blood version, Blitz 0.3.0-beta.8, Servo 0.9.0 and Chromium 159.
The 57 pages are the 40 official Bootstrap examples, two long web standards, 12 designs and 3 generated grids of our own.

| | Kalka, Rust | Kalka, Blood | Blitz | Servo | Chromium |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pages with 0.2 % of different pixels or fewer from Chrome | 57 of 57 | 57 of 57 | 20 of 57 | 4 of 57 | the model |
| Bootstrap page, from a cold start to a PNG | 43 ms | 76 ms | 52 ms | 240 ms | 238 ms |
| Bootstrap page, engine already running | 16 ms | 18 ms | 22 ms | 103 ms | 19 ms |
| One of our designs, engine already running | 10 ms | 9 ms | 34 ms | 99 ms | 22 ms |
| Memory for a Bootstrap page | 62 MB | 45 MB | 50 MB | 262 MB | 184 MB |

It does not win everywhere. Very long pages are still its weak point:

<p align="center">
  <img src="assets/readme/losses.webp" width="100%" alt="Where it loses. Drawing 51,000 elements: Rust 693 ms, Blood 742, Blitz 1,044, Chromium 591. Recoloring one of them: Rust 19 ms, Blood 2, Blitz 30, Chromium 5. Opening the ECMAScript 2016 standard: Rust 1,518 ms, Blood 2,438, Blitz 1,404, Chromium 1,409. Its memory: Rust 639 MB, Blood 1,009, Blitz 436, Chromium 443.">
</p>

<details>
<summary><strong>Every number on very large pages</strong></summary>

| | Kalka, Rust | Kalka, Blood | Blitz | Chromium |
| --- | ---: | ---: | ---: | ---: |
| Change one colour among 51,000 elements | 19 ms | 2 ms | 30 ms | 5 ms |
| Change one text among 51,000 elements | 58 ms | 30 ms | 43 ms | 32 ms |
| A grid of 51,000 elements, engine already running | 693 ms | 742 ms | 1,044 ms | 591 ms |
| The ECMAScript 2016 standard, engine already running | 1,202 ms | 1,822 ms | 1,274 ms | 1,107 ms |
| The same standard, from a cold start to a PNG | 1,518 ms | 2,438 ms | 1,404 ms | 1,409 ms |
| The same standard, memory | 639 MB | 1,009 MB | 436 MB | 443 MB |

</details>

<details>
<summary><strong>On Windows</strong></summary>

On a Windows 11 PC (Intel Core Ultra 5 125H), the same day, with slightly older versions (Rust fdc0362, Blood 85087f3):

| | Kalka, Rust | Kalka, Blood | Chromium |
| --- | ---: | ---: | ---: |
| Bootstrap page, from a cold start to a PNG | 60 ms | 87 ms | 370 ms |
| Bootstrap page, engine already running | 15 ms | 20 ms | 16 ms |
| One of our designs, engine already running | 12 ms | 9 ms | 17 ms |
| A grid of 51,000 elements, engine already running | 650 ms | 625 ms | 403 ms |
| Change one colour among 51,000 elements | 18 ms | 45 ms | 3 ms |

</details>

**How to read these numbers**

- Values are medians of three rounds. A gap under 20 % is noise.
- This compares drawing a page, not browsers: Chromium and Servo also carry JavaScript, network and video.
- Kalka was built to match Chromium. Blitz and Servo were not, which favours Kalka on the first line.
- Kalka keeps decoded fonts and pictures between pages and Blitz does not, which favours Kalka on our designs.
- Chromium's memory is read at rest, over all its processes; the others at their peak.
- The Linux machine has 4 cores and no graphics card. Servo is made for one.
- Windows Defender's real-time protection was off on the Windows PC. Cold starts may take longer with it.
- Speed on macOS is not measured.

<a id="use-it"></a>

<br />

<h2 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/heading-use-dark.webp">
    <img src="assets/readme/heading-use.webp" width="137" alt="Use it">
  </picture>
</h2>

```toml
[dependencies]
kalka-engine = { git = "https://github.com/leyscore/kalka-engine" }
```

```rust
// Deeply nested pages need a large stack
std::thread::Builder::new().stack_size(kalka_engine::STACK).spawn(|| {
    // Gives the content of an address, or nothing
    let engine = kalka_engine::Engine::new(|_url| None::<Vec<u8>>);
    let page = kalka_engine::Page::open(&engine, "<h1>Hello</h1>", "app://page", 390.0, 844.0);

    // Premultiplied RGBA
    let mut pixels = vec![0u8; 390 * 844 * 4];
    page.paint(0, 0, 390, 844, 1.0, &mut pixels);
});
```

The full guide is in [API.md](API.md), with programs in `examples/`.

From the command line:

```sh
cargo run --release -- shot page.html -o page.png --width 1280 --height 800
```

### Build

A recent stable Rust toolchain is enough. `cargo build --release` gives the fast version, `cargo build --profile quick` a quicker build to iterate with. Speed measurements live in `bench/`, a separate package.

<br />

<p align="center">
  <a href="https://github.com/leyscore/kalka-engine-blood"><img src="assets/readme/other.webp" width="100%" alt="The same engine, in Blood: lighter, and still experimental."></a>
</p>

## Licence

MIT, see [LICENSE](LICENSE). The libraries and data built into the engine keep their own licences, listed in [THIRD-PARTY.md](THIRD-PARTY.md).

<br />

<p align="center">
  <a href="https://kalka.design"><img src="assets/readme/footer.webp" width="100%" alt="kalka, made by Pixelers"></a>
</p>
