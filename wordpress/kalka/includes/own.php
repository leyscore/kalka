<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * The fields a site added to its contents: those of Advanced Custom Fields, and those WordPress is told of. One this
 * cannot write is given all the same, with what it holds and `fixed`: a person sees it is there, and that it stays.
 */

namespace Kalka\Own;

use Kalka\Content;

defined( 'ABSPATH' ) || exit;

/** The kinds of Advanced Custom Fields, and ours. Any other is only shown. */
const ACF = array(
	'text'             => 'text',
	'textarea'         => 'text',
	'wysiwyg'          => 'rich',
	'number'           => 'number',
	'range'            => 'number',
	'email'            => 'text',
	'url'              => 'link',
	'oembed'           => 'link',
	'link'             => 'link',
	'image'            => 'image',
	'gallery'          => 'pictures',
	'select'           => 'choice',
	'radio'            => 'choice',
	'button_group'     => 'choice',
	'checkbox'         => 'several',
	'true_false'       => 'yes',
	'date_picker'      => 'date',
	'date_time_picker' => 'moment',
	'color_picker'     => 'color',
	'relationship'     => 'posts',
	'post_object'      => 'posts',
);
/** What only lays out the form, and what is nobody's to read. */
const SILENT = array( 'message', 'tab', 'accordion', 'separator', 'output', 'password' );

function fields( $t ) {
	$out = array();
	$id  = $t->post->ID;
	if ( function_exists( 'acf_get_field_groups' ) ) {
		foreach ( acf_get_field_groups( array( 'post_id' => $id ) ) as $group ) {
			foreach ( (array) acf_get_fields( $group ) as $f ) {
				$out += of_acf( $f, get_field( $f['key'], $id, false ) );
			}
		}
	}
	$kinds = array( 'string' => 'text', 'integer' => 'number', 'number' => 'number', 'boolean' => 'yes' );
	foreach ( get_registered_meta_keys( 'post', $t->type ) + get_registered_meta_keys( 'post', '' ) as $key => $m ) {
		// A key that starts with `_` is for the plugin that keeps it, such as the whole of a page made with Elementor:
		// written by hand, it breaks the page. With a name for people, it is theirs too.
		$private = is_protected_meta( $key, 'post' ) && empty( $m['label'] );
		if ( ! $private && ! empty( $m['show_in_rest'] ) && ! empty( $m['single'] ) && isset( $kinds[ $m['type'] ] ) && current_user_can( 'edit_post_meta', $id, $key ) && 'footnotes' !== $key ) {
			$out[ "meta:$key" ] = array( ! empty( $m['label'] ) ? $m['label'] : $key, $kinds[ $m['type'] ], get_post_meta( $id, $key, true ), null, array( 'binds' => ! is_protected_meta( $key, 'post' ) ) );
		}
	}
	return $out;
}
/** A field of Advanced Custom Fields; the fields of a group are each their own. */
function of_acf( $f, $v, $in = '', $before = '' ) {
	if ( in_array( $f['type'], SILENT, true ) ) {
		return array();
	}
	$label = $before . $f['label'];
	if ( 'group' === $f['type'] && '' === $in ) {
		$out = array();
		foreach ( (array) ( $f['sub_fields'] ?? array() ) as $sub ) {
			$out += of_acf( $sub, is_array( $v ) ? $v[ $sub['key'] ] ?? null : null, $f['key'] . '/', "$label, " );
		}
		return $out;
	}
	$kind = ACF[ $f['type'] ] ?? 'other';
	if ( 'choice' === $kind && ! empty( $f['multiple'] ) ) {
		$kind = 'several';
	}
	$more = array_filter( array(
		'needed' => ! empty( $f['required'] ),
		'fixed'  => 'other' === $kind || ! empty( $f['readonly'] ) || ! empty( $f['disabled'] ),
		'binds'  => '' === $in && ! in_array( $kind, array( 'other', 'pictures', 'posts', 'several', 'yes' ), true ) && ( ! isset( $f['allow_in_bindings'] ) || $f['allow_in_bindings'] ),
		'min'    => 'number' === $kind && is_numeric( $f['min'] ?? '' ) ? $f['min'] + 0 : null,
		'max'    => 'number' === $kind && is_numeric( $f['max'] ?? '' ) ? $f['max'] + 0 : null,
		'most'   => 'posts' === $kind && 'post_object' === $f['type'] && empty( $f['multiple'] ) ? 1 : ( in_array( $kind, array( 'posts', 'pictures' ), true ) ? (int) ( $f['max'] ?? 0 ) : ( 'text' === $kind ? (int) ( $f['maxlength'] ?? 0 ) : 0 ) ),
		'from'   => 'posts' === $kind ? array_values( array_filter( (array) ( $f['post_type'] ?? array() ) ) ) : array(),
	), static function ( $x ) {
		return null !== $x && false !== $x && 0 !== $x && array() !== $x;
	} );
	return array( "acf:$in{$f['key']}" => array( $label, $kind, of_kind( $kind, $f['type'], $v ), 'choice' === $kind || 'several' === $kind ? (array) $f['choices'] : null, $more ) );
}
function of_kind( $kind, $type, $v ) {
	switch ( $kind ) {
		case 'image':
			return (int) ( is_scalar( $v ) ? $v : 0 );
		case 'yes':
			return (bool) $v;
		case 'pictures':
		case 'posts':
			return array_values( array_filter( array_map( 'intval', (array) $v ) ) );
		case 'several':
			return array_values( array_filter( array_map( 'strval', array_filter( (array) $v, 'is_scalar' ) ), 'strlen' ) );
		case 'link':
			return (string) ( is_array( $v ) ? $v['url'] ?? '' : $v );
		case 'other':
			return told( $type, $v );
	}
	return is_scalar( $v ) ? (string) $v : '';
}
/** What a field that is only shown holds, in words. */
function told( $type, $v ) {
	if ( is_array( $v ) ) {
		$all = array_filter( array_map( static function ( $x ) use ( $type ) {
			return told( is_array( $x ) || ! in_array( $type, array( 'taxonomy', 'user', 'page_link' ), true ) ? '' : $type, $x );
		}, $v ), 'strlen' );
		// The rows of a repeated group, one a line.
		return implode( is_array( reset( $v ) ) ? "\n" : ', ', $all );
	}
	if ( ! is_scalar( $v ) || '' === (string) $v || false === $v ) {
		return '';
	}
	if ( 'file' === $type ) {
		return basename( (string) wp_get_attachment_url( (int) $v ) );
	}
	if ( 'taxonomy' === $type ) {
		$term = get_term( (int) $v );
		return $term instanceof \WP_Term ? $term->name : '';
	}
	if ( 'user' === $type ) {
		$who = get_userdata( (int) $v );
		return $who ? $who->display_name : '';
	}
	return 'page_link' === $type && is_numeric( $v ) ? get_the_title( (int) $v ) : wp_strip_all_tags( (string) $v );
}
/** A value as Advanced Custom Fields keeps it: a link there also has words, which stay. */
function kept( $f, $v, $old ) {
	if ( 'link' === $f['type'] ) {
		return '' === $v ? '' : array( 'url' => $v ) + ( is_array( $old ) ? $old : array() ) + array( 'title' => '', 'target' => '' );
	}
	return 'post_object' === $f['type'] && empty( $f['multiple'] ) ? ( $v[0] ?? '' ) : $v;
}
function write( $id, $name, $v ) {
	list( $key, $sub ) = array_pad( explode( '/', substr( $name, 4 ), 2 ), 2, null );
	$f   = acf_get_field( $sub ?? $key );
	$old = get_field( $key, $id, false );
	if ( null === $sub ) {
		return update_field( $key, kept( $f, $v, $old ), $id );
	}
	// The other fields of the group stay as they are.
	return update_field( $key, array( $sub => kept( $f, $v, is_array( $old ) ? $old[ $sub ] ?? null : null ) ), $id );
}
/** What waits for a field, as it is read while a page is drawn. */
function waiting( $news, $v, $f ) {
	foreach ( $news as $name => $new ) {
		if ( 0 === strpos( $name, 'acf:' ) && ( "acf:{$f['key']}" === $name || substr( $name, -1 - strlen( $f['key'] ) ) === "/{$f['key']}" ) ) {
			return kept( $f, $new, $v );
		}
	}
	return $v;
}
/** What `$do` answers while the page is as it will be: with `$news`, not with what the site still has. */
function told_of( $t, $news, $do ) {
	$id   = $t->post->ID;
	$meta = static function ( $v, $of, $key ) use ( $id, $news ) {
		return (int) $of === $id && is_string( $key ) && array_key_exists( "meta:$key", $news ) ? array( $news[ "meta:$key" ] ) : $v;
	};
	$own  = static function ( $v, $of, $f ) use ( $id, $news ) {
		return (int) $of === $id ? waiting( $news, $v, $f ) : $v;
	};
	add_filter( 'get_post_metadata', $meta, 5, 3 );
	add_filter( 'acf/load_value', $own, 5, 3 );
	$forget = static function () {
		// Advanced Custom Fields keeps what it read once.
		if ( function_exists( 'acf_get_store' ) ) {
			acf_get_store( 'values' )->reset();
		}
	};
	$forget();
	$had             = $GLOBALS['post'] ?? null;
	$GLOBALS['post'] = $t->post; // phpcs:ignore WordPress.WP.GlobalVariablesOverride
	$v               = $do();
	$GLOBALS['post'] = $had; // phpcs:ignore WordPress.WP.GlobalVariablesOverride
	remove_filter( 'get_post_metadata', $meta, 5 );
	remove_filter( 'acf/load_value', $own, 5 );
	$forget();
	return $v;
}
/** How a block says it shows this field (Block Bindings), or null when it cannot. */
function binding( $name, $t, $listed = false ) {
	if ( 0 === strpos( $name, 'acf:' ) && function_exists( 'acf_get_field' ) ) {
		$key  = substr( $name, 4 );
		$f    = strpos( $key, '/' ) ? null : acf_get_field( $key );
		$more = $f ? of_acf( $f, null )[ $name ][4] ?? array() : array();
		return empty( $more['binds'] ) ? null : array( 'source' => 'acf/field', 'args' => array( 'key' => $key ) );
	}
	if ( 0 === strpos( $name, 'meta:' ) ) {
		$key   = substr( $name, 5 );
		// A page may hold a list of other contents: what is in it speaks of them.
		$types = $t->template || $listed ? array_merge( array( '' ), get_post_types() ) : array( '', $t->type );
		foreach ( $types as $type ) {
			$m = get_registered_meta_keys( 'post', $type )[ $key ] ?? null;
			if ( $m && ! empty( $m['show_in_rest'] ) && ! is_protected_meta( $key, 'post' ) ) {
				return array( 'source' => 'core/post-meta', 'args' => array( 'key' => $key ) );
			}
		}
	}
	return null;
}

/** The language of a content or of a category, by its own name; '' when the site has only one. */
function language( $id, $term = false ) {
	$f = $term ? 'pll_get_term_language' : 'pll_get_post_language';
	return function_exists( $f ) ? (string) $f( $id, 'name' ) : '';
}
/** The same content in other languages, when the site keeps them with Polylang. */
function languages( $t ) {
	if ( ! $t->post || ! function_exists( 'pll_get_post_language' ) || ! function_exists( 'pll_get_post_translations' ) ) {
		return array();
	}
	$own = pll_get_post_language( $t->post->ID, 'name' );
	if ( ! $own ) {
		return array();
	}
	$all = array();
	foreach ( pll_get_post_translations( $t->post->ID ) as $id ) {
		$other = (int) $id === $t->post->ID ? null : Content\target( $id );
		if ( $other && ! is_wp_error( $other ) ) {
			$all[] = array( 'id' => (string) $id, 'language' => (string) pll_get_post_language( $id, 'name' ), 'title' => Content\name( $other ) );
		}
	}
	return array( 'language' => $own, 'translations' => $all );
}
