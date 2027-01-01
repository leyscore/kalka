// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an agent is told about designing here. Every word is paid at each step of each design: a line
//! stays only if a design is worse without it.

/// Sent when an agent connects, with [`brief`](crate::read::brief) after it. Claude Code keeps 2,048
/// characters of the two together.
pub const HOW: &str = "Kalka is a design canvas. The document is real HTML and CSS: elements are layers, those at the top of the page are frames.

A new screen takes one or two calls, with nothing to read or ask first:
1. write_html: the whole frame, a width in px (1440 desktop, 390 phone), shared rules in one <style>, data-kalka-name on sections. The person watches it grow: for a long page write the frame with its first sections, and in the same turn one write_html with parent_id per section left.
2. done: true on the last write answers with a picture and with what is cut or overlaps. If it is right, stop and say in a sentence what you made; else mend it in one batch_update or edit_html.
A change: get_selection if they say \"this\", else find_nodes; then batch_update for looks and words, edit_html for structure. Never write a whole screen again to change a part.
A reusable piece with settings is a component in code: get_design_guide components.

Any CSS draws: flex, grid, gradients, filters, blend modes, transforms, :hover, @media. No script, nothing from the web. Icons are inline <svg>. Fonts: Inter, Geist, Geist Mono, Bricolage Grotesque, and the computer's.

Motion: plain CSS @keyframes on opacity and transform, which the person then edits on a timeline. A page that presents may have one entrance: its lead, 400 to 700ms, ease-out, fill both. Tools and forms stay still. No loop unless asked.

Look: decide from the subject; real words, one strong idea, clear sizes, one accent, one spacing scale, text at 4.5:1. Not what machines make: purple gradients, three equal cards, emoji icons, invented numbers. Use the document's variables and classes.";

/// The same when what is open is a site made elsewhere.
pub const ON_A_SITE: &str = "This is Build, in Kalka: a page of the person's real website, on a canvas. Each element knows which piece of the site it is. What you change is prepared here; only the person sends it.

1. find_nodes for what they name (get_selection if they say \"this\").
2. batch_update for words and looks, all in one call; reparent_node for order; clone_node for one more of the same; write_html with parent_id for a new section; delete_node.
3. Each answer says what the site does not take: that is already taken back. Try another way once, else tell the person.
4. review_site_changes at the end, and one sentence on what waits for them. Never say it is sent or online.

- Ids are those of the page that is open: look again on another one.
- Match the site: get_html of a neighbour ends with its colors, fonts and spacing. Use those.
- data-kalka-name names a layer you write: its id comes back.
- Inline styles only, with real values: no <style>, new class, variable, script or animation.
- Keep data-kalka-from in the HTML you edit: it says what each element is on the site.
- For phones: open_site_page size phone, change styles there, then back to desktop. Words and order hold at every size.
- Every button alike, or a color of the site: style_whole_site.
- Words of articles and products are written in the site's own tool, not here. bind_to_data shows one of their fields.";

pub const GUIDE: &str = "# Designing in Kalka

## Few calls
A screen is one write_html with done: true, or one call per section in the same turn, the last with done: true. Its answer holds a picture and what is cut or overlaps. Mend that in one batch_update. A small change is one call. Several tools can be called in the same turn: they run in order.

## The HTML
- A frame needs a width in pixels; its height follows its content unless you set one.
- In <style>, a rule for one class becomes a class of the document, and :root variables become its variables: people change them for every layer at once. Any other rule (.card p, :hover, @media) is kept and only sees the layer it came with.
- What repeats is a component, with settings: get_design_guide components. Use those the document has.
- A design becomes a real project, open in Build, with make_project (through run_tool): what the person means by \"build it\", \"move it to Build\" or \"make it an app\". It is not for you to write that code.
- Name what people will look for with data-kalka-name: sections, cards, buttons. Not every wrapper.
- Lay out with flex and grid and gap. Margins of headings and paragraphs start at 0. box-sizing is border-box.
- replace_id gives a layer new HTML and keeps its id. A name works in place of an id when only one layer has it.
- Pictures are data: addresses or files of the document (../assets/images/…). find_photo gets a stock photo and find_icons all the icons of a screen, through run_tool. Without a photo, a colour or a drawing in <svg> is better than a grey box with a cross.

## The look
- Start from who reads it and the one thing they must take away. One element leads; the rest is quieter.
- Two typefaces at most. Titles near 1.05 in line-height and tight in spacing, text near 1.5 and 45 to 75 characters a line.
- A display size at least three times the body on a landing page, much less in an application, where density helps.
- One accent on a quiet palette. Text at 4.5:1, large text at 3:1. Space from one scale of 4 or 8.
- Edges that should align do. Corners inside a rounded box are smaller than its own.
- Write what the product would say. No filler, no invented customer, number or quote.
";

pub const TOPICS: &[&str] = &["critique", "system", "phone", "components", "motion", "interactions", "site"];
pub fn topic(t: &str) -> Option<&'static str> {
    Some(match t {
        "critique" => {
            "# Looking at a design as a stranger would
Take a picture, then answer in order, with the layer's id each time:
1. What does the eye meet first? Is it what matters most?
2. What can be taken out without losing anything?
3. Which sizes, colours, corners and spaces are nearly the same and should be the same?
4. What is hard to read: too small, too pale, too long a line?
5. What could belong to any other product? Replace it with something only this one would show.
6. States: empty, loading, error, long words, one item, a hundred items.
Mend the three that matter most; name the others."
        }
        "components" => {
            "# Components in code
What repeats with other words or in other sizes is a component: write_component makes it, use_component puts instances of it, through run_tool. The person changes the same settings in a panel and the same code beside the canvas.

export default function Button({ label = \"Send\", size = \"md\", color = \"#2f5bea\", count = 0, busy = false, children }) {
  const pad = { sm: 8, md: 12, lg: 18 }[size]
  return (
    <Frame flex=\"row\" items=\"center\" gap={8} px={pad * 1.5} py={pad} bg={color} rounded={10} opacity={busy ? 0.6 : 1}>
      <Text size={15} weight={600} color=\"#ffffff\">{label}</Text>
      {count > 0 && <Text size={12} color=\"#ffffff\">{count}</Text>}
      {children}
    </Frame>
  )
}

- Each parameter is a setting, and its default says its kind: words, a number, true or false, a color. Words that the code compares or looks up in a list are a choice. children is a slot.
- Elements: Frame, Text, Rectangle, Ellipse, svg, and the other components by name: <Button label=\"Go\" />. One at the top.
- Props in pixels and CSS colors: w, h (a number, \"hug\", \"fill\"), flex (\"row\", \"col\"), gap, p, px, py, justify, items, wrap, grow, bg, stroke, strokeWidth, rounded, shadow, opacity, size, weight, color, font, lineHeight, letterSpacing, textAlign, name. designVar(\"accent\") is a variable of the document.
- const, map, conditions, templates and functions work. No state, hook or import.
- A sheet that shows its states is made of instances, one for each. Say to the person that they change a state on its copy there, then press Apply to component.
- Few settings, named as a developer would; what never changes stays in the code."
        }
        "system" => {
            "# A design system in a document
1. Variables first, one set_variable for all: colours by role (ink, muted, ground, line, accent), not by name of colour; sizes of text; the spacing scale; corners.
2. Classes for what repeats: button, field, card, tag, each with var().
3. A frame that shows them: the palette with its uses, the scale of text on real sentences, each control in each state.
4. Then the screens, only with these."
        }
        "motion" => {
            "# What moves, and why
Move a thing only to say one of these: what matters most, where it came from, that it answered, that it waits. If taking the motion out loses nothing, take it out.
- A page that presents: one entrance, the lead first. What is below the first screen stays still.
- An answer to a hand (:hover, :active): transition of 120 to 200ms on colour or a move of 1 to 4px.
- What opens: 200 to 300ms, from the side it comes from. What closes goes faster.
- Longer only when asked: a story, a launch film, a logo.
Write @keyframes with the usual properties (opacity, transform, filter: blur, colours, size, corners, letter-spacing, stroke-dashoffset) and cubic-bezier() or steps(): they become keys on the timeline by themselves. The last key is the design at rest. To change what moves already, get_animations then animate_layers, not the HTML."
        }
        "interactions" => {
            "# What a layer does when it is used
set_interactions takes, by layer, lines that say when, then what: `click: go 2:4`. Several things one after the other: `;`. A layer is named by its id; without one, it is the layer itself.
When: click, double-click, hover, press, long-press, drag, swipe left, mouse (moves over it), enter, leave, down, up, open (its screen opens), in-view, out-of-view, scroll, after 800ms, key Ctrl+K, changed count, video-at 3s, video-end. hover and press undo what they did when they end.
What:
- go 2:4, overlay 2:4, swap 2:4, back, close, scroll 2:4 (to a layer of this screen), url https://… here
- change 2:4: to this variant of the component it is in
- play 2:4 once|back|turn|loop: the animation it has, which waits for this; turn goes one way then the other, loop is for a Lottie or a 3D object. With scroll or mouse, it goes as far as they are.
- style 2:4 { opacity: 0.5; color: red } 200ms out turn
- follow 2:4 20%: with mouse, it goes that much with it
- wait 300ms
- set count = count + 1 (state: {count: 0} makes it, once); mode Theme = Dark
- if count > 2 { go 2:4 } else { style { opacity: 1 } }
- video 2:4 play|pause|toggle|mute|unmute|forward 5s|backward 5s|at 12s
How it goes there, after go, overlay, swap, scroll, change and style: dissolve, smart (layers of the same name go from one place to the other), move-in, move-out, push, slide-in, slide-out, with left, right, up or down; a time; in, out, both, even, out-back, gentle, quick, bouncy, slow, cubic-bezier() or spring(mass, stiffness, damping).
Which to choose:
- To a detail: go, push left 300ms out; it has a way back, with back. Tabs: go, at once. A menu, a dialog: overlay, dissolve 150ms, and close in it.
- The same thing larger on the next screen: smart, and the same names.
- A change of colour or a small move under the pointer: :hover and transition in the CSS, not this.
- What a reader comes to: in-view: play, once each, never for what is seen first.
- Every button that looks ready to be pressed does something, or says why not."
        }
        "site" => ON_A_SITE,
        "phone" => {
            "# A screen for a phone
390 × 844 for one screen; let the height go for a page that scrolls. 59px at the top and 34px at the bottom belong to the system. What is touched is at least 44px. Text from 15px, 17px for reading. What is done most is within reach of the thumb. One column, margins of 16 or 20px."
        }
        _ => return None,
    })
}
