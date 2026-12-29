//! Controls of a video or audio player, written as a small page placed on the element.
use crate::page::Inner;
use std::rc::Rc;

const PLAY: &str = "M8 5v14l11-7z";
const SOUND: &str = "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z";
const FULL: &str = "M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z";
const MENU: &str = "M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z";

/// Bottom shadow: its opacity every 6 px, from the edge
const SHADE: [u8; 19] = [255, 253, 249, 243, 230, 212, 192, 171, 149, 125, 99, 77, 57, 40, 27, 16, 8, 3, 0];

fn icon(class: &str, d: &str) -> String {
    format!("<svg class={class} viewBox='0 0 24 24'><path d='{d}'/></svg>")
}

/// Without loaded media, like Chromium when the source is missing: greyed controls, zero duration.
/// `bare`: a video without a poster gets a grey background.
pub fn controls(video: bool, bare: bool, depth: u32) -> Rc<Inner> {
    let css = "body{margin:0;font:14px Roboto,sans-serif;overflow:hidden}div{display:flex;align-items:center;white-space:pre}svg{width:20px;height:20px;flex:none}i{flex:1 0 0;height:4px;border-radius:2px}";
    let doc = if video {
        let shade: Vec<String> = SHADE.iter().enumerate().map(|(i, a)| format!("rgb(0 0 0/{:.3}) {}px", *a as f32 / 255.0, i * 6)).collect();
        let back = if bare { "#333" } else { "none" };
        format!(
            "<style>{css}body{{color:#fff;background:linear-gradient(to top,{}),{back}}}div{{position:absolute;left:0;right:0;bottom:24px;height:48px}}svg{{padding:14px;fill:#fff;opacity:.3}}b{{flex:1}}i{{position:absolute;left:16px;right:16px;bottom:20px;background:rgb(255 255 255/.31)}}\
            @media(max-width:244px){{.t{{display:none}}}}@media(max-width:196px){{.f{{display:none}}}}@media(max-width:169px){{.s{{display:none}}}}@media(max-width:121px){{.p{{display:none}}}}\
            @media(max-height:71px){{div{{bottom:0}}i{{display:none}}}}@media(max-height:47px){{div{{display:none}}i{{display:block}}}}</style>\
            <div>{}<span class=t>0:00</span><b></b>{}{}{}</div><i></i>",
            shade.join(","),
            icon("p", PLAY),
            icon("s", SOUND),
            icon("f", FULL),
            icon("m", MENU)
        )
    } else {
        format!(
            "<style>{css}div{{position:absolute;box-sizing:border-box;inset:auto 0 0;height:min(54px,100%);padding:0 10px;border-radius:27px;background:#f1f3f4;color:rgb(0 0 0/.87)}}svg{{padding:6px;opacity:.3}}.m{{opacity:1;margin-left:auto}}span{{margin-left:5px}}i{{margin:0 16px;background:rgb(0 0 0/.21)}}\
            @media(max-width:210px){{.d{{display:none}}}}@media(max-width:180px){{span{{display:none}}}}@media(max-width:148px){{.s{{display:none}}}}@media(max-width:84px){{.p{{display:none}}i{{margin:0 12px}}}}</style>\
            <div>{}<span>0:00<a class=d> / 0:00</a></span><i></i>{}{}</div>",
            icon("p", PLAY),
            icon("s", SOUND),
            icon("m", MENU)
        )
    };
    Rc::new(Inner::lazy(doc, String::new(), false, depth + 1))
}
