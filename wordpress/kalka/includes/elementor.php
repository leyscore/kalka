<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * Pages made with Elementor 4: its atomic elements, whose settings and looks each say what they are. What was made
 * with an older Elementor in the same page is shown, never written.
 *
 * A place is the way to an element: the ids Elementor gives to what holds it and to itself, joined by a dot.
 */

namespace Kalka\Elementor;

use Elementor\Modules\AtomicWidgets\Parsers\Style_Parser;
use Elementor\Modules\AtomicWidgets\Styles\Atomic_Styles_Manager;
use Elementor\Modules\AtomicWidgets\Styles\Style_Schema;
use Elementor\Modules\AtomicWidgets\Styles\Styles_Renderer;
use Elementor\Modules\Components\Components_Access_Controller;
use Elementor\Modules\Components\Utils\Format_Component_Elements_Id;
use Elementor\Modules\Components\Widgets\Component_Instance;
use Elementor\Modules\AtomicWidgets\Elements\Base\Render_Context;
use Elementor\Modules\GlobalClasses\Global_Classes_Parser;
use Elementor\Modules\GlobalClasses\Global_Classes_Repository;
use Elementor\Modules\Variables\Services\Batch_Operations\Batch_Processor;
use Elementor\Modules\Variables\Services\Variables_Service;
use Elementor\Modules\Variables\Storage\Variables_Repository;
use Elementor\Plugin;
use Kalka\Blocks;
use Kalka\Changes;
use Kalka\Content;
use Kalka\Own;
use Kalka\Preview;
use Kalka\Style;

defined( 'ABSPATH' ) || exit;

const DATA    = '_elementor_data';
const CLASSES = 'elementor:class:';
const NAMES   = 'elementor:name:';
/** The setting that holds the words of an element; another one that has words is found by their type. */
const WORDS = array( 'e-heading' => 'title', 'e-paragraph' => 'paragraph', 'e-button' => 'text' );
/** The parts of tabs and forms: Elementor pairs them, so one alone neither moves nor goes. */
const PARTS = '/^e-(tab|tab-content|tabs-menu|tabs-content-area|form-success-message|form-error-message)$/';
/** The dynamic tags that show a field of the content they are on. */
const TAGS = array(
	'post-title'                                => 'title',
	'post-excerpt'                              => 'excerpt',
	'post-featured-image'                       => 'picture',
	'woocommerce-product-title-tag'             => 'title',
	'woocommerce-product-short-description-tag' => 'excerpt',
	'woocommerce-product-image-tag'             => 'picture',
	'woocommerce-product-price-tag'             => 'regular_price',
	'woocommerce-product-sku-tag'               => 'sku',
	'woocommerce-product-stock-tag'             => 'stock',
);

/** Elementor is here, with its atomic elements. */
function here() {
	return class_exists( Plugin::class ) && class_exists( Style_Parser::class ) && Plugin::$instance && Plugin::$instance->experiments->is_feature_active( 'e_atomic_elements' );
}
function document( $id ) {
	$d = Plugin::$instance->documents->get( $id, false );
	return $d ? $d : null;
}
function has( $id ) {
	if ( 'builder' !== get_post_meta( $id, '_elementor_edit_mode', true ) || ! here() ) {
		return false;
	}
	$d = document( $id );
	return $d && $d->is_built_with_elementor();
}
function read( $id ) {
	$d = document( $id );
	return $d ? (array) $d->get_elements_data() : array();
}
function write( $id, $elements ) {
	$d = document( $id );
	try {
		// Its own way of saving: it checks each element, and makes its style sheets again.
		return $d && $d->save( array( 'elements' => $elements ) ) ? true : Content\no( 'rights', 'Elementor does not let you change this page.' );
	} catch ( \Exception $e ) {
		return Content\no( 'value', 'Elementor refuses this: ' . $e->getMessage() );
	}
}

function kind( $e ) {
	return (string) ( $e['widgetType'] ?? $e['elType'] ?? '' );
}
/** Made with Elementor 4. */
function is_new( $e ) {
	return 0 === strpos( kind( $e ), 'e-' );
}
function schema( $e ) {
	static $all = array();
	$kind       = kind( $e );
	if ( ! isset( $all[ $kind ] ) ) {
		$type         = isset( $e['widgetType'] ) ? Plugin::$instance->widgets_manager->get_widget_types( $kind ) : Plugin::$instance->elements_manager->get_element_types( $kind );
		$all[ $kind ] = $type && method_exists( $type, 'get_props_schema' ) ? $type::get_props_schema() : array();
	}
	return $all[ $kind ];
}
function typed( $type, $v ) {
	return array( '$$type' => $type, 'value' => $v );
}
/** A setting, or what Elementor shows without it. In a component, a page may be let to give its own: this is the first one. */
function setting( $e, $name ) {
	$v = $e['settings'][ $name ] ?? null;
	while ( 'overridable' === ( $v['$$type'] ?? '' ) ) {
		$v = $v['value']['origin_value'] ?? null;
	}
	if ( null === $v ) {
		$type = schema( $e )[ $name ] ?? null;
		$v    = $type ? $type->get_default() : null;
	}
	return is_array( $v ) ? $v : null;
}
function put_setting( &$e, $name, $v ) {
	$in = &$e['settings'][ $name ];
	while ( 'overridable' === ( $in['$$type'] ?? '' ) ) {
		$in = &$in['value']['origin_value'];
	}
	$in = $v;
}
function is_words( $v ) {
	return in_array( $v['$$type'] ?? '', array( 'html-v3', 'html-v2', 'html' ), true );
}
function words_in( $v ) {
	$c = 'html' === $v['$$type'] ? $v['value'] : ( $v['value']['content'] ?? '' );
	return (string) ( is_array( $c ) ? $c['value'] ?? '' : $c );
}
function html( $words ) {
	return typed( 'html-v3', array( 'content' => typed( 'string', Blocks\inline( $words ) ), 'children' => array() ) );
}
/** The name of the setting that holds its words. */
function words_of( $e ) {
	$name = WORDS[ kind( $e ) ] ?? null;
	if ( $name ) {
		return $name;
	}
	foreach ( $e['settings'] ?? array() as $k => $v ) {
		if ( is_array( $v ) && is_words( setting( $e, $k ) ) ) {
			return $k;
		}
	}
	return null;
}
function is_dynamic( $v ) {
	return 'dynamic' === ( $v['$$type'] ?? '' );
}
/** The field a dynamic tag shows: '' when nothing here writes it. */
function tag( $v ) {
	$name = (string) ( $v['value']['name'] ?? '' );
	if ( 0 === strpos( $name, 'acf-' ) ) {
		$key = $v['value']['settings']['key'] ?? '';
		$key = is_array( $key ) ? $key['value'] ?? '' : $key;
		return is_string( $key ) && 0 === strpos( $key, 'field_' ) ? 'acf:' . explode( ':', $key )[0] : '';
	}
	return TAGS[ $name ] ?? '';
}
function shows( $e ) {
	$name = words_of( $e );
	foreach ( array( $name ? setting( $e, $name ) : null, setting( $e, 'image' ), setting( $e, 'image' )['value']['src'] ?? null ) as $v ) {
		if ( is_dynamic( $v ) ) {
			return tag( $v );
		}
	}
	return null;
}
/** Where a setting leads: '' for nowhere, null when it is worked out. */
function address( $link ) {
	$to = $link['value']['destination'] ?? null;
	if ( ! $to ) {
		return '';
	}
	if ( is_dynamic( $to ) ) {
		return null;
	}
	if ( 'query' === $to['$$type'] ) {
		$id = $to['value']['id'] ?? 0;
		$id = is_array( $id ) ? $id['value'] ?? 0 : $id;
		return (string) get_permalink( (int) $id );
	}
	return (string) $to['value'];
}
function picture( $v ) {
	if ( 'image' !== ( $v['$$type'] ?? '' ) || is_dynamic( $v['value']['src'] ?? null ) ) {
		return null;
	}
	$src = $v['value']['src']['value'] ?? array();
	$id = (int) ( $src['id']['value'] ?? 0 );
	return $id ? ( Content\of_picture( $id ) ?? array( 'id' => 0, 'url' => '', 'alt' => '' ) ) : array( 'id' => 0, 'url' => (string) ( $src['url']['value'] ?? '' ), 'alt' => '' );
}
/** What a component lets this page say in its place. */
function &given( &$e ) {
	static $none = array();
	$none        = array();
	if ( 'e-component' === kind( $e ) && isset( $e['settings']['component_instance']['value']['overrides']['value'] ) ) {
		return $e['settings']['component_instance']['value']['overrides']['value'];
	}
	return $none;
}
function piece( $at, $kind, $v ) {
	if ( is_words( $v ) ) {
		return array( 'at' => $at, 'kind' => 'text', 'block' => $kind, 'html' => words_in( $v ) );
	}
	$pic = picture( $v );
	return $pic ? array( 'at' => $at, 'kind' => 'image', 'block' => $kind, 'image' => $pic ) : null;
}

/** All that can be changed one by one, in the order one reads it. */
function pieces( $elements, $before = '' ) {
	$out = array();
	foreach ( $elements as $e ) {
		$at   = $before . $e['id'];
		$kind = 'elementor/' . kind( $e );
		if ( is_new( $e ) ) {
			$name = words_of( $e );
			$one  = piece( $at, $kind, $name ? setting( $e, $name ) : setting( $e, 'image' ) );
			$link = isset( schema( $e )['link'] ) ? address( setting( $e, 'link' ) ) : null;
			if ( null !== $link ) {
				$one = ( $one ? $one : array( 'at' => $at, 'kind' => 'link', 'block' => $kind ) ) + array( 'link' => $link );
			}
			$out[] = $one;
			foreach ( given( $e ) as $g ) {
				$out[] = piece( "$at|" . rawurlencode( $g['value']['override_key'] ?? '' ), $kind, $g['value']['override_value'] ?? null );
			}
		}
		$out = array_merge( $out, pieces( $e['elements'] ?? array(), "$at." ) );
	}
	return array_values( array_filter( $out ) );
}
/** The elements as a tree: what they are, what they are called, the class of the site that sets how they look. */
function outline( $elements, $before = '' ) {
	$out = array();
	foreach ( $elements as $e ) {
		$at   = $before . $e['id'];
		$one  = array( 'at' => $at, 'block' => 'elementor/' . kind( $e ) );
		$name = $e['editor_settings']['title'] ?? $e['settings']['_title'] ?? '';
		if ( is_string( $name ) && '' !== $name ) {
			$one['name'] = $name;
		}
		if ( ! is_new( $e ) ) {
			$one['old'] = true;
		} else {
			$shows = shows( $e );
			if ( null !== $shows ) {
				$one['shows'] = $shows;
			}
			$name = words_of( $e );
			if ( $name && is_dynamic( setting( $e, $name ) ) ) {
				$one['bound'] = true;
			}
			$class = shared( $e );
			if ( null !== $class ) {
				$one['shared'] = "class:$class";
			}
			if ( preg_match( PARTS, kind( $e ) ) ) {
				$one['locked'] = array( 'move', 'remove', 'copy' );
			}
		}
		$in = outline( $e['elements'] ?? array(), "$at." );
		if ( $in ) {
			$one['blocks'] = $in;
		}
		$out[] = $one;
	}
	return $out;
}

/** The classes of the site, the strongest first. */
function classes() {
	static $repo = null;
	if ( null === $repo ) {
		$repo = Global_Classes_Repository::make();
	}
	return $repo->all( true )->get();
}
function shared( $e ) {
	static $order = null;
	if ( null === $order ) {
		$order = classes()['order'];
	}
	$own = array_values( array_intersect( $order, (array) ( $e['settings']['classes']['value'] ?? array() ) ) );
	return $own[0] ?? null;
}
function service() {
	return new Variables_Service( new Variables_Repository( Plugin::$instance->kits_manager->get_active_kit() ), new Batch_Processor() );
}
/** The colours and fonts the site names once: id => label, type, value. */
function names( $type = null ) {
	$out = array();
	foreach ( class_exists( Variables_Service::class ) ? service()->get_variables_list() : array() as $id => $v ) {
		if ( empty( $v['deleted'] ) && empty( $v['deleted_at'] ) && ( ! $type || "global-$type-variable" === $v['type'] ) ) {
			$out[ $id ] = $v;
		}
	}
	return $out;
}
/** `var(--accent)` as Elementor keeps it, when the site has this name. */
function named( $type, $v ) {
	if ( preg_match( '/^var\(\s*--([^\s,)]+)\s*\)$/', $v, $m ) ) {
		foreach ( names( $type ) as $id => $one ) {
			if ( $one['label'] === $m[1] ) {
				return typed( "global-$type-variable", $id );
			}
		}
	}
	return null;
}

// ---- Looks: from a property of CSS to what Elementor has for it.

const SIZES  = array(
	'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'font-size', 'letter-spacing', 'line-height', 'opacity',
);
const CHOICES = array(
	'overflow', 'aspect-ratio', 'object-fit', 'font-weight', 'text-align', 'font-style', 'text-decoration', 'text-transform', 'font-family',
	'border-style', 'mix-blend-mode', 'display', 'position', 'flex-direction', 'flex-wrap', 'justify-content', 'justify-items', 'align-items', 'align-self',
);
const SIDES   = array( 'top' => 'block-start', 'right' => 'inline-end', 'bottom' => 'block-end', 'left' => 'inline-start' );
const CORNERS = array( 'top-left' => 'start-start', 'top-right' => 'start-end', 'bottom-left' => 'end-start', 'bottom-right' => 'end-end' );
const FLEX    = array( 'flex-grow' => 'flexGrow', 'flex-shrink' => 'flexShrink', 'flex-basis' => 'flexBasis' );

/** All the properties one can change on an element. */
function properties() {
	$out = array_merge( SIZES, CHOICES, array_keys( FLEX ), array( 'color', 'background-color', 'background-image', 'background', 'border', 'border-width', 'border-color', 'border-radius', 'box-shadow', 'gap', 'row-gap', 'column-gap', 'order', 'flex', 'z-index', 'object-position', 'filter', 'backdrop-filter', 'transform' ) );
	foreach ( SIDES as $side => $x ) {
		array_push( $out, $side, "padding-$side", "margin-$side", "border-$side-width" );
	}
	foreach ( CORNERS as $corner => $x ) {
		$out[] = "border-$corner-radius";
	}
	return $out;
}
/** The parts of a value: what is inside brackets stays whole. */
function parts( $v, $by = '\s+' ) {
	$out  = array();
	$deep = 0;
	$one  = '';
	foreach ( preg_split( "/([()]|$by)/", trim( $v ), -1, PREG_SPLIT_DELIM_CAPTURE ) as $x ) {
		if ( 0 === $deep && preg_match( "/^$by$/", $x ) ) {
			$out[] = trim( $one );
			$one   = '';
			continue;
		}
		$deep += '(' === $x ? 1 : ( ')' === $x ? -1 : 0 );
		$one  .= $x;
	}
	$out[] = trim( $one );
	return array_values( array_filter( $out, 'strlen' ) );
}
function size( $v, $unit = 'custom' ) {
	if ( preg_match( '/^([+-]?(?:\d+\.?\d*|\.\d+))(px|em|rem|vw|vh|ch|vmin|vmax|%|s|ms|deg|rad|grad|turn)$/i', $v, $m ) ) {
		return typed( 'size', array( 'size' => $m[1] + 0, 'unit' => strtolower( $m[2] ) ) );
	}
	if ( 'auto' === $v ) {
		return typed( 'size', array( 'size' => '', 'unit' => 'auto' ) );
	}
	if ( is_numeric( $v ) && ( 'custom' !== $unit || 0.0 === (float) $v ) ) {
		return typed( 'size', array( 'size' => $v + 0, 'unit' => 'custom' === $unit ? 'px' : $unit ) );
	}
	return named( 'size', $v ) ?? typed( 'size', array( 'size' => $v, 'unit' => 'custom' ) );
}
function is_size( $v ) {
	return (bool) preg_match( '/^([+-]?[\d.]+[a-z%]*|(calc|min|max|clamp)\(.*\))$/i', $v );
}
function color( $v ) {
	return named( 'color', $v ) ?? typed( 'color', $v );
}
/** One side of a property that has four, the others as they were. Without a side left, the property goes. */
function side( $old, $type, $names, $changes, $whole = false ) {
	$all = array();
	if ( $type === ( $old['$$type'] ?? '' ) ) {
		$all = array_filter( $old['value'] );
	} elseif ( $old ) {
		$all = array_fill_keys( $names, $old );
	}
	foreach ( $changes as $name => $v ) {
		unset( $all[ $name ] );
		if ( '' !== $v ) {
			$all[ $name ] = size( $v );
		}
	}
	if ( ! $all ) {
		return null;
	}
	// Elementor wants the width of the four borders.
	return typed( $type, $whole ? $all + array_fill_keys( $names, size( '0' ) ) : $all );
}
function shadows( $v ) {
	$out = array();
	foreach ( parts( $v, ',' ) as $one ) {
		$sizes = array();
		$paint = null;
		$inset = false;
		foreach ( parts( $one ) as $x ) {
			if ( 'inset' === $x ) {
				$inset = true;
			} elseif ( is_size( $x ) ) {
				$sizes[] = size( $x );
			} else {
				$paint = color( $x );
			}
		}
		if ( count( $sizes ) < 2 || count( $sizes ) > 4 ) {
			return false;
		}
		$zero  = size( '0' );
		$out[] = typed( 'shadow', array( 'hOffset' => $sizes[0], 'vOffset' => $sizes[1], 'blur' => $sizes[2] ?? $zero, 'spread' => $sizes[3] ?? $zero, 'color' => $paint ?? color( 'rgba(0, 0, 0, 1)' ) ) + ( $inset ? array( 'position' => typed( 'string', 'inset' ) ) : array() ) );
	}
	return typed( 'box-shadow', $out );
}
/** `linear-gradient(90deg, red, blue 80%)`, or a round one. */
function gradient( $v ) {
	if ( ! preg_match( '/^(linear|radial)-gradient\((.*)\)$/i', $v, $m ) ) {
		return false;
	}
	$round = 'radial' === strtolower( $m[1] );
	$all   = parts( $m[2], ',' );
	$angle = 180;
	$place = 'center center';
	$to    = array( 'to top' => 0, 'to right' => 90, 'to bottom' => 180, 'to left' => 270 );
	if ( ! $round && preg_match( '/^(-?[\d.]+)deg$/', $all[0], $a ) ) {
		$angle = $a[1] + 0;
		array_shift( $all );
	} elseif ( ! $round && isset( $to[ $all[0] ] ) ) {
		$angle = $to[ array_shift( $all ) ];
	} elseif ( $round && preg_match( '/^circle(?: at ([a-z ]+))?$/', $all[0], $a ) ) {
		$place = $a[1] ?? 'center';
		$place = 'center' === $place ? 'center center' : $place;
		array_shift( $all );
	}
	$stops = array();
	$last  = count( $all ) - 1;
	foreach ( $all as $i => $one ) {
		$x = parts( $one );
		if ( $last < 1 || count( $x ) > 2 || isset( $x[1] ) && ! preg_match( '/^-?[\d.]+%$/', $x[1] ) || preg_match( '/^(to |at |circle|ellipse|-?[\d.]+(deg|turn|rad))/', $one ) ) {
			return false;
		}
		$stops[] = typed( 'color-stop', array( 'color' => color( $x[0] ), 'offset' => typed( 'number', isset( $x[1] ) ? (float) $x[1] : round( 100 * $i / $last, 2 ) ) ) );
	}
	return typed( 'background-gradient-overlay', array( 'type' => typed( 'string', $round ? 'radial' : 'linear' ), 'angle' => typed( 'number', $angle ), 'stops' => typed( 'gradient-color-stop', $stops ), 'positions' => typed( 'string', $place ) ) );
}
/** `blur(4px) brightness(80%)`, or what turns, moves and grows: each function by its name. */
function functions( $v ) {
	$out = array();
	foreach ( parts( $v ) as $one ) {
		if ( ! preg_match( '/^([a-zA-Z-]+)\((.*)\)$/', $one, $m ) ) {
			return false;
		}
		$out[] = array( $m[1], parts( $m[2], ',' ) );
	}
	return $out;
}
function filters( $v, $type ) {
	$kinds = array( 'blur' => 'blur', 'brightness' => 'intensity', 'contrast' => 'intensity', 'saturate' => 'intensity', 'grayscale' => 'color-tone', 'invert' => 'color-tone', 'sepia' => 'color-tone', 'hue-rotate' => 'hue-rotate' );
	$all   = functions( $v );
	$out   = array();
	foreach ( $all ? $all : array() as $f ) {
		if ( ! isset( $kinds[ $f[0] ] ) || 1 !== count( $f[1] ) ) {
			return false;
		}
		$n     = is_numeric( $f[1][0] ) && 'blur' !== $f[0] && 'hue-rotate' !== $f[0] ? 100 * $f[1][0] . '%' : $f[1][0];
		$out[] = typed( 'css-filter-func', array( 'func' => typed( 'string', $f[0] ), 'args' => typed( $kinds[ $f[0] ], array( 'size' => size( $n ) ) ) ) );
	}
	return $out ? typed( $type, $out ) : false;
}
function moves( $v ) {
	$all = functions( $v );
	$out = array();
	foreach ( $all ? $all : array() as $f ) {
		list( $name, $a ) = $f;
		if ( ! preg_match( '/^(translate|scale|rotate|skew)([XYZ]?)$/', $name, $m ) || ! $a || count( $a ) > ( $m[2] || 'rotate' === $m[1] ? 1 : 2 ) ) {
			return false;
		}
		$x = array();
		if ( 'rotate' === $m[1] && ! $m[2] ) {
			$x['z'] = $a[0];
		} elseif ( $m[2] ) {
			$x[ strtolower( $m[2] ) ] = $a[0];
		} else {
			$x['x'] = $a[0];
			if ( isset( $a[1] ) || 'scale' === $m[1] ) {
				$x['y'] = $a[1] ?? $a[0];
			}
		}
		if ( 'scale' === $m[1] && array_filter( $x, 'is_numeric' ) !== $x ) {
			return false;
		}
		$scale = 'scale' === $m[1];
		$out[] = typed( 'transform-' . ( 'translate' === $m[1] ? 'move' : $m[1] ), array_map( static function ( $n ) use ( $scale ) {
			return $scale ? typed( 'number', $n + 0 ) : size( $n );
		}, $x ) );
	}
	return $out ? typed( 'transform-functions', $out ) : false;
}

/** Puts CSS properties among those of Elementor. An empty value takes one away. The name of the one that has no place here, or null. */
function dress( &$p, $css ) {
	$logical = is_rtl() ? array( 'left' => 'inline-end', 'right' => 'inline-start' ) + SIDES : SIDES;
	$corners = is_rtl() ? array( 'top-left' => 'start-end', 'top-right' => 'start-start', 'bottom-left' => 'end-end', 'bottom-right' => 'end-start' ) : CORNERS;
	$set     = static function ( $name, $v ) use ( &$p ) {
		unset( $p[ $name ] );
		if ( null !== $v ) {
			$p[ $name ] = $v;
		}
	};
	// Some properties of CSS are one part of what Elementor has for them.
	$within = static function ( $name, $part, $v ) use ( &$p ) {
		$all = $p[ $name ]['value'] ?? array();
		unset( $all[ $part ] );
		if ( null !== $v ) {
			$all[ $part ] = $v;
		}
		unset( $p[ $name ] );
		if ( array_filter( $all, static function ( $x ) {
			return null !== $x;
		} ) ) {
			$p[ $name ] = typed( $name, $all );
		}
	};
	foreach ( $css as $name => $v ) {
		$no = '' === $v;
		if ( 'flex' === $name ) {
			$all = 'none' === $v ? array( '0', '0', 'auto' ) : ( 'auto' === $v ? array( '1', '1', 'auto' ) : parts( $v ) );
			if ( ! $no && ! is_numeric( $all[0] ?? '' ) ) {
				return $name;
			}
			if ( isset( $all[1] ) && ! is_numeric( $all[1] ) ) {
				array_splice( $all, 1, 0, '1' );
			}
			$bad = dress( $p, array_combine( array_keys( FLEX ), $no ? array( '', '', '' ) : $all + array( '1', '1', '0' ) ) );
			if ( $bad ) {
				return $name;
			}
		} elseif ( preg_match( '/^(padding|margin)-(top|right|bottom|left)$/', $name, $m ) ) {
			$set( $m[1], side( $p[ $m[1] ] ?? null, 'dimensions', array_values( SIDES ), array( $logical[ $m[2] ] => $v ) ) );
		} elseif ( preg_match( '/^border-(top|right|bottom|left)-width$/', $name, $m ) ) {
			$set( 'border-width', side( $p['border-width'] ?? null, 'border-width', array_values( SIDES ), array( $logical[ $m[1] ] => $v ), true ) );
		} elseif ( preg_match( '/^border-((?:top|bottom)-(?:left|right))-radius$/', $name, $m ) ) {
			$set( 'border-radius', side( $p['border-radius'] ?? null, 'border-radius', array_values( CORNERS ), array( $corners[ $m[1] ] => $v ) ) );
		} elseif ( 'border-radius' === $name || 'border-width' === $name ) {
			$all = parts( $v );
			if ( count( $all ) < 2 ) {
				$set( $name, $no ? null : size( $v ) );
				continue;
			}
			$all += array( 2 => $all[0], 3 => $all[1] );
			$set( $name, side( null, $name, array(), array_combine( 'border-width' === $name ? array( $logical['top'], $logical['right'], $logical['bottom'], $logical['left'] ) : array( $corners['top-left'], $corners['top-right'], $corners['bottom-right'], $corners['bottom-left'] ), array_slice( $all, 0, 4 ) ) ) );
		} elseif ( 'border' === $name ) {
			$found = array( 'border-width' => null, 'border-style' => null, 'border-color' => null );
			foreach ( parts( $v ) as $x ) {
				if ( is_size( $x ) ) {
					$found['border-width'] = size( $x );
				} elseif ( preg_match( '/^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/', $x ) ) {
					$found['border-style'] = typed( 'string', $x );
				} else {
					$found['border-color'] = color( $x );
				}
			}
			array_map( $set, array_keys( $found ), $found );
		} elseif ( 'color' === $name || 'border-color' === $name ) {
			$set( $name, $no ? null : color( $v ) );
		} elseif ( 'background-color' === $name ) {
			$within( 'background', 'color', $no ? null : color( $v ) );
		} elseif ( 'background-image' === $name || 'background' === $name ) {
			$g = $no || 'none' === $v ? null : gradient( $v );
			if ( false === $g && 'background' === $name && 1 === count( parts( $v ) ) ) {
				$within( 'background', 'color', color( $v ) );
				$g = null;
			} elseif ( $no && 'background' === $name ) {
				$within( 'background', 'color', null );
			}
			if ( false === $g ) {
				return $name;
			}
			$within( 'background', 'background-overlay', $g ? typed( 'background-overlay', array( $g ) ) : null );
		} elseif ( 'box-shadow' === $name ) {
			$s = $no || 'none' === $v ? null : shadows( $v );
			if ( false === $s ) {
				return $name;
			}
			$set( $name, $s );
		} elseif ( 'gap' === $name ) {
			$all = parts( $v );
			$set( $name, $no ? null : ( 1 === count( $all ) ? size( $v ) : typed( 'layout-direction', array( 'row' => size( $all[0] ), 'column' => size( $all[1] ) ) ) ) );
		} elseif ( 'row-gap' === $name || 'column-gap' === $name ) {
			$set( 'gap', side( $p['gap'] ?? null, 'layout-direction', array( 'row', 'column' ), array( strtok( $name, '-' ) => $v ) ) );
		} elseif ( isset( FLEX[ $name ] ) ) {
			if ( ! $no && 'flex-basis' !== $name && ! is_numeric( $v ) ) {
				return $name;
			}
			$within( 'flex', FLEX[ $name ], $no ? null : ( 'flex-basis' === $name ? size( $v ) : typed( 'number', $v + 0 ) ) );
			// Elementor writes the three in one, where a width that is not said is none: here it is that of the element.
			$flex  = $p['flex']['value'] ?? array();
			$grows = isset( $flex['flexGrow'] ) || isset( $flex['flexShrink'] );
			if ( $grows && ! isset( $flex['flexBasis'] ) ) {
				$within( 'flex', 'flexBasis', size( 'auto' ) );
			} elseif ( ! $grows && 'flex-basis' !== $name && 'auto' === ( $flex['flexBasis']['value']['unit'] ?? '' ) ) {
				$within( 'flex', 'flexBasis', null );
			}
		} elseif ( isset( $logical[ $name ] ) ) {
			$set( 'inset-' . $logical[ $name ], $no ? null : size( $v ) );
		} elseif ( 'object-position' === $name ) {
			$all = parts( strtr( $v, array( 'center' => '50%', 'left' => '0%', 'top' => '0%', 'right' => '100%', 'bottom' => '100%' ) ) );
			$set( $name, $no || ! $all ? null : typed( 'object-position', array( 'x' => size( $all[0] ), 'y' => size( $all[1] ?? '50%' ) ) ) );
		} elseif ( 'order' === $name || 'z-index' === $name ) {
			if ( ! $no && ! is_numeric( $v ) ) {
				return $name;
			}
			$set( $name, $no ? null : typed( 'number', $v + 0 ) );
		} elseif ( 'filter' === $name || 'backdrop-filter' === $name ) {
			$f = $no || 'none' === $v ? null : filters( $v, $name );
			if ( false === $f ) {
				return $name;
			}
			$set( $name, $f );
		} elseif ( 'transform' === $name ) {
			$f = $no || 'none' === $v ? null : moves( $v );
			if ( false === $f ) {
				return $name;
			}
			$within( 'transform', 'transform-functions', $f );
		} elseif ( in_array( $name, SIZES, true ) ) {
			// 0.5 is half of it, which Elementor writes 50%; 1.5 lines is no length.
			if ( 'opacity' === $name && is_numeric( $v ) ) {
				$v = 100 * $v . '%';
			}
			$set( $name, $no ? null : ( 'line-height' === $name && is_numeric( $v ) ? typed( 'size', array( 'size' => $v, 'unit' => 'custom' ) ) : size( $v ) ) );
		} elseif ( in_array( $name, CHOICES, true ) ) {
			if ( 'text-align' === $name && ( 'left' === $v || 'right' === $v ) ) {
				$v = ( 'left' === $v ) === ! is_rtl() ? 'start' : 'end';
			}
			$set( $name, $no ? null : ( 'font-family' === $name ? named( 'font', $v ) : null ) ?? typed( 'string', 'font-family' === $name ? trim( $v, '"\'' ) : $v ) );
			if ( $no ) {
				unset( $p[ $name ] );
			}
		} else {
			return $name;
		}
	}
	return null;
}
/** A style of Elementor, one of a class or of an element, with these properties for a size of screen and a state. */
function restyled( $style, $c ) {
	$css  = Style\checked( $c['style'] ?? array() );
	$when = Style\when( $c );
	if ( is_wp_error( $css ) ) {
		return $css;
	}
	if ( null === $when ) {
		return Content\no( 'value', 'Kalka does not know this size of screen or this state.' );
	}
	$size  = empty( $c['size'] ) ? 'desktop' : $c['size'];
	$state = empty( $c['state'] ) ? null : substr( $c['state'], 1 );
	$n     = null;
	foreach ( $style['variants'] as $i => $v ) {
		if ( ( $v['meta']['breakpoint'] ?? 'desktop' ) === $size && ( $v['meta']['state'] ?? null ) === $state ) {
			$n = $i;
		}
	}
	if ( null === $n ) {
		$n                   = count( $style['variants'] );
		$style['variants'][] = array( 'meta' => array( 'breakpoint' => $size, 'state' => $state ), 'props' => array(), 'custom_css' => null );
	}
	$bad = dress( $style['variants'][ $n ]['props'], $css );
	if ( $bad ) {
		return Content\no( 'value', "Elementor has no setting for this $bad." );
	}
	if ( ! $style['variants'][ $n ]['props'] && empty( $style['variants'][ $n ]['custom_css'] ) ) {
		array_splice( $style['variants'], $n, 1 );
	}
	$good = Style_Parser::make( Style_Schema::get() )->parse( $style );
	return $good->is_valid() ? $good->unwrap() : Content\no( 'value', 'Elementor refuses this look: ' . $good->errors()->to_string() );
}
function put_style( &$e, $c ) {
	$own = null;
	foreach ( $e['styles'] ?? array() as $id => $s ) {
		if ( in_array( $id, (array) ( $e['settings']['classes']['value'] ?? array() ), true ) ) {
			$own = $id;
		}
	}
	$new = restyled( $own ? $e['styles'][ $own ] : array( 'id' => 'e-' . $e['id'] . '-' . fresh(), 'type' => 'class', 'label' => 'local', 'variants' => array() ), $c );
	if ( is_wp_error( $new ) ) {
		return $new;
	}
	$id = $new['id'];
	if ( ! $new['variants'] ) {
		// Nothing of its own any more: as if one had never touched it.
		unset( $e['styles'][ $id ] );
		$left = array_values( array_diff( (array) ( $e['settings']['classes']['value'] ?? array() ), array( $id ) ) );
		if ( $left ) {
			$e['settings']['classes']['value'] = $left;
		} else {
			unset( $e['settings']['classes'] );
		}
		return false;
	}
	$e['styles'][ $id ] = $new;
	if ( ! $own ) {
		$e['settings']['classes'] = typed( 'classes', array_merge( (array) ( $e['settings']['classes']['value'] ?? array() ), array( $id ) ) );
	}
	return false;
}

// ---- Changes to a page.

function fresh() {
	return substr( bin2hex( random_bytes( 4 ) ), 0, 7 );
}
/** The same elements under other names, for a copy. */
function renamed( $e ) {
	$was     = $e['id'];
	$e['id'] = fresh();
	$styles  = array();
	$names   = array();
	foreach ( $e['styles'] ?? array() as $id => $s ) {
		$names[ $id ]            = 'e-' . $e['id'] . '-' . fresh();
		$s['id']                 = $names[ $id ];
		$styles[ $names[ $id ] ] = $s;
	}
	if ( $names ) {
		$e['styles']                       = $styles;
		$e['settings']['classes']['value'] = array_map( static function ( $c ) use ( $names ) {
			return $names[ $c ] ?? $c;
		}, $e['settings']['classes']['value'] ?? array() );
	}
	unset( $e['_at'] );
	// An address inside the page belongs to one element only.
	unset( $e['settings']['_cssid'] );
	$e['elements'] = array_map( __FUNCTION__, $e['elements'] ?? array() );
	return $e;
}
function placed( $elements, $before = '' ) {
	foreach ( $elements as &$e ) {
		$e['_at']      = $before . $e['id'];
		$e['elements'] = placed( $e['elements'] ?? array(), $e['_at'] . '.' );
	}
	return $elements;
}
function unplaced( $elements ) {
	foreach ( $elements as &$e ) {
		unset( $e['_at'] );
		$e['elements'] = unplaced( $e['elements'] );
	}
	return $elements;
}
/** The list an element is in, and its number there. */
function &around( &$elements, $at, &$n, &$holder ) {
	$none = null;
	foreach ( $elements as $i => $x ) {
		if ( ( $x['_at'] ?? null ) === $at ) {
			$n = $i;
			return $elements;
		}
	}
	foreach ( $elements as &$e ) {
		$was    = $holder;
		$holder = $e;
		$in     = &around( $e['elements'], $at, $n, $holder );
		if ( null !== $in ) {
			return $in;
		}
		$holder = $was;
		unset( $in );
	}
	return $none;
}
/** The columns of a grid: what each takes of the room, and what is no part of it. */
function columns( $v ) {
	$v = preg_replace_callback( '/repeat\(\s*(\d+)\s*,\s*((?:[^()]|\([^()]*\))+)\)/', static function ( $m ) {
		return implode( ' ', array_fill( 0, min( 24, (int) $m[1] ), trim( $m[2] ) ) );
	}, (string) $v );
	$out = array();
	foreach ( parts( $v ) as $one ) {
		$one = preg_replace( '/^minmax\([^,]*,\s*(.*)\)$/', '$1', $one );
		if ( preg_match( '/^([\d.]+)fr$/', $one, $m ) ) {
			$out[] = (float) $m[1];
		} elseif ( preg_match( '/^[\d.]+(px|%|em|rem|vw)$/', $one ) ) {
			$out[] = $one;
		} else {
			return array();
		}
	}
	return $out;
}
/** Elementor has no setting for the columns of a grid: they are a row that goes on under itself, each part as wide as its column. */
function ungridded( $x ) {
	$now  = array();
	$grid = false;
	$all  = array( array( 'style' => (array) ( $x['style'] ?? array() ) ) );
	foreach ( (array) ( $x['looks'] ?? array() ) as $look ) {
		$all[] = (array) $look;
	}
	$inner = array_values( (array) ( $x['inner'] ?? array() ) );
	foreach ( $all as &$look ) {
		if ( ! empty( $look['state'] ) ) {
			continue;
		}
		$own  = (array) ( $look['style'] ?? array() );
		$now  = array_merge( $now, $own );
		$was  = $grid;
		$cols = 'grid' === ( $now['display'] ?? '' ) ? columns( $now['grid-template-columns'] ?? '' ) : array();
		$grid = (bool) $cols;
		if ( ! $grid && ! $was ) {
			continue;
		}
		$gap   = parts( (string) ( $now['column-gap'] ?? $now['gap'] ?? '0px' ) );
		$gap   = 'normal' === end( $gap ) || ! $gap ? '0px' : end( $gap );
		$gap   = '0' === $gap ? '0px' : $gap;
		$fixed = array_filter( $cols, 'is_string' );
		$room  = '100% - ' . ( count( $cols ) - 1 ) . ' * ' . $gap . ( $fixed ? ' - ' . implode( ' - ', $fixed ) : '' );
		$sum   = array_sum( array_diff_key( $cols, $fixed ) );
		foreach ( $inner as $i => &$child ) {
			if ( 'absolute' === ( $child['style']['position'] ?? '' ) ) {
				continue;
			}
			$col  = $grid ? $cols[ $i % count( $cols ) ] : null;
			$wide = ! $grid ? 'auto' : ( is_string( $col ) ? $col : ( 1 === count( $cols ) ? '100%' : sprintf( 'calc((%s) * %s - 0.1px)', $room, round( $col / max( $sum, 0.001 ), 5 ) ) ) );
			$add  = array( 'width' => $wide, 'flex-grow' => '0', 'flex-shrink' => $grid ? '0' : '1' );
			if ( ! isset( $look['size'] ) ) {
				$child['style'] = array_merge( (array) ( $child['style'] ?? array() ), $add );
				continue;
			}
			$at = null;
			foreach ( (array) ( $child['looks'] ?? array() ) as $n => $l ) {
				if ( ( $l['size'] ?? '' ) === $look['size'] && empty( $l['state'] ) ) {
					$at = $n;
				}
			}
			if ( null === $at ) {
				$child['looks'][] = array( 'size' => $look['size'], 'style' => $add );
			} else {
				$child['looks'][ $at ]['style'] = array_merge( (array) $child['looks'][ $at ]['style'], $add );
			}
		}
		unset( $child );
		unset( $own['grid-template-columns'] );
		if ( $grid && ! $was ) {
			$own = array_merge( $own, array( 'display' => 'flex', 'flex-direction' => 'row', 'flex-wrap' => 'wrap' ) );
		} elseif ( $grid && isset( $own['display'] ) ) {
			$own['display'] = 'flex';
		}
		$look['style'] = $own;
	}
	unset( $look );
	$x['style'] = array_shift( $all )['style'];
	$x['looks'] = $all;
	$x['inner'] = $inner;
	return $x;
}
/** The elements for a piece of design: boxes, words, pictures, buttons. */
function made( $new ) {
	$out = array();
	foreach ( $new as $x ) {
		if ( 'box' === ( $x['kind'] ?? '' ) && ! empty( $x['inner'] ) ) {
			$x = ungridded( $x );
		}
		$style = (array) ( $x['style'] ?? array() );
		$e     = array( 'id' => fresh(), 'elType' => 'widget', 'settings' => array(), 'elements' => array(), 'styles' => array(), 'interactions' => array(), 'version' => '0.0' );
		switch ( $x['kind'] ?? '' ) {
			case 'drawing':
				// It has no element for a drawing that is not a file: a box holds it, and has its looks.
				$svg = Blocks\design( (string) ( $x['svg'] ?? '' ) );
				if ( is_wp_error( $svg ) ) {
					return $svg;
				}
				$e['elType']   = 'e-div-block';
				$e['elements'] = array( array( 'id' => fresh(), 'elType' => 'widget', 'widgetType' => 'html', 'settings' => array( 'html' => $svg ), 'elements' => array() ) );
				break;
			case 'box':
				$e['elType']   = 'flex' === ( $style['display'] ?? '' ) ? 'e-flexbox' : 'e-div-block';
				$e['elements'] = made( (array) ( $x['inner'] ?? array() ) );
				if ( is_wp_error( $e['elements'] ) ) {
					return $e['elements'];
				}
				if ( ! empty( $x['link'] ) ) {
					put_link( $e, (string) $x['link'] );
				}
				if ( ! empty( $x['name'] ) ) {
					$e['editor_settings'] = array( 'title' => sanitize_text_field( $x['name'] ) );
				}
				break;
			case 'words':
				$level           = (int) ( $x['level'] ?? 0 );
				$e['widgetType'] = $level ? 'e-heading' : 'e-paragraph';
				$e['settings']   = array( WORDS[ $e['widgetType'] ] => html( (string) ( $x['html'] ?? '' ) ) ) + ( $level ? array( 'tag' => typed( 'string', 'h' . min( 6, max( 1, $level ) ) ) ) : array() );
				break;
			case 'button':
				$e['widgetType'] = 'e-button';
				$e['settings']   = array( 'text' => html( (string) ( $x['html'] ?? '' ) ) );
				put_link( $e, (string) ( $x['link'] ?? '' ) );
				break;
			case 'picture':
				$e['widgetType'] = 'e-image';
				$bad             = put_picture( $e, array( 'id' => (int) ( $x['image'] ?? 0 ) ) );
				if ( $bad ) {
					return is_wp_error( $bad ) ? $bad : Content\no( 'value', 'This picture is not in the library of the site.' );
				}
				break;
			default:
				return Content\no( 'value', 'Give what is added as boxes, words, pictures and buttons.' );
		}
		foreach ( array_merge( $style ? array( array( 'style' => $style ) ) : array(), (array) ( $x['looks'] ?? array() ) ) as $look ) {
			$look = array_filter( (array) $look );
			if ( empty( $look['style'] ) || ! put_style( $e, $look ) ) {
				continue;
			}
			// One thing Elementor has no setting for does not keep the design out: the rest is there, and that one is told.
			foreach ( (array) $look['style'] as $name => $v ) {
				if ( put_style( $e, array( 'style' => array( $name => $v ) ) + $look ) && ! in_array( $v, array( 'normal', 'none', 'auto', '0', '400', 'transparent' ), true ) ) {
					Left::$out[ $name ] = true;
				}
			}
		}
		$out[] = $e;
	}
	return $out;
}
function holds( $e ) {
	return $e && ! isset( $e['widgetType'] );
}
/** What Elementor had no setting for in the designs of this request. */
class Left {
	public static $out = array();
}
/** The page itself only holds boxes. */
function boxed( $new ) {
	foreach ( $new as $i => $x ) {
		if ( ! holds( $x ) ) {
			$new[ $i ] = array( 'id' => fresh(), 'elType' => 'e-div-block', 'settings' => array(), 'elements' => array( $x ), 'styles' => array(), 'interactions' => array(), 'version' => '0.0' );
		}
	}
	return $new;
}
function arrange( &$all, $c ) {
	$at     = (string) $c['at'];
	$holder = null;
	if ( '' === $at && isset( $c['insert'] ) ) {
		// In the page itself: at its beginning or at its end.
		$new = made( (array) ( $c['insert']['design'] ?? array() ) );
		if ( is_wp_error( $new ) || ! $new ) {
			return $new ? $new : Content\no( 'value', 'Give what is added as boxes, words, pictures and buttons.' );
		}
		array_splice( $all, 'before' === ( $c['insert']['side'] ?? 'after' ) ? 0 : count( $all ), 0, boxed( $new ) );
		return false;
	}
	$list   = &around( $all, $at, $n, $holder );
	if ( null === $list ) {
		return Blocks\missing( $at );
	}
	$e = $list[ $n ];
	if ( ! is_new( $e ) ) {
		return too_old();
	}
	if ( ! isset( $c['insert'] ) && preg_match( PARTS, kind( $e ) ) ) {
		return Content\no( 'locked', 'Elementor needs this part where it is.' );
	}
	if ( ! empty( $c['remove'] ) ) {
		array_splice( $list, $n, 1 );
		return false;
	}
	if ( ! empty( $c['copy'] ) ) {
		array_splice( $list, $n + 1, 0, array( renamed( $e ) ) );
		return false;
	}
	unset( $list );
	$near = isset( $c['move'] ) ? (string) $c['move']['near'] : $at;
	$side = ( $c['move'] ?? $c['insert'] )['side'] ?? 'after';
	$to   = null;
	$list = &around( $all, $near, $m, $to );
	if ( null === $list || isset( $c['move'] ) && ( $near === $at || 0 === strpos( "$near.", "$at." ) ) ) {
		return Blocks\missing( $near );
	}
	// A menu of tabs, a form: what they take is Elementor's to say.
	if ( $to && ! in_array( kind( $to ), array( 'e-div-block', 'e-flexbox', 'e-tab-content', 'e-form' ), true ) && ( $to['_at'] ?? '' ) !== ( isset( $c['move'] ) ? $holder['_at'] ?? null : '' ) ) {
		return Content\no( 'place', 'Elementor does not take this element there.' );
	}
	unset( $list );
	if ( isset( $c['move'] ) ) {
		$from = &around( $all, $at, $n, $holder );
		array_splice( $from, $n, 1 );
		unset( $from );
		$new = array( $e );
	} else {
		$new = made( (array) ( $c['insert']['design'] ?? array() ) );
		if ( is_wp_error( $new ) || ! $new ) {
			return $new ? $new : Content\no( 'value', 'Give what is added as boxes, words, pictures and buttons.' );
		}
	}
	$new  = $to ? $new : boxed( $new );
	$list = &around( $all, $near, $m, $to );
	array_splice( $list, $m + ( 'after' === $side ? 1 : 0 ), 0, $new );
	return false;
}
function too_old() {
	return Content\no( 'old', 'This element was made with an older Elementor: Kalka changes those of Elementor 4. Convert it in Elementor first.' );
}
function filled() {
	return Content\no( 'bound', 'Elementor fills this from elsewhere: change it there instead.' );
}
function put_words( &$e, $words ) {
	$name = words_of( $e );
	if ( ! $name ) {
		return true;
	}
	if ( is_dynamic( setting( $e, $name ) ) ) {
		return filled();
	}
	put_setting( $e, $name, html( $words ) );
	return false;
}
function put_link( &$e, $to ) {
	if ( ! isset( schema( $e )['link'] ) ) {
		return true;
	}
	$old = setting( $e, 'link' );
	if ( null === address( $old ) ) {
		return filled();
	}
	$to = esc_url_raw( trim( $to ), array( 'http', 'https', 'mailto', 'tel' ) );
	if ( '' === $to ) {
		unset( $e['settings']['link'] );
		return false;
	}
	put_setting( $e, 'link', typed( 'link', array( 'destination' => typed( 'url', $to ), 'tag' => typed( 'string', 'a' ) ) + ( $old['value'] ?? array() ) ) );
	return false;
}
/** Another picture of the library. Its words for who does not see it are those of the library too. */
function pictured( $old, $image ) {
	$id = (int) ( $image['id'] ?? 0 );
	if ( ! $id ) {
		$id = (int) ( $old['value']['src']['value']['id']['value'] ?? 0 );
	}
	if ( ! $id || ! wp_attachment_is_image( $id ) ) {
		return true;
	}
	if ( isset( $image['alt'] ) && sanitize_text_field( $image['alt'] ) !== (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) ) {
		return Content\no( 'value', 'Elementor takes the words of a picture from the library: change them there.' );
	}
	return typed( 'image', array( 'src' => typed( 'image-src', array( 'id' => typed( 'image-attachment-id', $id ), 'url' => null ) ), 'size' => $old['value']['size'] ?? typed( 'string', 'full' ) ) );
}
function put_picture( &$e, $image ) {
	if ( ! isset( schema( $e )['image'] ) ) {
		return true;
	}
	$old = setting( $e, 'image' );
	if ( null !== shows( $e ) ) {
		return filled();
	}
	$new = pictured( $old, $image );
	if ( ! isset( $new['$$type'] ) ) {
		return $new;
	}
	put_setting( $e, 'image', $new );
	return false;
}
/** What this page says in the place of a component. */
function put_given( &$e, $key, $c ) {
	$all = &given( $e );
	foreach ( $all as &$g ) {
		$v = &$g['value']['override_value'];
		if ( ( $g['value']['override_key'] ?? null ) !== $key || ! is_array( $v ) ) {
			continue;
		}
		if ( isset( $c['html'] ) && is_words( $v ) ) {
			$v = html( $c['html'] );
			return false;
		}
		if ( isset( $c['image'] ) && picture( $v ) ) {
			$new = pictured( $v, $c['image'] );
			if ( isset( $new['$$type'] ) ) {
				$v = $new;
				return false;
			}
			return $new;
		}
	}
	return true;
}

/** Keeps the words a field gives there now as those of the element. Making it show one is for Elementor itself. */
function unbind( &$e, $field, $t, $all ) {
	$name = words_of( $e );
	$v    = $name ? setting( $e, $name ) : null;
	if ( '' !== $field ) {
		return Content\no( 'place', 'Choose in Elementor which field this element shows.' );
	}
	if ( ! is_dynamic( $v ) ) {
		return true;
	}
	$own = tag( $v );
	if ( isset( $all[ $own ] ) && ! strpos( $own, ':' ) ) {
		$now = $all[ $own ];
	} else {
		$now = Own\told_of( $t, $all, static function () use ( $v ) {
			$settings = array_map( static function ( $x ) {
				return is_array( $x ) && isset( $x['$$type'] ) ? $x['value'] : $x;
			}, (array) ( $v['value']['settings'] ?? array() ) );
			return Plugin::$instance->dynamic_tags->get_tag_data_content( null, $v['value']['name'], $settings );
		} );
	}
	put_setting( $e, $name, html( is_scalar( $now ) ? (string) $now : '' ) );
	return false;
}
function changed( $elements, $changes, $t = null, $all = array() ) {
	$in = placed( $elements );
	foreach ( $changes as $c ) {
		if ( isset( $c['move'] ) || isset( $c['insert'] ) || ! empty( $c['remove'] ) || ! empty( $c['copy'] ) ) {
			$error = arrange( $in, $c );
		} else {
			list( $at, $key ) = array_pad( explode( '|', (string) $c['at'], 2 ), 2, null );
			$holder           = null;
			$list             = &around( $in, $at, $n, $holder );
			if ( null === $list ) {
				return Blocks\missing( $c['at'] );
			}
			$e     = &$list[ $n ];
			$error = is_new( $e ) ? false : too_old();
			if ( ! $error && null !== $key ) {
				$error = put_given( $e, rawurldecode( $key ), $c );
			} elseif ( ! $error ) {
				$error = isset( $c['bind'] ) ? unbind( $e, (string) $c['bind'], $t, $all ) : false;
				foreach ( array( 'image' => 'put_picture', 'html' => 'put_words', 'link' => 'put_link' ) as $what => $f ) {
					if ( ! $error && isset( $c[ $what ] ) ) {
						$error = ( __NAMESPACE__ . '\\' . $f )( ...array( &$e, $c[ $what ] ) );
					}
				}
				if ( ! $error && isset( $c['repeat'] ) ) {
					$error = true;
				}
				if ( ! $error && isset( $c['style'] ) ) {
					$error = put_style( $e, $c );
				}
			}
			// Elementor has the last word on each element that changes: here, not once it is on the site.
			if ( ! $error ) {
				try {
					$one = $e;
					unset( $one['_at'] );
					$one['elements'] = array();
					Plugin::$instance->elements_manager->create_element_instance( $one )->get_data_for_save();
				} catch ( \Exception $x ) {
					$error = Content\no( 'value', 'Elementor refuses this: ' . $x->getMessage() );
				}
			}
			unset( $e, $list );
		}
		if ( $error ) {
			return is_wp_error( $error ) ? $error : Blocks\missing( $c['at'] );
		}
	}
	return unplaced( $in );
}

// ---- What the whole site shares: its classes, and the colours and fonts it names.

/** The fields the styles of the site have for it, one for each class and each name. */
function site_fields() {
	$out = array();
	if ( ! here() ) {
		return $out;
	}
	if ( current_user_can( 'elementor_global_classes_update_class' ) ) {
		foreach ( classes()['items'] as $id => $item ) {
			$out[ CLASSES . $id ] = array( $item['label'], 'builder', $item );
		}
	}
	if ( current_user_can( 'manage_options' ) ) {
		foreach ( names() as $id => $v ) {
			$out[ NAMES . $id ] = array( $v['label'], 'global-color-variable' === $v['type'] ? 'color' : 'text', (string) $v['value'] );
		}
	}
	return $out;
}
/** What these looks and colours come to, by the name of their field; those that are not for Elementor are left. */
function everywhere( $now, &$looks, &$colors ) {
	$out = array();
	foreach ( $looks as $i => $c ) {
		if ( 0 === strpos( (string) $c['what'], 'class:' ) ) {
			$name = CLASSES . substr( $c['what'], 6 );
			$old  = $out[ $name ] ?? $now[ $name ] ?? null;
			if ( ! $old ) {
				return Content\no( 'value', 'This class is not one you can change on this site.' );
			}
			$new = restyled( $old, $c );
			if ( is_wp_error( $new ) ) {
				return $new;
			}
			$out[ $name ] = $new;
			unset( $looks[ $i ] );
		}
	}
	foreach ( $colors as $slug => $v ) {
		if ( 0 === strpos( (string) $slug, NAMES ) ) {
			if ( ! isset( $now[ $slug ] ) ) {
				return Content\no( 'value', "This site has no color called $slug." );
			}
			$out[ $slug ] = $v;
			unset( $colors[ $slug ] );
		}
	}
	return $out;
}
function write_site( $values ) {
	unset( $values['look'] );
	if ( ! $values ) {
		return true;
	}
	if ( ! here() ) {
		return Content\no( 'place', 'Elementor is off on this site: turn it on again first.' );
	}
	$all  = classes();
	$new  = $all;
	$name = array();
	foreach ( $values as $field => $v ) {
		if ( 0 === strpos( $field, CLASSES ) ) {
			$new['items'][ substr( $field, strlen( CLASSES ) ) ] = $v;
		} elseif ( 0 === strpos( $field, NAMES ) ) {
			$name[ substr( $field, strlen( NAMES ) ) ] = $v;
		}
	}
	try {
		if ( $new !== $all ) {
			$good = Global_Classes_Parser::make()->parse( $new );
			if ( ! $good->is_valid() ) {
				return Content\no( 'value', 'Elementor refuses this look: ' . $good->errors()->to_string() );
			}
			$good = $good->unwrap();
			Global_Classes_Repository::make()->put( $good['items'], $good['order'] );
		}
		foreach ( $name as $id => $v ) {
			service()->update( $id, array( 'value' => $v ) );
		}
		if ( $name ) {
			Plugin::$instance->files_manager->clear_cache();
		}
	} catch ( \Exception $e ) {
		return Content\no( 'value', 'Elementor refuses this: ' . $e->getMessage() );
	}
	return true;
}
/** The colours or the fonts it names, as `site` gives those of WordPress. */
function tokens( $type ) {
	$out = array();
	foreach ( here() ? names( $type ) : array() as $id => $v ) {
		$out[] = array( 'name' => $v['label'], 'slug' => NAMES . $id, 'color' === $type ? 'color' : 'fontFamily' => (string) $v['value'], 'used' => "var(--{$v['label']})" );
	}
	return $out;
}

/** Templates and components are pages too, that others show. A component is changed where Elementor lets one do it. */
function may( $type ) {
	return here() && ( 'elementor_library' === $type || 'elementor_component' === $type && class_exists( Components_Access_Controller::class ) && Components_Access_Controller::can_edit() && current_user_can( 'manage_options' ) );
}
/** How many pages show a component; null for a template: it is where its conditions say. */
function touches( $id, $type ) {
	global $wpdb;
	if ( 'elementor_component' !== $type ) {
		return null;
	}
	return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(DISTINCT p.ID) FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = %s AND p.post_status = 'publish' AND m.meta_value LIKE %s", DATA, '%"component_id":{"$$type":"number","value":' . (int) $id . '}%' ) ); // phpcs:ignore WordPress.DB
}

/** A page made here is one of Elementor from its first day, as wide as the screen. */
function begun( $id ) {
	$d = here() ? document( $id ) : null;
	if ( ! $d ) {
		return Content\no( 'type', 'Elementor 4 is not on this site.' );
	}
	$d->set_is_built_with_elementor( true );
	// Its own template has no top and no foot in a theme made of blocks.
	if ( wp_is_block_theme() ) {
		Content\blank( $id );
	} else {
		update_post_meta( $id, '_wp_page_template', 'elementor_header_footer' );
	}
	return write( $id, array() );
}
add_filter( 'kalka_builders', static function ( $all ) {
	$all['elementor'] = array(
		'has'        => __NAMESPACE__ . '\\has',
		'read'       => __NAMESPACE__ . '\\read',
		'write'      => __NAMESPACE__ . '\\write',
		'pieces'     => __NAMESPACE__ . '\\pieces',
		'outline'    => __NAMESPACE__ . '\\outline',
		'changed'    => __NAMESPACE__ . '\\changed',
		'properties' => __NAMESPACE__ . '\\properties',
	);
	return $all;
} );

// ---- The preview: what waits, without a file of it on the site.

/** What the styles of the page are asked for, instead of the files Elementor would write them to. */
function sheets( $ids ) {
	$all = new class() extends Atomic_Styles_Manager {
		public $sheets = array();
		public function register( array $path, callable $get_style_defs ) {
			$this->sheets[ implode( '-', $path ) ] = $get_style_defs;
		}
	};
	Waiting::$styles = true;
	do_action( 'elementor/atomic-widgets/styles/register', $all, $ids ); // phpcs:ignore WordPress.NamingConventions -- asked of Elementor.
	$points = Plugin::$instance->breakpoints->get_breakpoints_config();
	$order  = array_merge( array( 'desktop' ), array_reverse( array_keys( Plugin::$instance->breakpoints->get_breakpoints() ) ) );
	$out    = array_fill_keys( $order, '' );
	$fonts  = array();
	$styles = array_map( static function ( $get ) {
		return $get();
	}, $all->sheets );
	Waiting::$styles = false;
	foreach ( $order as $point ) {
		foreach ( $styles as $sheet ) {
			$some = array();
			foreach ( $sheet as $s ) {
				$s['variants'] = array_filter( $s['variants'] ?? array(), static function ( $v ) use ( $point ) {
					return ( $v['meta']['breakpoint'] ?? 'desktop' ) === $point;
				} );
				$some[]        = $s;
			}
			$out[ $point ] .= Styles_Renderer::make( $points )->on_prop_transform( static function ( $name, $v ) use ( &$fonts ) {
				if ( 'font-family' === $name ) {
					$fonts[ $v ] = true;
				}
			} )->render( $some );
		}
	}
	foreach ( array_keys( $fonts ) as $font ) {
		Plugin::instance()->frontend->enqueue_font( $font );
	}
	return implode( '', $out );
}
final class Waiting {
	public static $styles = false;
	/** The pages whose styles this one shows. */
	public static $pages = array();
	/** The components on the page: the name Elementor draws them under => where they are, and what is said in their place. */
	public static $made = array();
}
/** The way to each element, by its id. */
function ways( $elements, $before = '' ) {
	$out = array();
	foreach ( $elements as $e ) {
		$at               = $before . $e['id'];
		$out[ $e['id'] ] = array( $at, $e );
		$out             += ways( $e['elements'] ?? array(), "$at." );
	}
	return $out;
}
/** The component being drawn, by the name it has in the page. */
function drawn() {
	return class_exists( Component_Instance::class ) ? (string) ( Render_Context::get( Component_Instance::class )['instance_id'] ?? '' ) : '';
}
function marked( $html, $ref, $elements ) {
	$ways = ways( $elements );
	$in   = 'elementor_component' === get_post_type( (int) $ref ) ? Waiting::$made[ drawn() ] ?? null : null;
	$p    = new \WP_HTML_Tag_Processor( $html );
	while ( $p->next_tag() ) {
		$id = $p->get_attribute( 'data-interaction-id' ) ?? $p->get_attribute( 'data-id' );
		if ( ! is_string( $id ) || ! isset( $ways[ $id ] ) || null !== $p->get_attribute( 'data-kalka-from' ) ) {
			continue;
		}
		list( $at, $e ) = $ways[ $id ];
		$from           = "$ref@$at";
		$name           = is_new( $e ) ? words_of( $e ) ?? 'image' : '';
		$own            = $e['settings'][ $name ] ?? null;
		$key            = 'overridable' === ( $own['$$type'] ?? '' ) ? $own['value']['override_key'] : null;
		// What this page says in the place of the component is in the page.
		if ( $in && null !== $key && in_array( $key, $in[1], true ) ) {
			$from = $in[0] . '|' . rawurlencode( $key );
		}
		$p->set_attribute( 'data-kalka-from', $from );
		$field = is_new( $e ) ? shows( $e ) : null;
		if ( $field && get_the_ID() ) {
			$p->set_attribute( 'data-kalka-field', get_the_ID() . "#$field" );
		}
	}
	return $p->get_updated_html();
}
add_action( 'kalka_preview', static function () {
	if ( ! here() ) {
		return;
	}
	add_filter( 'pre_option_elementor_element_cache_ttl', static function () {
		return 'disable';
	} );
	$data = static function ( $elements, $id ) {
		return Changes\Off::$on ? $elements : Preview\news( (string) $id )['elementor'] ?? $elements;
	};
	add_filter( 'elementor/frontend/builder_content_data', static function ( $elements, $id ) use ( $data ) {
		$elements = $data( $elements, $id );
		$in       = 'elementor_component' === get_post_type( $id ) ? drawn() : '';
		$look     = static function ( $all, $way, $before ) use ( &$look, $id, $in ) {
			foreach ( $all as $e ) {
				$to = array_merge( $way, array( $e['id'] ) );
				if ( 'e-component' === kind( $e ) ) {
					$name                   = '' === $in ? $e['id'] : Format_Component_Elements_Id::hash_string( implode( '_', $to ), 7 );
					Waiting::$made[ $name ] = array( "$id@$before{$e['id']}", array_map( static function ( $g ) {
						return $g['value']['override_key'] ?? '';
					}, given( $e ) ) );
				}
				$look( $e['elements'] ?? array(), $to, "$before{$e['id']}." );
			}
		};
		$look( $elements, array( $in ), '' );
		return $elements;
	}, 5, 2 );
	if ( Preview\marks() ) {
		add_filter( 'elementor/frontend/the_content', static function ( $html ) use ( $data ) {
			$d = Plugin::$instance->documents->get_current();
			if ( ! $d ) {
				return $html;
			}
			$id = $d->get_main_id();
			return marked( $html, (string) $id, $data( $d->get_elements_data(), $id ) );
		}, 5 );
	}
	// While styles are asked for, the site answers with what waits.
	add_filter( 'get_post_metadata', static function ( $v, $id, $key ) use ( $data ) {
		if ( ! Waiting::$styles || Changes\Off::$on || ! in_array( $key, array( DATA, '_elementor_global_classes' ), true ) ) {
			return $v;
		}
		if ( DATA === $key ) {
			$new = Preview\news( (string) $id )['elementor'] ?? null;
			return null === $new ? $v : array( wp_json_encode( $new ) );
		}
		$new = array();
		foreach ( Preview\news( 'styles' ) as $field => $one ) {
			if ( 0 === strpos( $field, CLASSES ) ) {
				$new[ substr( $field, strlen( CLASSES ) ) ] = $one;
			}
		}
		if ( ! $new ) {
			return $v;
		}
		Waiting::$styles = false;
		$all             = json_decode( get_post_meta( $id, $key, true ), true );
		Waiting::$styles = true;
		$all['items']    = array_merge( $all['items'] ?? array(), $new );
		return array( wp_json_encode( $all ) );
	}, 6, 3 );
	add_action( 'elementor/post/render', static function ( $id ) {
		Waiting::$pages[] = $id;
	} );
	// Elementor keeps the styles of a page in files that all visitors get: what waits is never written there.
	add_action( 'wp', static function () {
		global $wp_filter;
		$hook = 'elementor/frontend/after_enqueue_post_styles';
		foreach ( $wp_filter[ $hook ]->callbacks ?? array() as $rank => $some ) {
			foreach ( $some as $one ) {
				if ( $one['function'] instanceof \Closure && ( new \ReflectionFunction( $one['function'] ) )->getClosureThis() instanceof Atomic_Styles_Manager ) {
					remove_action( $hook, $one['function'], $rank );
				}
			}
		}
		add_action( 'wp_print_footer_scripts', static function () {
			$css   = Waiting::$pages ? sheets( array_values( array_unique( Waiting::$pages ) ) ) : '';
			$names = '';
			$known = names();
			foreach ( Preview\news( 'styles' ) as $field => $v ) {
				$id = substr( $field, strlen( NAMES ) );
				if ( 0 === strpos( $field, NAMES ) && isset( $known[ $id ] ) ) {
					$names .= "--{$known[ $id ]['label']}:$v;";
				}
			}
			$css .= $names ? ":root{{$names}}" : '';
			// phpcs:ignore WordPress.Security.EscapeOutput -- styles, which nothing can leave without a <.
			echo '<style id="kalka-elementor">' . str_replace( '<', '', $css ) . '</style>';
		}, 5 );
	}, 99 );
} );
