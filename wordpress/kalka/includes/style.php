<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * How things look: one block here, or all of a kind everywhere.
 *
 * For one block, a property is written where WordPress has a setting for it, markup included, so that its own editor
 * shows it and finds the block as it expects. What has no setting there (a size of screen, the mouse over it, a property
 * WordPress does not offer) is kept in the block too, under `metadata`, and printed as a rule for that block alone.
 *
 * Everywhere, it goes in the styles of the site: those of the site editor, or the additional CSS of older themes.
 */

namespace Kalka\Style;

use Kalka\Content;

defined( 'ABSPATH' ) || exit;

/** Where WordPress keeps a property: the support a block must have, and the path in its `style`. */
const SETTINGS = array(
	'color'            => array( 'color.text', 'color.text' ),
	'background-color' => array( 'color.background', 'color.background' ),
	'font-size'        => array( 'typography.fontSize', 'typography.fontSize' ),
	'line-height'      => array( 'typography.lineHeight', 'typography.lineHeight' ),
	'font-weight'      => array( 'typography.__experimentalFontWeight', 'typography.fontWeight' ),
	'font-style'       => array( 'typography.__experimentalFontStyle', 'typography.fontStyle' ),
	'letter-spacing'   => array( 'typography.__experimentalLetterSpacing', 'typography.letterSpacing' ),
	'text-transform'   => array( 'typography.__experimentalTextTransform', 'typography.textTransform' ),
	'text-decoration'  => array( 'typography.__experimentalTextDecoration', 'typography.textDecoration' ),
	'padding-top'      => array( 'spacing.padding', 'spacing.padding.top' ),
	'padding-right'    => array( 'spacing.padding', 'spacing.padding.right' ),
	'padding-bottom'   => array( 'spacing.padding', 'spacing.padding.bottom' ),
	'padding-left'     => array( 'spacing.padding', 'spacing.padding.left' ),
	'margin-top'       => array( 'spacing.margin', 'spacing.margin.top' ),
	'margin-right'     => array( 'spacing.margin', 'spacing.margin.right' ),
	'margin-bottom'    => array( 'spacing.margin', 'spacing.margin.bottom' ),
	'margin-left'      => array( 'spacing.margin', 'spacing.margin.left' ),
	'border-radius'    => array( '__experimentalBorder.radius', 'border.radius' ),
	'border-width'     => array( '__experimentalBorder.width', 'border.width' ),
	'border-style'     => array( '__experimentalBorder.style', 'border.style' ),
	'border-color'     => array( '__experimentalBorder.color', 'border.color' ),
	'min-height'       => array( 'dimensions.minHeight', 'dimensions.minHeight' ),
	'box-shadow'       => array( 'shadow', 'shadow' ),
);
/** Those a site names once: the attribute that holds the name, the class it gives, and the one said of any value. */
const NAMED = array(
	'color'            => array( 'textColor', 'color', 'has-%s-color', 'has-text-color' ),
	'background-color' => array( 'backgroundColor', 'color', 'has-%s-background-color', 'has-background' ),
	'border-color'     => array( 'borderColor', 'color', 'has-%s-border-color', 'has-border-color' ),
	'font-size'        => array( 'fontSize', 'font-size', 'has-%s-font-size', '' ),
);
/** The other properties a rule may hold. */
const RULES = array(
	'align-items', 'align-self', 'aspect-ratio', 'backdrop-filter', 'background', 'background-image', 'background-position', 'background-repeat', 'background-size',
	'border', 'border-bottom', 'border-bottom-color', 'border-bottom-left-radius', 'border-bottom-right-radius', 'border-bottom-style', 'border-bottom-width',
	'border-left', 'border-left-color', 'border-left-style', 'border-left-width', 'border-right', 'border-right-color', 'border-right-style', 'border-right-width',
	'border-top', 'border-top-color', 'border-top-left-radius', 'border-top-right-radius', 'border-top-style', 'border-top-width', 'column-gap', 'display', 'filter',
	'flex-basis', 'flex-direction', 'flex-grow', 'flex-shrink', 'flex-wrap', 'font-family', 'gap', 'grid-template-columns', 'height', 'justify-content', 'justify-items',
	'max-height', 'max-width', 'min-width', 'mix-blend-mode', 'object-fit', 'object-position', 'opacity', 'order', 'overflow', 'row-gap', 'text-align', 'text-shadow',
	'text-wrap', 'transform', 'transition', 'white-space', 'width',
	'align-content', 'background-attachment', 'background-blend-mode', 'background-clip', 'background-origin', 'bottom', 'clip-path', 'flex', 'flex-flow',
	'font-feature-settings', 'font-variation-settings', 'font-variant-numeric', 'grid-area', 'grid-auto-columns', 'grid-auto-flow', 'grid-auto-rows', 'grid-column',
	'grid-column-end', 'grid-column-start', 'grid-row', 'grid-row-end', 'grid-row-start', 'grid-template-areas', 'grid-template-rows', 'inset', 'isolation',
	'justify-self', 'left', 'mask-image', 'outline', 'outline-color', 'outline-offset', 'outline-style', 'outline-width', 'overflow-wrap', 'overflow-x', 'overflow-y',
	'place-content', 'place-items', 'place-self', 'position', 'right', 'rotate', 'scale', 'text-decoration-color', 'text-decoration-line', 'text-decoration-style',
	'text-decoration-thickness', 'text-overflow', 'text-underline-offset', 'top', 'transform-origin', 'translate', 'vertical-align', 'word-break', 'writing-mode', 'z-index',
	'-webkit-background-clip', '-webkit-box-orient', '-webkit-line-clamp', '-webkit-text-fill-color', '-webkit-text-stroke',
);
/** Those that say where a block is, and not how it looks: they are for its outer element. */
const PLACES = array(
	'width', 'min-width', 'max-width', 'display', 'order', 'align-self', 'justify-self', 'place-self', 'flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'position', 'inset', 'top', 'right', 'bottom',
	'left', 'z-index', 'grid-area', 'grid-column', 'grid-column-start', 'grid-column-end', 'grid-row', 'grid-row-start', 'grid-row-end',
);
/** The two smaller screens, as wide as WordPress says since 7.1. What is set for tablets does not reach phones. */
const SIZES  = array( 'tablet' => '(min-width: 480.02px) and (max-width: 782px)', 'mobile' => '(max-width: 480px)' );
const STATES = array( ':hover', ':focus', ':active' );
const BEGIN  = '/* Kalka: from here */';
const END    = '/* Kalka: to here */';

/** The properties given, each one apart, with only what is safe in a style sheet; or an error. */
function checked( $given ) {
	$out = array();
	foreach ( (array) $given as $name => $v ) {
		$v = null === $v || ! is_scalar( $v ) ? '' : trim( (string) $v );
		if ( strlen( $v ) > 500 || preg_match( '~[;{}<>\\\\@!]|/\*|url\s*\(|expression|javascript:~i', $v ) || substr_count( $v, '(' ) !== substr_count( $v, ')' ) || substr_count( $v, '"' ) % 2 || substr_count( $v, "'" ) % 2 ) {
			return Content\no( 'value', "This value does not fit in $name." );
		}
		if ( 'padding' === $name || 'margin' === $name ) {
			$parts = '' === $v ? array( '' ) : preg_split( '/\s+(?![^(]*\))/', $v );
			foreach ( array( 'top' => 0, 'right' => 1, 'bottom' => 2, 'left' => 3 ) as $side => $i ) {
				$out[ "$name-$side" ] = $parts[ $i ] ?? ( 3 === $i && isset( $parts[1] ) ? $parts[1] : $parts[0] );
			}
		} elseif ( isset( SETTINGS[ $name ] ) || in_array( $name, RULES, true ) ) {
			$out[ $name ] = $v;
		} else {
			return Content\no( 'value', "Kalka does not change the property $name here." );
		}
	}
	return $out;
}
/** The word for when a rule holds: a size of screen, then a state of the mouse. Nothing for always. */
function when( $c ) {
	$size  = $c['size'] ?? '';
	$state = $c['state'] ?? '';
	if ( '' !== $size && ! isset( SIZES[ $size ] ) || '' !== $state && ! in_array( $state, STATES, true ) ) {
		return null;
	}
	return $size . $state;
}

function at( $in, $path ) {
	return _wp_array_get( is_array( $in ) ? $in : array(), explode( '.', $path ), null );
}
function put( &$in, $path, $v ) {
	$keys = explode( '.', $path );
	// One value for the four sides becomes four, to change one of them.
	if ( 3 === count( $keys ) && is_string( at( $in, "$keys[0].$keys[1]" ) ) ) {
		$in[ $keys[0] ][ $keys[1] ] = array_fill_keys( array( 'top', 'right', 'bottom', 'left' ), $in[ $keys[0] ][ $keys[1] ] );
	}
	if ( '' !== $v ) {
		_wp_array_set( $in, $keys, $v );
		return;
	}
	$forget = static function ( &$in, $keys ) use ( &$forget ) {
		$k = array_shift( $keys );
		if ( ! is_array( $in ) || ! isset( $in[ $k ] ) ) {
			return;
		}
		if ( $keys ) {
			$forget( $in[ $k ], $keys );
		}
		if ( ! $keys || array() === $in[ $k ] ) {
			unset( $in[ $k ] );
		}
	};
	$forget( $in, $keys );
}
/** `var(--wp--preset--color--accent)`: its kind and its name. */
function named( $v ) {
	return preg_match( '/^var\(--wp--preset--([a-z-]+?)--([a-z0-9-]+)\)$/', $v, $m ) ? array( $m[1], $m[2] ) : null;
}
function own_way( $v ) {
	$n = named( $v );
	return $n ? "var:preset|$n[0]|$n[1]" : $v;
}

/** Where the settings of a block are written in its markup: `outer`, `inner` for a button, or nowhere. */
function place( $type, $prop ) {
	if ( ! $type || ! isset( SETTINGS[ $prop ] ) ) {
		return null;
	}
	list( $feature, $sub ) = array_pad( explode( '.', SETTINGS[ $prop ][0], 2 ), 2, null );
	$all = $type->supports ?? array();
	$has = $all[ $feature ] ?? null;
	if ( ! $has ) {
		return null;
	}
	if ( null !== $sub && is_array( $has ) ) {
		$one = $has[ $sub ] ?? ( 'color' === $feature );
		if ( is_array( $one ) ) {
			$side = substr( $prop, strrpos( $prop, '-' ) + 1 );
			$one  = isset( $one['sides'] ) ? $one['sides'] : $one;
			$one  = is_array( $one ) ? in_array( $side, $one, true ) || in_array( in_array( $side, array( 'left', 'right' ), true ) ? 'horizontal' : 'vertical', $one, true ) : (bool) $one;
		}
		if ( ! $one ) {
			return null;
		}
	}
	$skips = is_array( $has ) ? ( $has['__experimentalSkipSerialization'] ?? false ) : false;
	$short = substr( strrchr( '.' . $feature . '.' . str_replace( '__experimental', '', (string) $sub ), '.' ), 1 );
	if ( is_array( $skips ) ? in_array( lcfirst( $short ), $skips, true ) : $skips ) {
		return 'core/button' === $type->name && 'typography' !== $feature && 0 !== strpos( $prop, 'margin' ) ? 'inner' : null;
	}
	// Until WordPress 6.6 the letters of a button were set around it, where the theme's own win.
	return 'core/button' === $type->name && 'typography' === $feature ? null : 'outer';
}
function declared( $style ) {
	// Links and titles inside have a style of their own.
	return wp_style_engine_get_styles( array_intersect_key( (array) $style, array_flip( array( 'color', 'typography', 'spacing', 'border', 'shadow', 'dimensions' ) ) ) )['declarations'] ?? array();
}
/** The declarations of a `style` attribute. */
function parsed( $css ) {
	$out = array();
	foreach ( preg_split( '/;(?![^(]*\))/', (string) $css ) as $one ) {
		list( $k, $v ) = array_pad( explode( ':', $one, 2 ), 2, '' );
		if ( '' !== trim( $k ) && '' !== trim( $v ) ) {
			$out[ trim( $k ) ] = trim( $v );
		}
	}
	return $out;
}
function written( $all ) {
	$out = array();
	foreach ( $all as $k => $v ) {
		$out[] = "$k:$v";
	}
	return implode( ';', $out );
}
/** The element of a block that its settings are written on. */
function find( $html, $place ) {
	$p = new \WP_HTML_Tag_Processor( (string) $html );
	return $p->next_tag( 'inner' === $place ? array( 'class_name' => 'wp-block-button__link' ) : null ) ? $p : null;
}

/** Changes the look of one block. */
function put_style( &$b, $c ) {
	$when  = when( $c );
	$props = checked( $c['style'] );
	if ( is_wp_error( $props ) ) {
		return $props;
	}
	if ( null === $when || empty( $b['blockName'] ) ) {
		return Content\no( 'value', 'This look cannot be given here.' );
	}
	$type  = \WP_Block_Type_Registry::get_instance()->get_registered( $b['blockName'] );
	$key   = '' === $when ? 'all' : $when;
	$rules = isset( $b['attrs']['metadata']['kalka'] ) ? (array) $b['attrs']['metadata']['kalka'] : array();
	foreach ( $props as $name => $v ) {
		$place = '' === $when ? place( $type, $name ) : null;
		$html  = $b['innerContent'][0] ?? null;
		// A block that WordPress writes as it shows it has no markup here: its settings are enough.
		$tag = is_string( $html ) && '' !== trim( $html ) ? find( $html, $place ) : null;
		if ( $place && ( $tag || 'outer' === $place && '' === trim( $b['innerHTML'] ) ) ) {
			$own = drifts( $name, $v );
			put_setting( $b, $tag, $name, $own ? '' : $v );
			unset( $rules['all'][ $name ] );
			if ( ! $own ) {
				continue;
			}
		}
		if ( '' === $v ) {
			unset( $rules[ $key ][ $name ] );
			continue;
		}
		// What the block says on its element wins over a rule: only there, the rule insists.
		$said = false;
		if ( '' === $when && '' !== trim( $b['innerHTML'] ) ) {
			$p = new \WP_HTML_Tag_Processor( $b['innerHTML'] );
			while ( ! $said && $p->next_tag() ) {
				$said = isset( parsed( $p->get_attribute( 'style' ) )[ $name ] ) || isset( NAMED[ $name ] ) && preg_match( '/\b' . sprintf( NAMED[ $name ][2], '[a-z0-9-]+' ) . '\b/', (string) $p->get_attribute( 'class' ) );
			}
		}
		$rules[ $key ][ $name ] = $v . ( $said ? ' !important' : '' );
	}
	$rules = array_filter( $rules );
	ksort( $rules );
	if ( $rules ) {
		$b['attrs']['metadata']['kalka'] = $rules;
	} else {
		unset( $b['attrs']['metadata']['kalka'] );
		if ( array() === ( $b['attrs']['metadata'] ?? null ) ) {
			unset( $b['attrs']['metadata'] );
		}
	}
	return false;
}
/** Without the spaces that attributes leave behind them, in the first tags. */
function tidy( $html, $tags ) {
	return preg_replace_callback( '~<[a-z][a-z0-9]*(?:\s+[^\s=>"\']+(?:=(?:"[^"]*"|\'[^\']*\'))?|\s)*>~i', static function ( $m ) {
		return preg_replace( array( '~("[^"]*"|\'[^\']*\')(*SKIP)(*F)|\s+(?=>)~', '~("[^"]*"|\'[^\']*\')(*SKIP)(*F)|\s{2,}~' ), array( '', ' ' ), $m[0] );
	}, $html, $tags );
}
/** Whether WordPress makes a size of letters follow the width of the page: what one asked for is then not what one gets. */
function drifts( $name, $v ) {
	return 'font-size' === $name && '' !== $v && ! named( $v ) && wp_get_global_settings( array( 'typography', 'fluid' ) );
}
/** Writes a property in the settings of a block, and on its element as its own editor would. */
function put_setting( &$b, $tag, $name, $v ) {
	$path  = SETTINGS[ $name ][1];
	$style = isset( $b['attrs']['style'] ) ? (array) $b['attrs']['style'] : array();
	$was   = declared( $style );
	$add   = array();
	$drop  = array();
	$known = NAMED[ $name ] ?? null;
	$slug  = null;
	if ( $known ) {
		$old = $b['attrs'][ $known[0] ] ?? null;
		if ( is_string( $old ) ) {
			$drop[] = sprintf( $known[2], _wp_to_kebab_case( $old ) );
		}
		unset( $b['attrs'][ $known[0] ] );
		$n = named( $v );
		if ( $n && $n[0] === $known[1] ) {
			$slug                      = $n[1];
			$b['attrs'][ $known[0] ] = $slug;
			$add[]                   = sprintf( $known[2], $slug );
		}
		if ( '' !== $known[3] ) {
			if ( '' === $v ) {
				$drop[] = $known[3];
			} else {
				$add[] = $known[3];
			}
		}
	}
	put( $style, $path, null === $slug ? own_way( $v ) : '' );
	if ( $style ) {
		$b['attrs']['style'] = $style;
	} else {
		unset( $b['attrs']['style'] );
	}
	if ( ! $tag ) {
		return;
	}
	// `has-background` is also said of a gradient.
	if ( 'background-color' === $name && ( isset( $b['attrs']['gradient'] ) || at( $style, 'color.gradient' ) ) ) {
		$drop = array_diff( $drop, array( 'has-background' ) );
	}
	$now    = declared( $style );
	$inline = parsed( $tag->get_attribute( 'style' ) );
	foreach ( $was as $k => $x ) {
		if ( ( $now[ $k ] ?? null ) !== $x ) {
			unset( $inline[ $k ] );
		}
	}
	foreach ( $now as $k => $x ) {
		if ( ( $was[ $k ] ?? null ) !== $x ) {
			$inline[ $k ] = $x;
		}
	}
	if ( $inline ) {
		$tag->set_attribute( 'style', written( $inline ) );
	} else {
		$tag->remove_attribute( 'style' );
	}
	foreach ( $drop as $x ) {
		$tag->remove_class( $x );
	}
	foreach ( $add as $x ) {
		$tag->add_class( $x );
	}
	$b['innerContent'][0] = tidy( $tag->get_updated_html(), 'core/button' === $b['blockName'] ? 2 : 1 );
	$b['innerHTML']       = implode( '', array_filter( $b['innerContent'], 'is_string' ) );
}

// ---- the rules, as the page is shown

/** The selector for a property of a block, with the class of this one in place of that of its kind. */
function selector( $type, $prop, $own ) {
	if ( ! $type || 0 === strpos( $prop, 'margin' ) || in_array( $prop, PLACES, true ) ) {
		return $own;
	}
	// The box of a picture is as large as asked, and the picture fills it.
	if ( 'core/image' === $type->name && in_array( $prop, array( 'object-fit', 'object-position', 'aspect-ratio' ), true ) ) {
		return "$own img";
	}
	$path  = 0 === strpos( $prop, 'border' ) ? 'border' : ( SETTINGS[ $prop ][0] ?? 'root' );
	$is    = wp_get_block_css_selector( $type, explode( '.', $path )[0], true );
	$class = '.' . wp_get_block_default_classname( $type->name );
	$out   = array();
	foreach ( preg_split( '/,(?![^(]*\))/', (string) $is ) as $one ) {
		$one = trim( $one );
		if ( preg_match( '/^' . preg_quote( $class, '/' ) . '((?:\s+|\s*>\s*)[^:]+)$/', $one, $m ) && 'core/list-item' !== $type->name ) {
			$out[] = $own . $m[1];
		}
	}
	return $out ? implode( ',', $out ) : $own;
}
function css_of( $type, $rules, $own ) {
	$css = '';
	foreach ( (array) $rules as $when => $props ) {
		$when = 'all' === $when ? '' : (string) $when;
		preg_match( '/^([a-z]*)(:[a-z]+)?$/', $when, $m );
		$size  = $m[1] ?? 'x';
		$state = $m[2] ?? '';
		if ( '' !== $size && ! isset( SIZES[ $size ] ) || '' !== $state && ! in_array( $state, STATES, true ) || ! is_array( $props ) ) {
			continue;
		}
		$by = array();
		foreach ( $props as $k => $v ) {
			// A content can come from anywhere: it is looked at again.
			$loud = is_string( $v ) && ' !important' === substr( $v, -11 );
			$good = checked( array( $k => $loud ? substr( $v, 0, -11 ) : $v ) );
			if ( ! is_wp_error( $good ) ) {
				foreach ( $good as $name => $x ) {
					if ( '' !== $x ) {
						$by[ selector( $type, $name, $own ) ][] = "$name:$x" . ( $loud || '' !== $when ? '!important' : '' );
					}
				}
			}
		}
		if ( $type && 'core/image' === $type->name && '' === $state ) {
			foreach ( array( 'width', 'height' ) as $side ) {
				if ( isset( $props[ $side ] ) && 'auto' !== $props[ $side ] ) {
					$by[ "$own img" ][] = "$side:100%" . ( '' === $when ? '' : '!important' );
				}
			}
		}
		$one = '';
		foreach ( $by as $s => $all ) {
			$one .= implode( ',', array_map( static function ( $x ) use ( $state ) {
				return $x . $state;
			}, preg_split( '/,(?![^(]*\))/', $s ) ) ) . '{' . implode( ';', $all ) . '}';
		}
		$css .= '' === $size || '' === $one ? $one : '@media ' . SIZES[ $size ] . '{' . $one . '}';
	}
	return $css;
}
final class Page {
	/** Rules to print, by class, and those that are. */
	public static $wait = array();
	public static $done = array();
}
function class_of( $name, $rules ) {
	return 'kalka-' . substr( md5( $name . wp_json_encode( $rules ) ), 0, 10 );
}
function keep( $b ) {
	$rules = $b['attrs']['metadata']['kalka'] ?? null;
	if ( ! is_array( $rules ) || ! $rules || empty( $b['blockName'] ) ) {
		return null;
	}
	$class = class_of( $b['blockName'], $rules );
	if ( ! isset( Page::$done[ $class ] ) && ! isset( Page::$wait[ $class ] ) ) {
		// Three times the class, to be heard over the theme.
		Page::$wait[ $class ] = css_of( \WP_Block_Type_Registry::get_instance()->get_registered( $b['blockName'] ), $rules, ".$class.$class.$class" );
	}
	return $class;
}
/** A group that leads somewhere: WordPress has no setting for it, so it becomes a link as it is shown. */
add_filter( 'render_block_core/group', static function ( $html, $b ) {
	$to = esc_url( (string) ( $b['attrs']['metadata']['kalkaLink'] ?? '' ), array( 'http', 'https', 'mailto', 'tel' ) );
	// One link cannot be in another.
	if ( '' === $to || preg_match( '/<a\s/i', $html ) || ! preg_match( '/^\s*<div\b(.*)<\/div>\s*$/s', $html, $m ) ) {
		return $html;
	}
	return '<a href="' . $to . '"' . $m[1] . '</a>';
}, 10, 2 );
add_filter( 'render_block', static function ( $html, $b ) {
	$class = keep( $b );
	if ( null === $class ) {
		return $html;
	}
	$p = new \WP_HTML_Tag_Processor( $html );
	while ( $p->next_tag() ) {
		if ( ! in_array( $p->get_tag(), array( 'STYLE', 'SCRIPT', 'LINK' ), true ) ) {
			$p->add_class( $class );
			return $p->get_updated_html();
		}
	}
	return $html;
}, 20, 2 );
function print_rules() {
	$css = implode( '', Page::$wait );
	Page::$done += Page::$wait;
	Page::$wait  = array();
	if ( '' !== $css ) {
		echo '<style class="kalka">' . str_replace( '<', '', $css ) . "</style>\n"; // phpcs:ignore WordPress.Security.EscapeOutput -- checked property by property.
	}
}
add_action( 'wp_head', static function () {
	// An older theme writes its head before its contents: those of the page are looked at first.
	if ( ! wp_is_block_theme() ) {
		$walk = static function ( $blocks ) use ( &$walk ) {
			foreach ( $blocks as $b ) {
				keep( $b );
				$walk( $b['innerBlocks'] );
			}
		};
		foreach ( $GLOBALS['wp_query']->posts ?? array() as $p ) {
			if ( $p instanceof \WP_Post && false !== strpos( $p->post_content, '"kalka"' ) ) {
				$walk( parse_blocks( $p->post_content ) );
			}
		}
	}
	print_rules();
}, 102 );
add_action( 'wp_footer', __NAMESPACE__ . '\\print_rules', 30 );

// ---- everywhere

function is_color( $v ) {
	return (bool) preg_match( '/^(#[0-9a-f]{3,8}|(rgb|hsl|oklch|oklab|lab|lch|color|color-mix)a?\([^;{}<>]+\))$/i', $v );
}
/** Whether the site editor holds the styles of this site; the additional CSS does otherwise. */
function in_theme() {
	return wp_theme_has_theme_json() && wp_is_block_theme();
}
function live() {
	if ( ! in_theme() ) {
		return (string) wp_get_custom_css();
	}
	$post = \WP_Theme_JSON_Resolver::get_user_data_from_wp_global_styles( wp_get_theme() );
	$v    = json_decode( $post['post_content'] ?? '', true );
	unset( $v['isGlobalStylesUserThemeJSON'], $v['version'] );
	return is_array( $v ) ? $v : array();
}
function write( $v ) {
	if ( ! in_theme() ) {
		$done = wp_update_custom_css_post( (string) $v );
		return is_wp_error( $done ) ? $done : true;
	}
	$id   = \WP_Theme_JSON_Resolver::get_user_global_styles_post_id();
	$done = wp_update_post( wp_slash( array( 'ID' => $id, 'post_content' => wp_json_encode( (array) $v + array( 'isGlobalStylesUserThemeJSON' => true, 'version' => \WP_Theme_JSON::LATEST_SCHEMA ) ) ) ), true );
	wp_clean_theme_json_cache();
	return is_wp_error( $done ) ? $done : true;
}
/** What a kind of thing is called in a style sheet. */
function kind( $what ) {
	if ( 'body' === $what ) {
		return 'body';
	}
	if ( isset( \WP_Theme_JSON::ELEMENTS[ $what ] ) ) {
		return \WP_Theme_JSON::ELEMENTS[ $what ];
	}
	$type = \WP_Block_Type_Registry::get_instance()->get_registered( $what );
	return $type ? (string) wp_get_block_css_selector( $type, 'root', true ) : null;
}
/**
 * The styles of the site with these changes.
 *
 * @param mixed $look   As `live` gives them.
 * @param array $looks  Each: `what` (a block, `h2`, `link`, `button`, `body`), `size`, `state`, `style`.
 * @param array $colors New values for the colors of the site, by their name.
 */
function everywhere( $look, $looks, $colors ) {
	$css = is_string( $look ) ? $look : (string) at( $look, 'styles.css' );
	$was = $css;
	foreach ( $colors as $slug => $v ) {
		if ( ! is_string( $v ) || ! is_color( $v ) || ! preg_match( '/^[a-z0-9-]+$/', (string) $slug ) ) {
			return Content\no( 'value', "This is no color for $slug." );
		}
		if ( is_string( $look ) ) {
			$css = ruled( $css, '', ':root', array( "--wp--preset--color--$slug" => $v ) );
			continue;
		}
		$there = false;
		foreach ( array( 'custom', 'theme', 'default' ) as $from ) {
			$all = at( $look, "settings.color.palette.$from" ) ?? at( wp_get_global_settings(), "color.palette.$from" );
			foreach ( is_array( $all ) ? $all : array() as $i => $one ) {
				if ( ! $there && ( $one['slug'] ?? '' ) === $slug ) {
					$all[ $i ]['color'] = $v;
					$there              = true;
					_wp_array_set( $look, array( 'settings', 'color', 'palette', $from ), array_values( $all ) );
				}
			}
		}
		if ( ! $there ) {
			return Content\no( 'value', "This site has no color called $slug." );
		}
	}
	foreach ( $looks as $c ) {
		$what  = (string) ( $c['what'] ?? '' );
		$is    = kind( $what );
		$when  = when( $c );
		$props = checked( $c['style'] ?? array() );
		if ( is_wp_error( $props ) ) {
			return $props;
		}
		if ( ! $is || null === $when ) {
			return Content\no( 'value', "Kalka does not know what \"$what\" is on this site." );
		}
		$rest = array();
		foreach ( $props as $name => $v ) {
			if ( is_array( $look ) && '' === $when && isset( SETTINGS[ $name ] ) && ! drifts( $name, $v ) ) {
				$home  = 'body' === $what ? 'styles' : ( isset( \WP_Theme_JSON::ELEMENTS[ $what ] ) ? array( 'styles', 'elements', $what ) : array( 'styles', 'blocks', $what ) );
				$inner = _wp_array_get( $look, (array) $home, array() );
				put( $inner, SETTINGS[ $name ][1], own_way( $v ) );
				_wp_array_set( $look, (array) $home, $inner );
				// Said before in a rule, it would win.
				$rest[ $name ] = '';
			} else {
				$rest[ $name ] = $v;
			}
		}
		list( $size, $state ) = array_pad( explode( ':', $when, 2 ), 2, '' );
		$css = ruled( $css, $size, implode( ',', array_map( static function ( $s ) use ( $state ) {
			return trim( $s ) . ( '' === $state ? '' : ":$state" );
		}, preg_split( '/,(?![^(]*\))/', $is ) ) ), $rest );
	}
	if ( $css !== $was && ! current_user_can( 'edit_css' ) ) {
		return Content\no( 'rights', 'You may not write CSS on this site, and this look needs some.' );
	}
	if ( is_string( $look ) ) {
		return $css;
	}
	if ( $css !== $was ) {
		put( $look, 'styles.css', $css );
	}
	return $look;
}
/** A style sheet whose part written by Kalka, one rule a line, says this too. The rest is left as it is. */
function ruled( $css, $size, $selector, $props ) {
	$from  = strpos( $css, BEGIN );
	$to    = strpos( $css, END );
	$has   = false !== $from && false !== $to && $to > $from;
	$lines = $has ? array_filter( explode( "\n", substr( $css, $from + strlen( BEGIN ), $to - $from - strlen( BEGIN ) ) ), 'strlen' ) : array();
	$open  = ( '' === $size ? '' : '@media ' . SIZES[ $size ] . ' { ' ) . $selector . ' { ';
	$shut  = '' === $size ? ' }' : ' } }';
	$found = null;
	foreach ( $lines as $i => $line ) {
		if ( 0 === strpos( $line, $open ) ) {
			$found = $i;
		}
	}
	$all = null === $found ? array() : parsed( substr( $lines[ $found ], strlen( $open ), -strlen( $shut ) ) );
	foreach ( $props as $k => $v ) {
		unset( $all[ $k ] );
		if ( '' !== $v ) {
			$all[ $k ] = $v;
		}
	}
	$line = $open . implode( '; ', array_map( static function ( $k, $v ) {
		return "$k: $v";
	}, array_keys( $all ), $all ) ) . $shut;
	if ( null === $found ) {
		if ( ! $all ) {
			return $css;
		}
		$lines[] = $line;
	} elseif ( $all ) {
		$lines[ $found ] = $line;
	} else {
		unset( $lines[ $found ] );
	}
	$part = $lines ? BEGIN . "\n" . implode( "\n", $lines ) . "\n" . END : '';
	if ( $has ) {
		$css = substr( $css, 0, $from ) . $part . substr( $css, $to + strlen( END ) );
		return '' === $part ? rtrim( $css ) : $css;
	}
	return '' === $css ? $part : rtrim( $css ) . "\n\n" . $part;
}
