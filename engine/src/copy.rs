//! Property by property copy. File generated once, then maintained by hand.
use crate::style::*;
use std::rc::Rc;

/// Copies a property from one style to another (inherit, initial, revert). False if the name is unknown.
pub fn copy(d: &mut Style, s: &Style, n: &str) -> bool {
    match n {
        "color" => {
            d.color = s.color.clone();
        }
        "font-family" => {
            d.family = s.family.clone();
        }
        "font-size" => {
            d.font_size = s.font_size.clone();
            d.fkw = s.fkw;
            d.fabs = s.fabs;
        }
        "font-weight" => {
            d.weight = s.weight.clone();
        }
        "font-style" => {
            d.fstyle = s.fstyle.clone();
        }
        "font-stretch" => {
            d.stretch = s.stretch.clone();
        }
        "font-feature-settings" => {
            d.features = s.features.clone();
        }
        "font-variation-settings" => {
            d.variations = s.variations.clone();
        }
        "font-variant-caps" => {
            d.caps = s.caps.clone();
        }
        "font-variant-position" => {
            d.font_pos = s.font_pos.clone();
        }
        "font-variant-ligatures" => {
            d.ligatures = s.ligatures.clone();
        }
        "font-variant-numeric" => {
            d.numeric = s.numeric.clone();
        }
        "font-variant-east-asian" => {
            d.east_asian = s.east_asian.clone();
        }
        "font-variant-alternates" => {
            d.alternates = s.alternates.clone();
            d.alt_names = s.alt_names.clone();
        }
        "font-language-override" => {
            d.lang_ov = s.lang_ov.clone();
        }
        "font-variant-emoji" => {
            d.emoji_variant = s.emoji_variant.clone();
        }
        "font-kerning" => {
            d.kerning = s.kerning.clone();
        }
        "font-optical-sizing" => {
            d.optical = s.optical.clone();
        }
        "font-synthesis-weight" => {
            d.synth_weight = s.synth_weight.clone();
        }
        "font-synthesis-style" => {
            d.synth_style = s.synth_style.clone();
        }
        "font-synthesis-small-caps" => {
            d.synth_caps = s.synth_caps.clone();
        }
        "text-rendering" => {
            d.geometric = s.geometric.clone();
        }
        "font-size-adjust" => {
            d.size_adjust = s.size_adjust.clone();
        }
        "font-palette" => {
            d.palette = s.palette.clone();
        }
        "line-height" => {
            d.line_height = s.line_height.clone();
        }
        "letter-spacing" => {
            d.letter = s.letter.clone();
        }
        "word-spacing" => {
            d.word = s.word.clone();
        }
        "white-space-collapse" => {
            d.ws = s.ws.clone();
        }
        "text-wrap-mode" => {
            d.nowrap = s.nowrap.clone();
        }
        "text-wrap-style" => {
            d.wrap_style = s.wrap_style.clone();
        }
        "word-break" => {
            d.word_break = s.word_break.clone();
        }
        "overflow-wrap" => {
            d.ov_wrap = s.ov_wrap.clone();
        }
        "line-break" => {
            d.line_break = s.line_break.clone();
        }
        "hyphens" => {
            d.hyphens = s.hyphens.clone();
        }
        "hyphenate-limit-chars" => {
            d.hyph_lim = s.hyph_lim;
        }
        "hyphenate-character" => {
            d.hyphen_char = s.hyphen_char.clone();
        }
        "tab-size" => {
            d.tab_size = s.tab_size.clone();
        }
        "text-align" => {
            d.talign = s.talign.clone();
        }
        "text-align-last" => {
            d.talign_last = s.talign_last.clone();
        }
        "text-justify" => {
            d.tjustify = s.tjustify.clone();
        }
        "text-indent" => {
            d.indent = s.indent.clone();
        }
        "text-transform" => {
            d.ttransform = s.ttransform.clone();
        }
        "direction" => {
            d.dir = s.dir.clone();
        }
        "writing-mode" => {
            d.wm = s.wm.clone();
        }
        "text-orientation" => {
            d.orient = s.orient.clone();
        }
        "text-combine-upright" => {
            d.combine = s.combine.clone();
        }
        "visibility" => {
            d.vis = s.vis.clone();
        }
        "list-style-type" => {
            d.lst = s.lst.clone();
        }
        "list-style-position" => {
            d.lst_in = s.lst_in.clone();
        }
        "list-style-image" => {
            d.lst_img = s.lst_img.clone();
        }
        "quotes" => {
            d.quotes = s.quotes.clone();
        }
        "border-collapse" => {
            d.bcollapse = s.bcollapse.clone();
        }
        "border-spacing" => {
            d.bspacing = s.bspacing.clone();
        }
        "caption-side" => {
            d.caption_bottom = s.caption_bottom.clone();
        }
        "empty-cells" => {
            d.empty_hide = s.empty_hide.clone();
        }
        "text-shadow" => {
            d.tshadow = s.tshadow.clone();
        }
        "-webkit-text-fill-color" => {
            d.fill_color = s.fill_color.clone();
        }
        "-webkit-text-stroke-width" => {
            d.text_stroke.0 = s.text_stroke.0.clone();
        }
        "-webkit-text-stroke-color" => {
            d.text_stroke.1 = s.text_stroke.1.clone();
        }
        "text-emphasis-style" => {
            d.emphasis = s.emphasis.clone();
        }
        "text-emphasis-color" => {
            d.emphasis = s.emphasis.clone();
        }
        "text-emphasis-position" => {
            d.emph_under = s.emph_under.clone();
        }
        "text-underline-position" => {
            d.under_pos = s.under_pos.clone();
        }
        "text-underline-offset" => {
            d.under_off = s.under_off.clone();
        }
        "text-decoration-skip-ink" => {
            d.skip_ink = s.skip_ink.clone();
        }
        "image-rendering" => {
            d.img_render = s.img_render.clone();
        }
        "color-scheme" => {
            d.dark = s.dark.clone();
        }
        "accent-color" => {
            d.accent = s.accent.clone();
        }
        "orphans" => {
            d.orphans = s.orphans.clone();
        }
        "widows" => {
            d.widows = s.widows.clone();
        }
        "hanging-punctuation" => {
            d.hanging = s.hanging.clone();
        }
        "ruby-position" => {
            d.ruby_under = s.ruby_under.clone();
        }
        "ruby-align" => {
            d.ruby_align = s.ruby_align.clone();
        }
        "ruby-overhang" => {
            d.ruby_over = s.ruby_over
        }
        "text-box-edge" => {
            d.text_box_edge = s.text_box_edge.clone();
        }
        "text-fit" => d.text_fit = s.text_fit,
        "math-depth" => d.math_depth = s.math_depth,
        "math-style" => d.math_style = s.math_style,
        "math-shift" => d.math_shift = s.math_shift,
        "text-autospace" => {
            d.autospace = s.autospace.clone();
        }
        "text-spacing-trim" => {
            d.spacing_trim = s.spacing_trim.clone();
        }
        "pointer-events" => {
            d.pointer_none = s.pointer_none.clone();
        }
        "fill" => {
            d.fill = s.fill.clone();
        }
        "fill-opacity" => {
            d.fill_op = s.fill_op.clone();
        }
        "fill-rule" => {
            d.fill_even = s.fill_even.clone();
        }
        "stroke" => {
            d.stroke = s.stroke.clone();
        }
        "stroke-opacity" => {
            d.stroke_op = s.stroke_op.clone();
        }
        "stroke-width" => {
            d.stroke_w = s.stroke_w.clone();
        }
        "stroke-linecap" => {
            d.line_cap = s.line_cap.clone();
        }
        "stroke-linejoin" => {
            d.line_join = s.line_join.clone();
        }
        "stroke-miterlimit" => {
            d.miter = s.miter.clone();
        }
        "stroke-dasharray" => {
            d.dash = s.dash.clone();
        }
        "stroke-dashoffset" => {
            d.dash_off = s.dash_off.clone();
        }
        "clip-rule" => {
            d.clip_even = s.clip_even.clone();
        }
        "marker-start" => {
            d.marker[0] = s.marker[0].clone();
        }
        "marker-mid" => {
            d.marker[1] = s.marker[1].clone();
        }
        "marker-end" => {
            d.marker[2] = s.marker[2].clone();
        }
        "paint-order" => {
            d.paint_order = s.paint_order.clone();
        }
        "text-anchor" => {
            d.anchor = s.anchor.clone();
        }
        "dominant-baseline" => {
            d.dom_base = s.dom_base.clone();
        }
        "color-interpolation-filters" => {
            d.cif_linear = s.cif_linear.clone();
        }
        "color-interpolation" => {
            d.ci_linear = s.ci_linear.clone();
        }
        "display" => {
            d.display = s.display.clone();
        }
        "position" => {
            d.pos = s.pos.clone();
        }
        "float" => {
            d.float = s.float.clone();
        }
        "clear" => {
            d.clear = s.clear.clone();
        }
        "overflow-x" => {
            d.ovx = s.ovx.clone();
        }
        "overflow-y" => {
            d.ovy = s.ovy.clone();
        }
        "overflow-clip-margin" => {
            d.ov_clip_margin = s.ov_clip_margin.clone();
        }
        "width" => {
            d.width = s.width.clone();
        }
        "height" => {
            d.height = s.height.clone();
        }
        "min-width" => {
            d.min_w = s.min_w.clone();
        }
        "min-height" => {
            d.min_h = s.min_h.clone();
        }
        "max-width" => {
            d.max_w = s.max_w.clone();
        }
        "max-height" => {
            d.max_h = s.max_h.clone();
        }
        "box-sizing" => {
            d.border_box = s.border_box.clone();
        }
        "aspect-ratio" => {
            d.aspect = s.aspect.clone();
        }
        "flex-direction" => {
            d.fdir = s.fdir.clone();
        }
        "flex-line-count" => {
            d.flines = s.flines;
        }
        "flex-wrap" => {
            d.fwrap = s.fwrap.clone();
        }
        "flex-grow" => {
            d.grow = s.grow.clone();
        }
        "flex-shrink" => {
            d.shrink = s.shrink.clone();
        }
        "flex-basis" => {
            d.basis = s.basis.clone();
        }
        "order" => {
            d.order = s.order.clone();
        }
        "justify-content" => {
            d.jc = s.jc.clone();
        }
        "align-content" => {
            d.ac = s.ac.clone();
        }
        "justify-items" => {
            d.ji = s.ji.clone();
        }
        "align-items" => {
            d.ai = s.ai.clone();
        }
        "justify-self" => {
            d.js = s.js.clone();
        }
        "align-self" => {
            d.as_ = s.as_.clone();
        }
        "row-gap" => {
            d.gap.0 = s.gap.0.clone();
        }
        "column-gap" => {
            d.gap.1 = s.gap.1.clone();
        }
        "grid-template-columns" => {
            d.tcols = s.tcols.clone();
        }
        "grid-template-rows" => {
            d.trows = s.trows.clone();
        }
        "grid-template-areas" => {
            d.areas = s.areas.clone();
        }
        "grid-auto-columns" => {
            d.acols = s.acols.clone();
        }
        "grid-auto-rows" => {
            d.arows = s.arows.clone();
        }
        "grid-auto-flow" => {
            d.gflow_col = s.gflow_col.clone();
            d.gdense = s.gdense.clone();
        }
        "grid-row-start" => {
            d.gline[0] = s.gline[0].clone();
        }
        "grid-column-start" => {
            d.gline[1] = s.gline[1].clone();
        }
        "grid-row-end" => {
            d.gline[2] = s.gline[2].clone();
        }
        "grid-column-end" => {
            d.gline[3] = s.gline[3].clone();
        }
        "z-index" => {
            d.z = s.z.clone();
        }
        "opacity" => {
            d.opacity = s.opacity.clone();
        }
        "transform" => {
            d.transform = s.transform.clone();
        }
        "translate" => {
            d.translate = s.translate.clone();
        }
        "rotate" => {
            d.rotate = s.rotate.clone();
        }
        "scale" => {
            d.scale = s.scale.clone();
        }
        "transform-origin" => {
            d.torigin = s.torigin.clone();
        }
        "transform-box" => {
            d.tbox = s.tbox.clone();
        }
        "perspective" => {
            d.perspective = s.perspective.clone();
        }
        "perspective-origin" => {
            d.porigin = s.porigin.clone();
        }
        "transform-style" => {
            d.preserve3d = s.preserve3d.clone();
        }
        "backface-visibility" => {
            d.backface_hidden = s.backface_hidden.clone();
        }
        "filter" => {
            d.filter = s.filter.clone();
        }
        "backdrop-filter" => {
            d.backdrop = s.backdrop.clone();
        }
        "mix-blend-mode" => {
            d.blend = s.blend.clone();
        }
        "-kalka-mask" => {
            d.kmask = s.kmask;
        }
        "-kalka-hole" => {
            d.khole = s.khole;
        }
        "isolation" => {
            d.isolate = s.isolate.clone();
        }
        "background-color" => {
            d.bgc = s.bgc.clone();
        }
        "clip-path" => {
            d.clip_path = s.clip_path.clone();
        }
        "clip" => {
            d.clip = s.clip.clone();
        }
        "box-shadow" => {
            d.bshadow = s.bshadow.clone();
        }
        "outline-width" => {
            d.outline.w = s.outline.w.clone();
        }
        "outline-style" => {
            d.outline.s = s.outline.s.clone();
            d.outline_auto = s.outline_auto.clone();
        }
        "outline-color" => {
            d.outline.c = s.outline.c.clone();
        }
        "outline-offset" => {
            d.outline_off = s.outline_off.clone();
        }
        "text-decoration-line" => {
            d.deco.under = s.deco.under.clone();
            d.deco.over = s.deco.over.clone();
            d.deco.through = s.deco.through.clone();
        }
        "text-decoration-inset" => {
            d.deco.inset = s.deco.inset.clone()
        }
        "text-decoration-style" => {
            d.deco.style = s.deco.style.clone();
        }
        "text-decoration-color" => {
            d.deco.color = s.deco.color.clone();
        }
        "text-decoration-thickness" => {
            d.deco.thick = s.deco.thick.clone();
        }
        "vertical-align" => {
            d.valign = s.valign.clone();
        }
        "content" => {
            d.content = s.content.clone();
        }
        "counter-reset" => {
            d.c_reset = s.c_reset.clone();
        }
        "counter-increment" => {
            d.c_inc = s.c_inc.clone();
        }
        "counter-set" => {
            d.c_set = s.c_set.clone();
        }
        "table-layout" => {
            d.tfixed = s.tfixed.clone();
        }
        "column-count" => {
            d.col_count = s.col_count.clone();
        }
        "column-width" => {
            d.col_width = s.col_width.clone();
        }
        "column-rule-width" => {
            d.col_rule.w = s.col_rule.w.clone();
            std::rc::Rc::make_mut(&mut d.gaps).ax[0].w = s.gaps.ax[0].w.clone();
        }
        "column-rule-style" => {
            d.col_rule.s = s.col_rule.s.clone();
            std::rc::Rc::make_mut(&mut d.gaps).ax[0].s = s.gaps.ax[0].s.clone();
        }
        "column-rule-color" => {
            d.col_rule.c = s.col_rule.c.clone();
            std::rc::Rc::make_mut(&mut d.gaps).ax[0].c = s.gaps.ax[0].c.clone();
        }
        "row-rule-width" => {
            d.row_rule.w = s.row_rule.w.clone();
            std::rc::Rc::make_mut(&mut d.gaps).ax[1].w = s.gaps.ax[1].w.clone();
        }
        "row-rule-style" => {
            d.row_rule.s = s.row_rule.s.clone();
            std::rc::Rc::make_mut(&mut d.gaps).ax[1].s = s.gaps.ax[1].s.clone();
        }
        "row-rule-color" => {
            d.row_rule.c = s.row_rule.c.clone();
            std::rc::Rc::make_mut(&mut d.gaps).ax[1].c = s.gaps.ax[1].c.clone();
        }
        "column-fill" => {
            d.col_fill_auto = s.col_fill_auto.clone();
        }
        "column-span" => {
            d.col_span = s.col_span.clone();
        }
        "break-before" => {
            d.br_before = s.br_before.clone();
        }
        "break-after" => {
            d.br_after = s.br_after.clone();
        }
        "break-inside" => {
            d.br_inside = s.br_inside.clone();
        }
        "object-fit" => {
            d.fit = s.fit.clone();
        }
        "object-view-box" => {
            d.oview = s.oview.clone();
        }
        "object-position" => {
            d.opos = s.opos.clone();
        }
        "contain" => {
            d.contain = s.contain.clone();
        }
        "container-type" => {
            d.ctype = s.ctype.clone();
        }
        "container-name" => {
            d.cname = s.cname.clone();
        }
        "contain-intrinsic-width" => {
            d.ci_size.0 = s.ci_size.0.clone();
        }
        "contain-intrinsic-height" => {
            d.ci_size.1 = s.ci_size.1.clone();
        }
        "content-visibility" => {
            d.content_vis = s.content_vis.clone();
        }
        "unicode-bidi" => {
            d.ubidi = s.ubidi.clone();
        }
        "animation" => {
            d.anims = s.anims.clone();
        }
        "shape-outside" => {
            d.shape = s.shape.clone();
        }
        "shape-margin" => {
            d.shape_margin = s.shape_margin.clone();
        }
        "shape-image-threshold" => {
            d.shape_thresh = s.shape_thresh.clone();
        }
        "will-change" => {
            d.will_sc = s.will_sc.clone();
            d.will_cb = s.will_cb;
        }
        "-webkit-line-clamp" => {
            d.line_clamp = s.line_clamp.clone();
        }
        "text-overflow" => {
            d.text_overflow = s.text_overflow.clone();
        }
        "scroll-snap-type" => {
            d.snap.kind = s.snap.kind
        }
        "scroll-snap-align" => {
            d.snap.align = s.snap.align
        }
        "scroll-margin-top" => {
            d.snap.margin[0] = s.snap.margin[0].clone()
        }
        "scroll-margin-right" => {
            d.snap.margin[1] = s.snap.margin[1].clone()
        }
        "scroll-margin-bottom" => {
            d.snap.margin[2] = s.snap.margin[2].clone()
        }
        "scroll-margin-left" => {
            d.snap.margin[3] = s.snap.margin[3].clone()
        }
        "scroll-padding-top" => {
            d.snap.pad[0] = s.snap.pad[0].clone()
        }
        "scroll-padding-right" => {
            d.snap.pad[1] = s.snap.pad[1].clone()
        }
        "scroll-padding-bottom" => {
            d.snap.pad[2] = s.snap.pad[2].clone()
        }
        "scroll-padding-left" => {
            d.snap.pad[3] = s.snap.pad[3].clone()
        }
        "margin-trim" => {
            d.mtrim = s.mtrim
        }
        "text-box-trim" => {
            d.box_trim = s.box_trim.clone();
        }
        "resize" => {
            d.resize = s.resize.clone();
        }
        "scroll-marker-group" => {
            d.marks = s.marks
        }
        "border-shape" => {
            d.border_shape = s.border_shape.clone();
        }
        "scroll-target-group" => {
            d.targets = s.targets
        }
        "scrollbar-gutter" => {
            d.gutter = s.gutter.clone();
        }
        "scrollbar-width" => {
            d.sb_width = s.sb_width.clone();
        }
        "appearance" => {
            d.appearance = s.appearance.clone();
            d.bare_sel = s.bare_sel;
        }
        "-webkit-text-security" => {
            d.veil = s.veil;
        }
        "baseline-source" => {
            d.base_src = s.base_src;
        }
        "field-sizing" => {
            d.field_content = s.field_content.clone();
        }
        "initial-letter" => {
            d.initial_letter = s.initial_letter.clone();
        }
        "anchor-name" => {
            d.anchor_name = s.anchor_name.clone();
        }
        "position-anchor" => {
            d.pos_anchor = s.pos_anchor.clone();
        }
        "position-area" => {
            d.pos_area = s.pos_area.clone();
        }
        "-webkit-box-orient" => {
            d.box_orient_v = s.box_orient_v.clone();
        }
        "-webkit-box-flex" => {
            d.box_flex = s.box_flex.clone();
        }
        "-webkit-box-pack" => {
            d.box_pack = s.box_pack.clone();
        }
        "-webkit-box-align" => {
            d.box_align = s.box_align.clone();
        }
        "-webkit-box-direction" => {
            d.box_reverse = s.box_reverse.clone();
        }
        "box-decoration-break" => {
            d.box_deco_clone = s.box_deco_clone.clone();
        }
        "stop-color" => {
            d.stop_color = s.stop_color.clone();
        }
        "stop-opacity" => {
            d.stop_op = s.stop_op.clone();
        }
        "flood-color" => {
            d.flood = s.flood.clone();
        }
        "flood-opacity" => {
            d.flood_op = s.flood_op.clone();
            d.taint = s.taint;
        }
        "lighting-color" => {
            d.lighting = s.lighting.clone();
        }
        "x" => {
            d.x = s.x.clone();
        }
        "y" => {
            d.y = s.y.clone();
        }
        "cx" => {
            d.cx = s.cx.clone();
        }
        "cy" => {
            d.cy = s.cy.clone();
        }
        "r" => {
            d.r = s.r.clone();
        }
        "rx" => {
            d.rx = s.rx.clone();
        }
        "ry" => {
            d.ry = s.ry.clone();
        }
        "d" => {
            d.d = s.d.clone();
        }
        "mask-type" => {
            d.mask_lum = s.mask_lum.clone();
        }
        "vector-effect" => {
            d.vec_effect = s.vec_effect.clone();
        }
        "alignment-baseline" => {
            d.alt_base = s.alt_base.clone();
        }
        "offset-path" => {
            d.offset_path = s.offset_path.clone();
        }
        "offset-position" => {
            d.offset_pos = s.offset_pos.clone();
        }
        "offset-distance" => {
            d.offset_dist = s.offset_dist.clone();
        }
        "offset-rotate" => {
            d.offset_rot = s.offset_rot.clone();
        }
        "offset-anchor" => {
            d.offset_anchor = s.offset_anchor.clone();
        }
        "column-height" => {
            d.col_height = s.col_height;
        }
        "column-wrap" => {
            d.col_wrap = s.col_wrap;
        }
        "anchor-scope" => {
            d.anchor_scope = s.anchor_scope.clone();
        }
        "position-try-fallbacks" => {
            d.pos_try.0 = s.pos_try.0.clone();
        }
        "position-try-order" => {
            d.pos_try.1 = s.pos_try.1;
        }
        "position-visibility" => {
            d.pos_vis = s.pos_vis;
        }
        "view-transition-name" => {
            d.will_cb = d.will_cb & !16 | s.will_cb & 16;
        }
        "animation-delay" => anims(d, s, |a, b| a.delay = b.delay.clone()),
        "animation-duration" => anims(d, s, |a, b| a.dur = b.dur.clone()),
        "animation-iteration-count" => anims(d, s, |a, b| a.iter = b.iter.clone()),
        "animation-direction" => anims(d, s, |a, b| a.dir = b.dir.clone()),
        "animation-fill-mode" => anims(d, s, |a, b| a.fill = b.fill.clone()),
        "animation-play-state" => anims(d, s, |a, b| a.paused = b.paused.clone()),
        "animation-timing-function" => anims(d, s, |a, b| a.timing = b.timing.clone()),
        "column-rule-break" => {
            d.gaps = s.gaps.clone();
        }
        "zoom" => {
            d.zoom = s.zoom.clone();
        }
        "border-image-source" => {
            d.bimage = s.bimage.clone();
        }
        "mask-border-source" => {
            d.mask_border = s.mask_border.clone();
        }
        "top" => {
            d.inset[0] = s.inset[0].clone();
        }
        "margin-top" => {
            d.margin[0] = s.margin[0].clone();
        }
        "padding-top" => {
            d.padding[0] = s.padding[0].clone();
        }
        "border-top-width" => {
            d.border[0].w = s.border[0].w.clone();
        }
        "border-top-style" => {
            d.border[0].s = s.border[0].s.clone();
        }
        "border-top-color" => {
            d.border[0].c = s.border[0].c.clone();
        }
        "right" => {
            d.inset[1] = s.inset[1].clone();
        }
        "margin-right" => {
            d.margin[1] = s.margin[1].clone();
        }
        "padding-right" => {
            d.padding[1] = s.padding[1].clone();
        }
        "border-right-width" => {
            d.border[1].w = s.border[1].w.clone();
        }
        "border-right-style" => {
            d.border[1].s = s.border[1].s.clone();
        }
        "border-right-color" => {
            d.border[1].c = s.border[1].c.clone();
        }
        "bottom" => {
            d.inset[2] = s.inset[2].clone();
        }
        "margin-bottom" => {
            d.margin[2] = s.margin[2].clone();
        }
        "padding-bottom" => {
            d.padding[2] = s.padding[2].clone();
        }
        "border-bottom-width" => {
            d.border[2].w = s.border[2].w.clone();
        }
        "border-bottom-style" => {
            d.border[2].s = s.border[2].s.clone();
        }
        "border-bottom-color" => {
            d.border[2].c = s.border[2].c.clone();
        }
        "left" => {
            d.inset[3] = s.inset[3].clone();
        }
        "margin-left" => {
            d.margin[3] = s.margin[3].clone();
        }
        "padding-left" => {
            d.padding[3] = s.padding[3].clone();
        }
        "border-left-width" => {
            d.border[3].w = s.border[3].w.clone();
        }
        "border-left-style" => {
            d.border[3].s = s.border[3].s.clone();
        }
        "border-left-color" => {
            d.border[3].c = s.border[3].c.clone();
        }
        "border-top-left-radius" => {
            d.radius[0] = s.radius[0].clone();
        }
        "corner-top-left-shape" => {
            d.corner[0] = s.corner[0].clone();
        }
        "border-top-right-radius" => {
            d.radius[1] = s.radius[1].clone();
        }
        "corner-top-right-shape" => {
            d.corner[1] = s.corner[1].clone();
        }
        "border-bottom-right-radius" => {
            d.radius[2] = s.radius[2].clone();
        }
        "corner-bottom-right-shape" => {
            d.corner[2] = s.corner[2].clone();
        }
        "border-bottom-left-radius" => {
            d.radius[3] = s.radius[3].clone();
        }
        "corner-bottom-left-shape" => {
            d.corner[3] = s.corner[3].clone();
        }
        "background" => {
            d.bg = s.bg.clone();
            d.bgc = s.bgc;
        }
        "background-image" => layers(&mut d.bg, &s.bg, |a, b| a.image = b.image.clone()),
        "background-size" => layers(&mut d.bg, &s.bg, |a, b| a.size = b.size.clone()),
        "background-repeat" => layers(&mut d.bg, &s.bg, |a, b| a.repeat = b.repeat.clone()),
        "background-attachment" => layers(&mut d.bg, &s.bg, |a, b| (a.fixed, a.local) = (b.fixed, b.local)),
        "background-origin" => layers(&mut d.bg, &s.bg, |a, b| a.origin = b.origin.clone()),
        "background-clip" => layers(&mut d.bg, &s.bg, |a, b| a.clip = b.clip.clone()),
        "background-position-x" => layers(&mut d.bg, &s.bg, |a, b| a.pos.0 = b.pos.0.clone()),
        "background-position-y" => layers(&mut d.bg, &s.bg, |a, b| a.pos.1 = b.pos.1.clone()),
        "background-blend-mode" => layers(&mut d.bg, &s.bg, |a, b| a.blend = b.blend.clone()),
        "background-position" => layers(&mut d.bg, &s.bg, |a, b| a.pos = b.pos.clone()),
        "mask" => {
            d.mask = s.mask.clone();
            d.mask_border = s.mask_border.clone();
        }
        "mask-image" => layers(&mut d.mask, &s.mask, |a, b| a.image = b.image.clone()),
        "mask-size" => layers(&mut d.mask, &s.mask, |a, b| a.size = b.size.clone()),
        "mask-repeat" => layers(&mut d.mask, &s.mask, |a, b| a.repeat = b.repeat.clone()),
        "mask-attachment" => layers(&mut d.mask, &s.mask, |a, b| a.fixed = b.fixed.clone()),
        "mask-origin" => layers(&mut d.mask, &s.mask, |a, b| a.origin = b.origin.clone()),
        "mask-clip" => layers(&mut d.mask, &s.mask, |a, b| a.clip = b.clip.clone()),
        "mask-position-x" => layers(&mut d.mask, &s.mask, |a, b| a.pos.0 = b.pos.0.clone()),
        "mask-position-y" => layers(&mut d.mask, &s.mask, |a, b| a.pos.1 = b.pos.1.clone()),
        "mask-blend-mode" => layers(&mut d.mask, &s.mask, |a, b| a.blend = b.blend.clone()),
        "mask-position" => layers(&mut d.mask, &s.mask, |a, b| a.pos = b.pos.clone()),
        "border-image" => d.bimage = s.bimage.clone(),
        "mask-border" => d.mask_border = s.mask_border.clone(),
        "mask-composite" => layers(&mut d.mask, &s.mask, |a, b| a.comp = b.comp),
        "mask-mode" => layers(&mut d.mask, &s.mask, |a, b| a.lum = b.lum),
        "border-image-slice" => Rc::make_mut(&mut d.bimage).slice = s.bimage.slice.clone(),
        "border-image-width" => Rc::make_mut(&mut d.bimage).width = s.bimage.width.clone(),
        "border-image-outset" => Rc::make_mut(&mut d.bimage).outset = s.bimage.outset.clone(),
        "border-image-repeat" => Rc::make_mut(&mut d.bimage).repeat = s.bimage.repeat.clone(),
        _ => match shorthand(n) {
            Some(l) => {
                for x in l {
                    copy(d, s, x);
                }
            }
            None => return false,
        },
    }
    true
}
fn layers(d: &mut Rc<Vec<BgLayer>>, s: &[BgLayer], f: impl Fn(&mut BgLayer, &BgLayer)) {
    for (i, l) in Rc::make_mut(d).iter_mut().enumerate() {
        f(l, &s[i % s.len()])
    }
}
/// A single animation property, repeated in a loop when the lists do not have the same length.
fn anims(d: &mut Style, s: &Style, f: impl Fn(&mut Anim, &Anim)) {
    let none = [Anim { name: "".into(), dur: 0.0, delay: 0.0, iter: 1.0, dir: 0, fill: 0, paused: false, timing: Timing::Bezier(0.25, 0.1, 0.25, 1.0) }];
    let from: &[Anim] = if s.anims.is_empty() { &none } else { &s.anims };
    let mut l = if d.anims.is_empty() { none.to_vec() } else { (*d.anims).clone() };
    if l.len() < from.len() && l.iter().all(|a| a.name.is_empty()) {
        l.resize(from.len(), l[0].clone())
    }
    for (i, a) in l.iter_mut().enumerate() {
        f(a, &from[i % from.len()])
    }
    d.anims = Rc::new(l)
}
/// Former name of a property to its current name.
pub fn modern(n: &str) -> &str {
    let known = |n: &&str| n.starts_with("animation-") || shorthand(n).is_some() || INHERITED.contains(n) || OWN.contains(n);
    match n {
        "word-wrap" => "overflow-wrap",
        "grid-gap" => "gap",
        "grid-row-gap" => "row-gap",
        "grid-column-gap" => "column-gap",
        "page-break-before" | "-webkit-column-break-before" => "break-before",
        "page-break-after" | "-webkit-column-break-after" => "break-after",
        "page-break-inside" | "-webkit-column-break-inside" => "break-inside",
        "-webkit-box-ordinal-group" => "order",
        "-webkit-text-combine" => "text-combine-upright",
        "baseline-shift" => "vertical-align",
        "-moz-tab-size" => "tab-size",
        _ if n.starts_with("-webkit-") && !known(&n) => n.strip_prefix("-webkit-").filter(known).unwrap_or(n),
        _ => n,
    }
}
pub fn shorthand(n: &str) -> Option<&'static [&'static str]> {
    Some(match n {
        "margin" => &["margin-top", "margin-right", "margin-bottom", "margin-left"],
        "padding" => &["padding-top", "padding-right", "padding-bottom", "padding-left"],
        "scroll-margin" => &["scroll-margin-top", "scroll-margin-right", "scroll-margin-bottom", "scroll-margin-left"],
        "scroll-padding" => &["scroll-padding-top", "scroll-padding-right", "scroll-padding-bottom", "scroll-padding-left"],
        "inset" => &["top", "right", "bottom", "left"],
        "border-width" => &["border-top-width", "border-right-width", "border-bottom-width", "border-left-width"],
        "border-style" => &["border-top-style", "border-right-style", "border-bottom-style", "border-left-style"],
        "border-color" => &["border-top-color", "border-right-color", "border-bottom-color", "border-left-color"],
        "border" => &["border-top-width", "border-top-style", "border-top-color", "border-right-width", "border-right-style", "border-right-color", "border-bottom-width", "border-bottom-style", "border-bottom-color", "border-left-width", "border-left-style", "border-left-color", "border-image"],
        "border-radius" => &["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"],
        "corner-shape" => &["corner-top-left-shape", "corner-top-right-shape", "corner-bottom-right-shape", "corner-bottom-left-shape"],
        "overflow" => &["overflow-x", "overflow-y"],
        "flex" => &["flex-grow", "flex-shrink", "flex-basis"],
        "flex-flow" => &["flex-direction", "flex-wrap"],
        "position-try" => &["position-try-order", "position-try-fallbacks"],
        "gap" => &["row-gap", "column-gap"],
        "offset" => &["offset-position", "offset-path", "offset-distance", "offset-rotate", "offset-anchor"],
        "place-content" => &["align-content", "justify-content"],
        "place-items" => &["align-items", "justify-items"],
        "place-self" => &["align-self", "justify-self"],
        "grid-row" => &["grid-row-start", "grid-row-end"],
        "grid-column" => &["grid-column-start", "grid-column-end"],
        "grid-area" => &["grid-row-start", "grid-row-end", "grid-column-start", "grid-column-end"],
        "grid-template" => &["grid-template-columns", "grid-template-rows", "grid-template-areas"],
        "grid" => &["grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-columns", "grid-auto-rows", "grid-auto-flow"],
        "outline" => &["outline-width", "outline-style", "outline-color"],
        "text-decoration" => &["text-decoration-line", "text-decoration-style", "text-decoration-color", "text-decoration-thickness", "text-decoration-inset"],
        "list-style" => &["list-style-type", "list-style-position", "list-style-image"],
        "columns" => &["column-count", "column-width"],
        "column-rule" => &["column-rule-width", "column-rule-style", "column-rule-color"],
        "rule" => &["column-rule-width", "column-rule-style", "column-rule-color", "row-rule-width", "row-rule-style", "row-rule-color"],
        "row-rule" => &["row-rule-width", "row-rule-style", "row-rule-color"],
        "font-variant" => &["font-variant-caps", "font-variant-position", "font-variant-ligatures", "font-variant-numeric", "font-variant-east-asian", "font-variant-alternates", "font-variant-emoji"],
        "font" => &["font-family", "font-size", "font-weight", "font-style", "font-stretch", "line-height", "font-variant", "font-size-adjust", "font-kerning", "font-feature-settings", "font-variation-settings", "font-optical-sizing"],
        "white-space" => &["white-space-collapse", "text-wrap-mode"],
        "text-wrap" => &["text-wrap-mode", "text-wrap-style"],
        "marker" => &["marker-start", "marker-mid", "marker-end"],
        "text-emphasis" => &["text-emphasis-style"],
        "-webkit-text-stroke" => &["-webkit-text-stroke-width", "-webkit-text-stroke-color"],
        "container" => &["container-type", "container-name"],
        "contain-intrinsic-size" => &["contain-intrinsic-width", "contain-intrinsic-height"],
        "font-synthesis" => &["font-synthesis-weight", "font-synthesis-style", "font-synthesis-small-caps"],
        "text-box" => &["text-box-trim", "text-box-edge"],
        "border-top" => &["border-top-width", "border-top-style", "border-top-color"],
        "border-right" => &["border-right-width", "border-right-style", "border-right-color"],
        "border-bottom" => &["border-bottom-width", "border-bottom-style", "border-bottom-color"],
        "border-left" => &["border-left-width", "border-left-style", "border-left-color"],
        _ => return None,
    })
}
pub const INHERITED: &[&str] = &["-webkit-text-security", "color", "text-rendering", "font-family", "font-size", "font-weight", "font-style", "font-stretch", "font-feature-settings", "font-variation-settings", "font-variant-caps", "font-variant-position", "font-variant-ligatures", "font-variant-numeric", "font-variant-east-asian", "font-variant-alternates", "font-variant-emoji", "font-language-override", "font-kerning", "font-optical-sizing", "font-synthesis-weight", "font-synthesis-style", "font-synthesis-small-caps", "font-size-adjust", "font-palette", "line-height", "letter-spacing", "word-spacing", "white-space-collapse", "text-wrap-mode", "text-wrap-style", "word-break", "overflow-wrap", "line-break", "hyphens", "hyphenate-character", "hyphenate-limit-chars", "tab-size", "text-align", "text-align-last", "text-justify", "text-indent", "text-transform", "direction", "writing-mode", "text-orientation", "text-combine-upright", "visibility", "list-style-type", "list-style-position", "list-style-image", "quotes", "border-collapse", "border-spacing", "caption-side", "empty-cells", "text-shadow", "-webkit-text-fill-color", "-webkit-text-stroke-width", "-webkit-text-stroke-color", "text-emphasis-style", "text-emphasis-color", "text-emphasis-position", "text-underline-position", "text-underline-offset", "text-decoration-skip-ink", "image-rendering", "color-scheme", "accent-color", "orphans", "widows", "hanging-punctuation", "ruby-position", "ruby-align", "ruby-overhang", "text-box-edge", "text-fit", "math-depth", "math-style", "math-shift", "text-autospace", "text-spacing-trim", "pointer-events", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "clip-rule", "marker-start", "marker-mid", "marker-end", "paint-order", "text-anchor", "dominant-baseline", "color-interpolation-filters", "color-interpolation"];
pub const OWN: &[&str] = &["scroll-snap-type", "scroll-snap-align", "scroll-margin-top", "scroll-margin-right", "scroll-margin-bottom", "scroll-margin-left", "scroll-padding-top", "scroll-padding-right", "scroll-padding-bottom", "scroll-padding-left", "display", "position", "float", "clear", "overflow-x", "overflow-y", "overflow-clip-margin", "width", "height", "min-width", "min-height", "max-width", "max-height", "box-sizing", "aspect-ratio", "flex-direction", "flex-wrap", "flex-line-count", "flex-grow", "flex-shrink", "flex-basis", "order", "justify-content", "align-content", "justify-items", "align-items", "justify-self", "align-self", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-columns", "grid-auto-rows", "grid-auto-flow", "grid-row-start", "grid-column-start", "grid-row-end", "grid-column-end", "z-index", "opacity", "transform", "translate", "rotate", "scale", "transform-origin", "transform-box", "perspective", "perspective-origin", "transform-style", "backface-visibility", "filter", "backdrop-filter", "mix-blend-mode", "isolation", "-kalka-mask", "-kalka-hole", "background-color", "clip-path", "clip", "box-shadow", "outline-width", "outline-style", "outline-color", "outline-offset", "text-decoration-line", "text-decoration-style", "text-decoration-color", "text-decoration-thickness", "text-decoration-inset", "vertical-align", "content", "counter-reset", "counter-increment", "counter-set", "table-layout", "column-count", "column-width", "column-height", "column-wrap", "anchor-scope", "position-try-fallbacks", "position-try-order", "position-visibility", "view-transition-name", "column-rule-width", "column-rule-style", "column-rule-color", "row-rule-width", "row-rule-style", "row-rule-color", "column-fill", "column-span", "break-before", "break-after", "break-inside", "object-fit", "object-position", "object-view-box", "contain", "container-type", "container-name", "contain-intrinsic-width", "contain-intrinsic-height", "content-visibility", "unicode-bidi", "animation", "shape-outside", "shape-margin", "shape-image-threshold", "will-change", "-webkit-line-clamp", "text-overflow", "text-box-trim", "margin-trim", "resize", "scroll-marker-group", "border-shape", "scroll-target-group", "scrollbar-gutter", "scrollbar-width", "appearance", "field-sizing", "baseline-source", "initial-letter", "anchor-name", "position-anchor", "position-area", "-webkit-box-orient", "-webkit-box-flex", "-webkit-box-pack", "-webkit-box-align", "-webkit-box-direction", "box-decoration-break", "stop-color", "stop-opacity", "flood-color", "flood-opacity", "lighting-color", "x", "y", "cx", "cy", "r", "rx", "ry", "d", "mask-type", "vector-effect", "alignment-baseline", "offset-path", "offset-distance", "offset-rotate", "offset-anchor", "column-rule-break", "border-image-source", "mask-border-source", "top", "margin-top", "padding-top", "border-top-width", "border-top-style", "border-top-color", "right", "margin-right", "padding-right", "border-right-width", "border-right-style", "border-right-color", "bottom", "margin-bottom", "padding-bottom", "border-bottom-width", "border-bottom-style", "border-bottom-color", "left", "margin-left", "padding-left", "border-left-width", "border-left-style", "border-left-color", "border-top-left-radius", "corner-top-left-shape", "border-top-right-radius", "corner-top-right-shape", "border-bottom-right-radius", "corner-bottom-right-shape", "border-bottom-left-radius", "corner-bottom-left-shape", "background", "mask", "border-image"];
