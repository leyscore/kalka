// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A shop of three pages, through each writer.
use super::*;
use kalka_proto::model::{Action, Do, On, Reaction};

const STYLES: &str = ".card:hover { border-color: red } h2 { font-weight: 600 }";
fn card(name: &str, price: &str) -> String {
    format!(r#"<div data-kalka-name="Box card" class="card" style="display: flex; flex-direction: column; gap: 8px; padding: 24px"><img src="../assets/{name}.png" alt="{name}"><h2 style="font-size: 24px">{name}</h2><p data-kalka-name="Price" style="font-size: 16px">{price}</p></div>"#)
}
fn page(id: &str, name: &str, more: &str, body: &str) -> String {
    format!(concat!(
        r#"<div data-kalka-id="{id}" data-kalka-name="{name}" style="width: 1200px; height: 900px; background-color: #ffffff; display: flex; flex-direction: column; overflow: hidden{more}">"#,
        r#"<header style="display: flex; gap: 24px; padding: 24px"><span data-kalka-id="{id}-logo">Escale</span><button data-kalka-id="{id}-go">Nos boîtes</button><p>Panier</p></header>{body}"#,
        r#"<footer style="padding: 24px"><p>Fait à la main {{ici}}</p></footer></div>"#
    ), id = id, name = name, more = more, body = body)
}
fn shop() -> Doc {
    let mut d = Doc::new();
    d.read_sheet("styles.css", STYLES);
    let cards = |n: &[(&str, &str)]| n.iter().map(|c| card(c.0, c.1)).collect::<String>();
    let html = [
        page("a", "Boîtes", "", &format!(r#"<main style="display: grid; grid-template-columns: 1fr 1fr">{}</main>"#, cards(&[("Sardines", "4 €"), ("Thon", "6 €")]))),
        page("h", "Accueil", "; gap: 4px", &format!(r#"<h1 data-kalka-id="h1" style="font-size: 80px; padding: 40px">Le poisson de la mer</h1>{}"#, card("Moules &quot;extra&quot;", "5 €"))),
        page("p", "404", "", "<p>Rien ici pour vous</p>"),
        r#"<div data-kalka-id="hm" data-kalka-props='{"responsiveSource":"h"}' data-kalka-name="Accueil" style="width: 390px; height: 1200px; background-color: #ffffff; display: flex; flex-direction: column; gap: 4px; overflow: hidden"><h1 data-kalka-props='{"responsiveSource":"h1"}' style="font-size: 40px; padding: 40px 16px">Le poisson de la mer</h1></div>"#.into(),
        r#"<div data-kalka-id="i" data-kalka-name="Icon" style="width: 24px; height: 24px"></div>"#.into(),
    ];
    let (body, _) = d.read_page(&format!("<html><body>{}</body></html>", html.concat()));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Boutique".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    for (from, to) in [("h-go", "a"), ("a-logo", "h")] {
        let id = d.by_kalka_id(from).unwrap();
        kalka_proto::model::write(&mut d, id, &[Reaction::new(On::Click, vec![Action::to(Do::Navigate, to)])])
    }
    let boards: Vec<_> = d.layers(body).collect();
    boards.iter().enumerate().for_each(|(i, b)| d.read_place(*b, i as f32 * 1300.0, 0.0));
    d
}
fn roots(d: &Doc) -> Vec<Root> {
    let px = |i, n| kalka_style::value::px(&d.look(i, n));
    roots_of(d, 0, &|i| Some([d.place(i).0, d.place(i).1, px(i, "width")?, px(i, "height")?]))
}
fn read(file: &str) -> Option<Vec<u8>> {
    file.ends_with(".png").then(|| b"picture".to_vec())
}
pub(super) fn named(name: &str) -> Launch {
    Launch { name: name.into(), ..Launch::default() }
}
fn said(d: &Doc) -> Launch {
    let card = |title: &str, description: &str| Card { title: title.into(), description: description.into(), image: Some(b"photo".to_vec()) };
    let cards = [("h", card("Escale, le \"bon\" poisson", "Des boîtes <pleines> de {mer} & de {{ sel }}")), ("a", Card { title: "Toutes nos boîtes".into(), ..Card::default() })];
    Launch { address: "www.escale.fr/accueil".into(), language: "fr-CA".into(), icon: Some(b"icon".to_vec()), cards: cards.into_iter().map(|(i, c)| (d.by_kalka_id(i).unwrap(), c)).collect(), ..named("Escale") }
}
fn made(to: Target) -> Vec<(String, String)> {
    let d = shop();
    let files = write_site(&d, &roots(&d), &read, &said(&d), to).unwrap();
    // To look at them, or to build them with their own tools.
    if let Ok(dir) = std::env::var("KALKA_OUT") {
        for f in &files {
            let path = std::path::Path::new(&dir).join(to.id()).join(&f.path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, &f.bytes).unwrap()
        }
    }
    files.into_iter().map(|f| (f.path, String::from_utf8_lossy(&f.bytes).into_owned())).collect()
}

#[test]
fn artboards_become_pages() {
    let d = shop();
    let s = Site::of(&d, &roots(&d), &read, &said(&d), &|r| format!("/{r}")).unwrap();
    assert_eq!(s.pages.iter().map(|p| (p.name.as_str(), p.route.as_str())).collect::<Vec<_>>(), [("Accueil", ""), ("Boîtes", "boites"), ("404", "404")]);
    assert_eq!((s.lang.as_str(), s.address.as_deref()), ("fr-CA", Some("https://www.escale.fr")));
    assert_eq!(s.pages.iter().map(|p| s.title(p)).collect::<Vec<_>>(), ["Escale, le \"bon\" poisson", "Toutes nos boîtes", "404 | Escale"]);
    assert_eq!(Site::of(&d, &roots(&d), &read, &named(""), &|r| r.into()).unwrap().lang, "fr");
    let props = |n: &str| s.parts.iter().find(|p| p.name == n).unwrap_or_else(|| panic!("{n}")).props.iter().map(|p| p.name.as_str()).collect::<Vec<_>>();
    assert_eq!(props("BoxCard"), ["image", "title", "price"]);
    assert_eq!(s.frame.as_ref().map(|f| (f.before.len(), f.after.len())), Some((0, 1)));
    // The phone's version is said by the sheet, not drawn twice.
    let phone = s.css.split_once("@media (max-width: 767px)").unwrap().1;
    assert!(phone.contains("font-size: 40px") && phone.contains("padding-left: 16px"), "{phone}");
    assert!(s.css.contains("min-height: 900px") && !s.css.contains(" width: 1200px"), "{}", s.css);
}
fn of<'a>(files: &'a [(String, String)], path: &str) -> &'a str {
    &files.iter().find(|f| f.0 == path).unwrap_or_else(|| panic!("{path} in {:?}", files.iter().map(|f| &f.0).collect::<Vec<_>>())).1
}
#[test]
fn astro() {
    let files = made(Target::Astro);
    let home = of(&files, "src/pages/index.astro");
    assert!(home.contains(r#"<a class="nos-boites" href="/boites">Nos boîtes</a>"#) && home.contains(r#"<BoxCard image="/images/Moules%20%22extra%22.png" title={"Moules \"extra\""} price="5 €" />"#), "{home}");
    let layout = of(&files, "src/layouts/Layout.astro");
    assert!(layout.contains("<div class={look}>\n      <slot />\n      <footer") && layout.contains("&#123;ici&#125;") && layout.contains(r#"<html lang="fr-CA">"#), "{layout}");
    assert!(of(&files, "src/components/BoxCard.astro").ends_with("</div>"));
    of(&files, "public/images/Thon.png");
    assert!(home.contains(r#"<Layout title={"Escale, le \"bon\" poisson"} description={"Des boîtes <pleines> de {mer} & de {{ sel }}"} image="/images/share-home.jpg" look="#), "{home}");
    assert!(layout.contains("content={description}") && layout.contains("href=\"/icon.png\"") && layout.contains("rel=\"sitemap\""), "{layout}");
    assert!(of(&files, "astro.config.mjs").contains("site: \"https://www.escale.fr\",\n  integrations: [sitemap()]") && of(&files, "package.json").contains("@astrojs/sitemap"));
    assert!(of(&files, "public/robots.txt").ends_with("Sitemap: https://www.escale.fr/sitemap-index.xml\n"));
    assert_eq!((of(&files, "public/icon.png"), of(&files, "public/images/share-home.jpg")), ("icon", "photo"))
}
/// A site nobody said anything of is written as before.
#[test]
fn nothing_said_is_nothing_written() {
    let d = shop();
    for to in Target::ALL {
        for f in write_site(&d, &roots(&d), &read, &named("Escale"), *to).unwrap().iter().filter(|f| f.path != "functions.php") {
            let text = String::from_utf8_lossy(&f.bytes);
            assert!(!["og:", "robots", "sitemap", "icon.png"].iter().any(|w| text.contains(w)) && !f.path.contains("robots"), "{}: {text}", f.path)
        }
    }
}
#[test]
fn addresses_as_people_write_them() {
    for (said, is) in [("escale.fr", "https://escale.fr"), (" HTTP://Escale.fr:8080/a?b ", "http://escale.fr:8080"), ("https://boîtes.fr/", "https://boîtes.fr"), ("localhost:3000", "https://localhost:3000")] {
        assert_eq!(origin(said).as_deref(), Some(is))
    }
    for no in ["", "escale", "javascript://a.b", "a b.fr", "x'.fr", "a..fr", "https://\"><script>.fr", "a.fr:x"] {
        assert_eq!(origin(no), None, "{no}")
    }
}
#[test]
fn react() {
    let files = made(Target::React);
    let home = of(&files, "src/routes/index.tsx");
    assert!(home.contains("createFileRoute('/')") && home.contains(r#"<BoxCard image="/images/Moules%20%22extra%22.png" title={"Moules \"extra\""} price="5 €" />"#) && home.contains(r#"<a className="nos-boites" href="/boites">"#), "{home}");
    let root = of(&files, "src/routes/__root.tsx");
    assert!(root.contains("<div className={look}>\n          {children}\n          <footer") && root.contains(r#"{"Fait à la main {ici}"}"#), "{root}");
    assert!(of(&files, "src/components/BoxCard.tsx").contains("price: string"));
    assert!(home.contains("{ name: 'description', content: \"Des boîtes <pleines> de {mer} & de {{ sel }}\" }") && home.contains("{ property: 'og:image', content: \"https://www.escale.fr/images/share-home.jpg\" }"), "{home}");
    assert!(home.contains("links: [{ rel: 'canonical', href: \"https://www.escale.fr/\" }]") && root.contains("{ rel: 'icon', href: '/icon.png', type: 'image/png' }"), "{root}");
    assert!(of(&files, "vite.config.ts").contains("sitemap: { enabled: true, host: \"https://www.escale.fr\" } }),") && of(&files, "public/robots.txt").contains("escale.fr/sitemap.xml"));
}
#[test]
fn what_is_kept_as_it_was_is_read() {
    let (tag, attrs, inside) = opened("<style media='print' data-x=1 hidden>a > b {}</style>").unwrap();
    assert_eq!((tag, attrs.len(), attrs[0].1.as_str(), inside), ("style", 3, "print", "a > b {}"));
    assert!(opened("<!-- a -->").is_none() && opened("<style media=").is_none())
}
#[test]
fn shopify() {
    let files = made(Target::Shopify);
    for f in files.iter().filter(|f| f.0.ends_with(".json")) {
        serde_json::from_str::<serde_json::Value>(&f.1).unwrap_or_else(|e| panic!("{}: {e}", f.0));
    }
    for f in files.iter().filter(|f| f.0.starts_with("sections/")) {
        let schema = f.1.split_once("{% schema %}").unwrap().1.split_once("{% endschema %}").unwrap().0;
        serde_json::from_str::<serde_json::Value>(schema).unwrap_or_else(|e| panic!("{}: {e}", f.0));
    }
    let main = of(&files, "sections/main.liquid");
    assert!(main.contains("{%- for block in section.blocks -%}") && main.contains("{{ block.settings.price | escape }}") && main.contains(r#""type": "image_picker""#), "{main}");
    assert!(of(&files, "templates/page.boites.json").contains(r#""image_file": "Thon.png""#));
    assert!(of(&files, "sections/footer.liquid").contains(r#""class": "footer""#));
    let layout = of(&files, "layout/theme.liquid");
    assert!(layout.contains("{% section 'footer' %}") && layout.contains("{%- elsif template.suffix == 'boites' -%}class=\"page\""), "{layout}");
    of(&files, "templates/404.json");
    assert!(layout.contains("{%- if template.name == 'index' -%}Des boîtes") && layout.contains("{{ '{{' }} sel }}") && layout.contains("https:{{ 'share-home.jpg' | asset_url }}"), "{layout}");
    assert!(layout.contains("settings.favicon") && of(&files, "config/settings_schema.json").contains("favicon"));
    of(&files, "assets/share-home.jpg");
}
#[test]
fn words_that_look_like_liquid_stay_words() {
    let files = shopify::write(Site::of(&shop(), &roots(&shop()), &read, &named("{% endschema %}"), &shopify::url).unwrap());
    let text = |p: &str| String::from_utf8(files.iter().find(|f| f.path == p).unwrap().bytes.clone()).unwrap();
    assert!(text("config/settings_schema.json").contains("endschema"));
    assert_eq!(shopify::plain("a {{ b }} {% c %}"), "a {{ '{{' }} b }} {{ '{%' }} c %}")
}
#[test]
fn wordpress() {
    let files = made(Target::WordPress);
    let home = of(&files, "patterns/page-home.php");
    assert!(home.contains("<!-- wp:kalka/text --><a class=\"nos-boites\" href=\"<?php echo esc_url( kalka_link( 'boites' ) ); ?>\">Nos boîtes</a><!-- /wp:kalka/text -->"), "{home}");
    assert!(home.contains("<!-- wp:heading {\"level\":1") && home.contains("get_theme_file_uri( 'assets/Moules--extra-.png' )"), "{home}");
    assert!(of(&files, "patterns/part-box-card.php").contains(" * Categories: escale\n"));
    assert!(of(&files, "parts/footer.html").contains("escale/footer") && of(&files, "templates/404.html").contains("escale/page-404"));
    let page = of(&files, "templates/page.html");
    assert!(page.starts_with("<!-- wp:kalka/box -->") && page.find("wp:post-content") < page.find("\"slug\":\"footer\""), "{page}");
    let design: serde_json::Value = serde_json::from_str(of(&files, "design.json")).unwrap();
    assert_eq!((design["pages"][1]["route"].as_str(), design["classes"][0].as_str()), (Some("boites"), Some("page")));
    assert!(design["pages"][0]["ground"].as_str().unwrap().contains("flex-direction: column"), "{design}");
    assert_eq!((design["pages"][0]["image"].as_str(), design["icon"].as_str(), design["cards"].as_bool()), (Some("share-home.jpg"), Some("icon.png"), Some(true)));
    of(&files, "assets/share-home.jpg");
}
/// What a document says is never code for the server that shows it.
#[test]
fn nothing_said_in_a_document_runs_in_php() {
    let marks = ["\u{f8f0}x' . system('id') . '\u{f8f2}", "<\u{f8f2}?php evil(); ?>", "<\u{f8f0}none\u{f8f2}?= evil() ?>", "<?php evil(); ?>"];
    let html = format!(r#"<div data-kalka-name="*/ evil(); /* ?&gt;" style="width: 1200px; height: 900px"><p title="{0}">{1}</p><style>{2}</style><!-- wp:html --><script>"{3}"</script><svg><text>{0}</text></svg></div>"#, marks[0], marks[1], marks[2], marks[3]);
    let mut d = Doc::new();
    let (body, _) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "P".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    let mut evil = named("*/ evil(); ?><?php evil(); /*");
    evil.cards.insert(d.layers(body).next().unwrap(), Card { title: "<?php evil(); ?>".into(), description: "' . evil() . '".into(), image: None });
    let files = write_site(&d, &roots(&d), &read, &evil, Target::WordPress).unwrap();
    for f in files.iter().filter(|f| f.path.ends_with(".php") && f.path != "functions.php") {
        let text = String::from_utf8_lossy(&f.bytes);
        let mut rest = &*text;
        while let Some((_, code)) = rest.split_once("<?") {
            let (code, after) = code.split_once("?>").unwrap();
            let comment = code.starts_with("php\n/**\n") && code.matches("*/").count() == 1 && code.ends_with("*/\n");
            assert!(comment || code == "php echo '<?'; ", "{code}\n{text}");
            rest = after
        }
    }
    let style = files.iter().find(|f| f.path == "style.css").unwrap();
    assert_eq!(String::from_utf8_lossy(&style.bytes).matches("*/").count(), 1);
}

fn shelf(boards: &[(&str, &str, String)]) -> Vec<(String, String)> {
    let mut d = Doc::new();
    d.read_sheet("styles.css", STYLES);
    let html: String = boards.iter().map(|(id, name, body)| page(id, name, "", &format!("<main style=\"display: grid\">{body}</main>"))).collect();
    let (body, _) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Boutique".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    let all: Vec<_> = d.layers(body).collect();
    all.iter().enumerate().for_each(|(i, b)| d.read_place(*b, i as f32 * 1300.0, 0.0));
    write_site(&d, &roots(&d), &read, &named("Escale"), Target::React).unwrap().into_iter().map(|f| (f.path, String::from_utf8_lossy(&f.bytes).into_owned())).collect()
}
const TINS: [(&str, &str); 3] = [("Sardines", "4 €"), ("Thon", "6 €"), ("Moules", "6 €")];
/// What a back would give is in one folder, away from what draws it.
#[test]
fn what_repeats_is_data() {
    let tins: String = TINS.iter().map(|c| card(c.0, c.1)).collect();
    let files = shelf(&[("h", "Accueil", tins.clone()), ("b", "Boîtes", tins + &card("Anchois", "3 €"))]);
    let paths = files.iter().map(|f| f.0.as_str()).filter(|p| p.starts_with("src/data/")).collect::<Vec<_>>();
    assert_eq!(paths, ["src/data/boxCards.ts", "src/data/boitesBoxCards.ts"]);
    let data = of(&files, paths[0]);
    assert!(data.contains("export const boxCards: BoxCardProps[] = [") && data.contains(r#"title: "Thon""#), "{data}");
    let home = of(&files, "src/routes/index.tsx");
    // Two have the same price: only a title tells one from another.
    assert!(home.contains("{boxCards.map((item) => (") && home.contains("<BoxCard key={item.") && !home.contains("item.price") && home.contains("import { boxCards } from '../data/boxCards'"), "{home}");
    assert!(!home.contains("Thon"), "{home}");
    let readme = of(&files, "README.md");
    assert!(readme.contains("src/data") && readme.contains("createServerFn"), "{readme}")
}
/// The same list on two pages is one file; two in a row stay in the page.
#[test]
fn a_list_is_said_once() {
    let tins: String = TINS.iter().map(|c| card(c.0, c.1)).collect();
    let files = shelf(&[("h", "Accueil", tins.clone()), ("b", "Boîtes", tins)]);
    assert_eq!(files.iter().filter(|f| f.0.starts_with("src/data/")).count(), 1);
    let files = shelf(&[("h", "Accueil", TINS[..2].iter().map(|c| card(c.0, c.1)).collect())]);
    assert_eq!(files.iter().filter(|f| f.0.starts_with("src/data/")).count(), 0);
}
/// Nobody drew it for a computer: there, it is as it was drawn, in the middle.
#[test]
fn what_is_drawn_for_a_phone_keeps_its_width() {
    let made = |boards: &[(&str, u32, &str)]| {
        let mut d = Doc::new();
        let html: String = boards.iter().map(|(name, w, head)| format!(r#"<div data-kalka-id="{name}" data-kalka-name="{name}" style="width: {w}px; height: 844px; background-color: #123456; display: flex; flex-direction: column"><header style="width: {head}; height: 200px">Radis</header><p>Bonjour</p></div>"#)).collect();
        let (body, _) = d.read_page(&format!("<html><body>{html}</body></html>"));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "App".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        let s = Site::of(&d, &roots(&d), &read, &named("Radis"), &|r| format!("/{r}")).unwrap();
        let files = write_site(&d, &roots(&d), &read, &named("Radis"), Target::React).unwrap();
        (s.css, files.iter().any(|f| String::from_utf8_lossy(&f.bytes).contains("data-drawn-at=")))
    };
    let (css, says) = made(&[("Inscription", 402, "402px")]);
    assert!(css.contains("max-width: 402px") && css.contains("margin-left: auto") && css.contains("min-height: 844px") && says, "{css}");
    assert!(css.contains("body {\n  background-color: #123456"), "{css}");
    assert!(made(&[("Inscription", 390, "100%")]).0.contains("max-width: 390px"));
    let (css, says) = made(&[("Accueil", 1440, "100%")]);
    assert!(!css.contains("max-width") && !css.contains("body {\n  background") && !says, "{css}");
    // With a page for computers beside it, each is for its windows; between the two, what cannot follow stays whole.
    let (css, says) = made(&[("Accueil", 1440, "100%"), ("Accueil mobile", 390, "390px")]);
    assert!(css.matches("max-width: 390px").count() == 1 && css.contains(".phone-only") && !says, "{css}");
    assert!(!made(&[("Accueil", 1440, "100%"), ("Accueil mobile", 390, "100%")]).0.contains("max-width: 390px"))
}
