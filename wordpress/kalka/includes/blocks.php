<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * The words and the pictures of a page, each one by its place, and putting others there. A block keeps everything
 * else: its colours, its size, its link.
 */

namespace Kalka\Blocks;

use Kalka\Changes;
use Kalka\Content;
use Kalka\Own;
use Kalka\Style;

defined( 'ABSPATH' ) || exit;

/** The blocks whose words are between the first of these tags and its end. */
const WORDS = array(
	'core/paragraph'     => 'p',
	'core/heading'       => 'h[1-6]',
	'core/list-item'     => 'li',
	'core/button'        => 'a|button',
	'core/verse'         => 'pre',
	'core/preformatted'  => 'pre',
	'core/code'          => 'code',
	'core/pullquote'     => 'p',
	'core/details'       => 'summary',
);
/** Those that show a picture, and the names their attributes have for its address. */
const PICTURES = array(
	'core/image'      => 'url',
	'core/cover'      => 'url',
	'core/media-text' => 'mediaUrl',
);
/** Those whose words are in their settings, not in their markup. */
const LABELS = array( 'core/navigation-link', 'core/navigation-submenu', 'core/home-link' );
const TAG = '(?:[^>"\']|"[^"]*"|\'[^\']*\')*';

/** Splits the markup of a block around its words: before, the words, after. */
function parted( $block ) {
	$tag  = WORDS[ $block['blockName'] ?? '' ] ?? null;
	$html = $block['innerContent'][0] ?? null;
	if ( ! $tag || ! is_string( $html ) || ! preg_match( '~<(' . $tag . ')\b' . TAG . '>~i', $html, $m, PREG_OFFSET_CAPTURE ) ) {
		return null;
	}
	$from = $m[0][1] + strlen( $m[0][0] );
	$end  = strripos( $html, '</' . $m[1][0] );
	// The pieces of an item that holds another list end in the next piece.
	if ( false === $end ) {
		$end = strlen( $html );
	}
	return $end < $from ? null : array( substr( $html, 0, $from ), substr( $html, $from, $end - $from ), substr( $html, $end ) );
}

/** The first picture in the markup of a block: its address and its words for those who do not see it. */
function picture( $block ) {
	if ( ! isset( PICTURES[ $block['blockName'] ?? '' ] ) ) {
		return null;
	}
	$p = new \WP_HTML_Tag_Processor( $block['innerHTML'] );
	if ( ! $p->next_tag( 'img' ) ) {
		return null;
	}
	return array( 'url' => (string) $p->get_attribute( 'src' ), 'alt' => (string) $p->get_attribute( 'alt' ), 'id' => (int) ( $block['attrs']['id'] ?? $block['attrs']['mediaId'] ?? 0 ) );
}

function is_blocks( $content ) {
	return has_blocks( $content );
}
/**
 * The blocks of a content, with those of the theme's patterns in place of their names: templates of today are mostly
 * made of names of patterns, where there is nothing to change. The editor of WordPress does the same as it opens one.
 */
function parsed( $content ) {
	return opened( parse_blocks( $content ) );
}
function opened( $blocks, $inside = array() ) {
	$out = array();
	foreach ( $blocks as $b ) {
		$slug = 'core/pattern' === $b['blockName'] ? (string) ( $b['attrs']['slug'] ?? '' ) : '';
		if ( '' !== $slug && ! in_array( $slug, $inside, true ) ) {
			$all     = \WP_Block_Patterns_Registry::get_instance();
			$pattern = $all->is_registered( $slug ) ? $all->get_registered( $slug ) : null;
			if ( $pattern && ! empty( $pattern['content'] ) ) {
				array_push( $out, ...opened( parse_blocks( trim( $pattern['content'] ) ), array_merge( $inside, array( $slug ) ) ) );
				continue;
			}
		}
		if ( $b['innerBlocks'] ) {
			$in    = array();
			$parts = array();
			$next  = 0;
			foreach ( $b['innerContent'] as $part ) {
				if ( null !== $part ) {
					$parts[] = $part;
					continue;
				}
				foreach ( opened( array( $b['innerBlocks'][ $next++ ] ), $inside ) as $x ) {
					// What is between two blocks belongs to the one that holds them.
					$parts[] = null === $x['blockName'] ? $x['innerHTML'] : null;
					if ( null !== $x['blockName'] ) {
						$in[] = $x;
					}
				}
			}
			$b['innerBlocks']  = $in;
			$b['innerContent'] = $parts;
		}
		$out[] = $b;
	}
	return $out;
}

/**
 * The attributes of a block that WordPress fills from elsewhere (Block Bindings): what is written in the block does not
 * show, and is changed at its source. The parts a pattern lets each page fill keep their first words in the pattern.
 *
 * @return array attribute => the name `fields` gives it, or '' for a source this cannot write.
 */
function bound( $b ) {
	$out = array();
	foreach ( (array) ( $b['attrs']['metadata']['bindings'] ?? array() ) as $name => $from ) {
		$source = $from['source'] ?? '';
		if ( 'core/pattern-overrides' === $source ) {
			continue;
		}
		$key          = (string) ( $from['args']['key'] ?? '' );
		$out[ $name ] = '';
		if ( 'core/post-meta' === $source ) {
			$out[ $name ] = "meta:$key";
		} elseif ( 'acf/field' === $source && function_exists( 'acf_get_field' ) ) {
			$f            = acf_get_field( $key );
			$out[ $name ] = $f ? 'acf:' . $f['key'] : '';
		}
	}
	return $out;
}
/** What each of these can show of a field. */
const BINDS = array( 'core/paragraph' => 'content', 'core/heading' => 'content', 'core/button' => 'text', 'core/image' => 'url' );
/**
 * Makes a block show a field, or no longer: it then keeps the words visitors read there now. In a template they
 * differ from one page to the next, and the block goes back to those it was written with.
 */
function bind( &$b, $field, $t, $all, $listed = false ) {
	$name = BINDS[ $b['blockName'] ] ?? null;
	if ( ! $name ) {
		return true;
	}
	if ( '' !== $field ) {
		$to = Own\binding( $field, $t, $listed );
		if ( ! $to || ( 'url' === $name ) !== is_picture( $field, $t ) ) {
			return Content\no( 'value', "WordPress cannot show the field $field there." );
		}
		$b['attrs']['metadata']['bindings'][ $name ] = $to;
		return false;
	}
	$was = $b['attrs']['metadata']['bindings'][ $name ] ?? null;
	if ( ! $was ) {
		return true;
	}
	$now    = null;
	$source = get_block_bindings_source( $was['source'] ?? '' );
	if ( $source && $t && $t->post && ! $t->template ) {
		$now = Own\told_of( $t, $all, static function () use ( $b, $t, $source, $was, $name ) {
			$at    = array( 'postId' => $t->post->ID, 'postType' => $t->type );
			$block = new \WP_Block( $b, $at );
			// WordPress hands these to the block only while it draws it.
			$block->context += $at;
			return $source->get_value( (array) ( $was['args'] ?? array() ), $block, $name );
		} );
	}
	unset( $b['attrs']['metadata']['bindings'][ $name ] );
	if ( empty( $b['attrs']['metadata']['bindings'] ) ) {
		unset( $b['attrs']['metadata']['bindings'] );
	}
	if ( empty( $b['attrs']['metadata'] ) ) {
		unset( $b['attrs']['metadata'] );
	}
	if ( ! is_scalar( $now ) || '' === (string) $now ) {
		return false;
	}
	if ( 'url' !== $name ) {
		return put_words( $b, (string) $now );
	}
	$id = attachment_url_to_postid( (string) $now );
	return $id ? put_picture( $b, array( 'id' => $id ) ) : false;
}
function is_picture( $field, $t ) {
	return $t && $t->post && ! $t->template ? 'image' === ( Content\fields( $t )[ $field ][1] ?? '' ) : 0 === strpos( $field, 'acf:' ) && 'image' === ( acf_get_field( substr( $field, 4 ) )['type'] ?? '' );
}
/** The blocks that show a field of the content they are about, and which. */
const FIELDS = array(
	'core/post-title'                   => 'title',
	'core/post-excerpt'                 => 'excerpt',
	'core/post-content'                 => 'content',
	'core/post-featured-image'          => 'picture',
	'woocommerce/product-price'         => 'regular_price',
	'woocommerce/product-image'         => 'picture',
	'woocommerce/product-image-gallery' => 'picture',
	'woocommerce/product-summary'       => 'excerpt',
	'woocommerce/product-sku'           => 'sku',
	'woocommerce/product-stock-indicator' => 'stock',
);
/** The field a block shows: its words and its picture are not its own. '' when nothing here writes it. */
function shows( $b ) {
	if ( isset( FIELDS[ $b['blockName'] ] ) ) {
		return FIELDS[ $b['blockName'] ];
	}
	if ( 'core/post-terms' === $b['blockName'] ) {
		return 'terms:' . ( $b['attrs']['term'] ?? '' );
	}
	$own = bound( $b );
	return $own['content'] ?? $own['text'] ?? $own['url'] ?? $own['id'] ?? null;
}
/**
 * The blocks that draw what is inside them once for each content of a list. `page`: it is the list of the page itself,
 * whose length and order are settings of the site.
 */
const LISTS = array( 'core/query', 'woocommerce/product-collection' );
function repeats( $b ) {
	if ( ! in_array( $b['blockName'], LISTS, true ) ) {
		return null;
	}
	$q    = (array) ( $b['attrs']['query'] ?? array() );
	$only = array();
	foreach ( $q as $k => $v ) {
		// What narrows the list, as WordPress names it.
		if ( ! in_array( $k, array( 'perPage', 'pages', 'offset', 'postType', 'order', 'orderBy', 'inherit', 'isProductCollectionBlock', 'sticky' ), true ) && ! empty( $v ) || 'sticky' === $k && '' !== $v ) {
			$only[] = $k;
		}
	}
	$inner = static function ( $blocks, $name ) use ( &$inner ) {
		foreach ( $blocks as $x ) {
			if ( $name === $x['blockName'] || $inner( $x['innerBlocks'], $name ) ) {
				return true;
			}
		}
		return false;
	};
	$total = null;
	if ( 'core/query' === $b['blockName'] && empty( $q['inherit'] ) ) {
		$x     = new \WP_Block( array( 'blockName' => 'core/post-template', 'attrs' => array(), 'innerBlocks' => array(), 'innerHTML' => '', 'innerContent' => array() ), array( 'query' => $q ) );
		$found = new \WP_Query( array( 'fields' => 'ids', 'no_found_rows' => false ) + build_query_vars_from_query_block( $x, 1 ) );
		$total = (int) $found->found_posts;
	}
	return array(
		'list'  => (string) ( $q['postType'] ?? 'post' ),
		'count' => (int) ( $q['perPage'] ?? get_option( 'posts_per_page' ) ),
		'by'    => (string) ( $q['orderBy'] ?? 'date' ),
		'down'  => 'desc' === strtolower( $q['order'] ?? 'desc' ),
		'page'  => ! empty( $q['inherit'] ),
		'only'  => $only,
		'skips' => (int) ( $q['offset'] ?? 0 ),
		// How many there are to show; null when only the page knows.
		'total' => $total,
		// Whether one can go on to the next ones, and whether it says something when there is none.
		'more'  => $inner( $b['innerBlocks'], 'core/query-pagination' ),
		'none'  => $inner( $b['innerBlocks'], 'core/query-no-results' ),
	);
}
/** Another length, another order. */
function put_repeat( &$b, $to ) {
	$now = repeats( $b );
	if ( ! $now ) {
		return true;
	}
	if ( $now['page'] ) {
		return new \WP_Error( 'kalka_place', 'This list is that of the page itself: WordPress decides its length and its order.' );
	}
	$by = array( 'date', 'title', 'menu_order', 'modified', 'rand' );
	if ( 'woocommerce/product-collection' === $b['blockName'] ) {
		$by = array( 'date', 'title', 'menu_order', 'popularity', 'rating', 'price', 'sales', 'random' );
	}
	if ( isset( $to['by'] ) && ! in_array( $to['by'], $by, true ) || isset( $to['count'] ) && ( (int) $to['count'] < 1 || (int) $to['count'] > 100 ) ) {
		return new \WP_Error( 'kalka_value', 'A list has 1 to 100 entries, in the order of one of: ' . implode( ', ', $by ) . '.' );
	}
	if ( isset( $to['count'] ) ) {
		$b['attrs']['query']['perPage'] = (int) $to['count'];
	}
	if ( isset( $to['by'] ) ) {
		$b['attrs']['query']['orderBy'] = $to['by'];
	}
	if ( isset( $to['down'] ) ) {
		$b['attrs']['query']['order'] = $to['down'] ? 'desc' : 'asc';
	}
	return false;
}
/**
 * The words a page gives to the parts a synced pattern lets it fill. Their place is that of the pattern in the page,
 * and the name of the part.
 */
function own_words( $b, $at ) {
	$out = array();
	if ( 'core/block' === $b['blockName'] ) {
		foreach ( (array) ( $b['attrs']['content'] ?? array() ) as $name => $given ) {
			foreach ( array( 'content', 'text' ) as $k ) {
				if ( isset( $given[ $k ] ) && is_string( $given[ $k ] ) ) {
					$out[] = array( 'at' => "$at|" . rawurlencode( $name ), 'kind' => 'text', 'block' => 'core/block', 'html' => $given[ $k ] );
					break;
				}
			}
		}
	}
	return $out;
}
function put_own_words( &$blocks, $at, $html ) {
	list( $at, $name ) = explode( '|', $at, 2 );
	$name = rawurldecode( $name );
	$b    = &found( $blocks, $at );
	foreach ( array( 'content', 'text' ) as $k ) {
		if ( null !== $b && isset( $b['attrs']['content'][ $name ][ $k ] ) ) {
			$b['attrs']['content'][ $name ][ $k ] = inline( $html );
			return false;
		}
	}
	return true;
}
/** Which of these are filled from elsewhere. */
function elsewhere( $b, ...$names ) {
	return (bool) array_intersect_key( bound( $b ), array_flip( $names ) );
}
function filled() {
	return new \WP_Error( 'kalka_bound', 'WordPress fills this from a field: change that field instead.' );
}

/** All that can be changed one by one in a content, in the order one reads it. */
function pieces( $content ) {
	if ( ! is_blocks( $content ) ) {
		return '' === trim( $content ) ? array() : array( array( 'at' => 'all', 'kind' => 'html', 'html' => $content ) );
	}
	$out  = array();
	$walk = static function ( $blocks, $before ) use ( &$walk, &$out ) {
		foreach ( $blocks as $i => $b ) {
			$at = $before . $i;
			if ( null === $b['blockName'] ) {
				if ( '' !== trim( $b['innerHTML'] ) ) {
					$out[] = array( 'at' => $at, 'kind' => 'html', 'html' => $b['innerHTML'] );
				}
				continue;
			}
			$out   = array_merge( $out, own_words( $b, $at ) );
			$words = parted( $b );
			$link  = link( $b );
			$link  = null === $link ? array() : array( 'link' => $link );
			if ( $words && '' !== trim( $words[1] ) && ! elsewhere( $b, 'content', 'text' ) ) {
				$out[] = array( 'at' => $at, 'kind' => 'text', 'block' => $b['blockName'], 'html' => $words[1] ) + $link;
			}
			if ( in_array( $b['blockName'], LABELS, true ) && isset( $b['attrs']['label'] ) ) {
				$out[] = array( 'at' => $at, 'kind' => 'text', 'block' => $b['blockName'], 'html' => $b['attrs']['label'] ) + $link;
			}
			$pic = picture( $b );
			if ( $pic && ! elsewhere( $b, 'url', 'id' ) ) {
				$out[] = array( 'at' => $at, 'kind' => 'image', 'block' => $b['blockName'], 'image' => $pic );
			}
			if ( 'core/html' === $b['blockName'] ) {
				$out[] = array( 'at' => $at, 'kind' => 'html', 'block' => $b['blockName'], 'html' => $b['innerHTML'] );
			}
			$walk( $b['innerBlocks'], $at . '.' );
		}
	};
	$walk( parsed( $content ), '' );
	return $out;
}

/** What may be inside a paragraph or a title: a word in bold and a link, not a block. */
function inline( $html ) {
	$with = array_fill_keys( array( 'class', 'style' ), true );
	$all  = array_fill_keys( array( 'strong', 'b', 'em', 'i', 's', 'u', 'del', 'ins', 'sub', 'sup', 'kbd', 'code', 'mark', 'span', 'small', 'abbr', 'br', 'q', 'cite' ), $with );
	$all['a'] = $with + array_fill_keys( array( 'href', 'target', 'rel', 'title' ), true );
	return wp_kses( $html, $all );
}

/** Where a button or an entry of a menu leads; null for what is no link. */
function link( $b ) {
	if ( elsewhere( $b, 'url' ) ) {
		return null;
	}
	if ( in_array( $b['blockName'], LABELS, true ) ) {
		return (string) ( $b['attrs']['url'] ?? '' );
	}
	$p = 'core/button' === $b['blockName'] ? new \WP_HTML_Tag_Processor( $b['innerHTML'] ) : null;
	return $p && $p->next_tag( 'a' ) ? (string) $p->get_attribute( 'href' ) : null;
}
/** All the blocks, as a tree: what they are, and what the site forbids to do with them. */
function outline( $blocks, $before = '' ) {
	$out = array();
	foreach ( $blocks as $i => $b ) {
		if ( null === $b['blockName'] ) {
			continue;
		}
		$one  = array( 'at' => $before . $i, 'block' => $b['blockName'] );
		$name = $b['attrs']['metadata']['name'] ?? '';
		if ( is_string( $name ) && '' !== $name ) {
			$one['name'] = $name;
		}
		foreach ( array( 'move', 'remove' ) as $what ) {
			if ( ! empty( $b['attrs']['lock'][ $what ] ) ) {
				$one['locked'][] = $what;
			}
		}
		$shows = shows( $b );
		if ( null !== $shows ) {
			$one['shows'] = $shows;
		}
		$bind = BINDS[ $b['blockName'] ] ?? null;
		if ( $bind ) {
			// What it can take from a field, and whether it does.
			$one['binds'] = 'url' === $bind ? 'picture' : 'words';
			$one['bound'] = isset( $b['attrs']['metadata']['bindings'][ $bind ] );
		}
		$repeats = repeats( $b );
		if ( $repeats ) {
			$one['repeats'] = $repeats;
		}
		$in = outline( $b['innerBlocks'], $before . $i . '.' );
		if ( $in ) {
			$one['blocks'] = $in;
		}
		$out[] = $one;
	}
	return $out;
}

/** The block that was read at this place, wherever it is now. */
function &found( &$blocks, $at ) {
	$none = null;
	foreach ( $blocks as &$b ) {
		if ( ( $b['_at'] ?? null ) === $at ) {
			return $b;
		}
		// A place says the way to it, but what was moved may have it elsewhere.
		$in = &found( $b['innerBlocks'], $at );
		if ( null !== $in ) {
			return $in;
		}
		unset( $in );
	}
	return $none;
}
/** Whether the block of this place is in a list of contents: what it shows is then of each of them. */
function in_list( $blocks, $at ) {
	foreach ( $blocks as $b ) {
		if ( 'core/post-template' === $b['blockName'] ? null !== found( $b['innerBlocks'], $at ) : in_list( $b['innerBlocks'], $at ) ) {
			return true;
		}
	}
	return false;
}
/** Each block remembers its place: it stays true while others come and go. */
function placed( $blocks, $before = '' ) {
	foreach ( $blocks as $i => &$b ) {
		$b['_at']         = $before . $i;
		$b['innerBlocks'] = placed( $b['innerBlocks'], $before . $i . '.' );
	}
	return $blocks;
}
/** The block that holds this one, its number there; null for the page itself. */
function &holder( &$blocks, $at, &$number ) {
	$none = null;
	foreach ( $blocks as &$b ) {
		foreach ( $b['innerBlocks'] as $i => $x ) {
			if ( ( $x['_at'] ?? null ) === $at ) {
				$number = $i;
				return $b;
			}
		}
		$in = &holder( $b['innerBlocks'], $at, $number );
		if ( null !== $in ) {
			return $in;
		}
		unset( $in );
	}
	return $none;
}
function number( $blocks, $at ) {
	foreach ( $blocks as $i => $b ) {
		if ( ( $b['_at'] ?? null ) === $at ) {
			return $i;
		}
	}
	return 0;
}
/** Puts blocks at a number of a list, or takes one from there, with the markup around that goes with it. */
function put_in( &$blocks, $at, $side, $new ) {
	$b = &holder( $blocks, $at, $n );
	if ( null === $b ) {
		$n = number( $blocks, $at );
		array_splice( $blocks, $n + ( 'after' === $side ? 1 : 0 ), 0, $new );
		return;
	}
	$to = $n + ( 'after' === $side ? 1 : 0 );
	array_splice( $b['innerBlocks'], $to, 0, $new );
	hole( $b, $n, 'after' === $side ? 1 : 0, count( $new ) );
}
/** Makes room in the markup of a block for others, next to the hole of its nth one. */
function hole( &$b, $n, $after, $count ) {
	foreach ( $b['innerContent'] as $i => $x ) {
		if ( ! is_string( $x ) && 0 === $n-- ) {
			array_splice( $b['innerContent'], $i + $after, 0, array_fill( 0, $count, null ) );
			return;
		}
	}
}
function take( &$blocks, $at ) {
	$b = &holder( $blocks, $at, $n );
	if ( null === $b ) {
		$n   = number( $blocks, $at );
		$out = array_splice( $blocks, $n, 1 );
		// Not two empty lines where there was a block.
		if ( isset( $blocks[ $n ] ) && null === $blocks[ $n ]['blockName'] && '' === trim( $blocks[ $n ]['innerHTML'] ) ) {
			array_splice( $blocks, $n, 1 );
		}
		return $out;
	}
	$out = array_splice( $b['innerBlocks'], $n, 1 );
	foreach ( $b['innerContent'] as $i => $x ) {
		if ( ! is_string( $x ) && 0 === $n-- ) {
			$next = $b['innerContent'][ $i + 1 ] ?? null;
			$last = ! in_array( null, array_slice( $b['innerContent'], $i + 1 ), true );
			array_splice( $b['innerContent'], $i, ! $last && is_string( $next ) && '' === trim( $next ) ? 2 : 1 );
			break;
		}
	}
	return $out;
}
function unplaced( $blocks ) {
	foreach ( $blocks as &$b ) {
		unset( $b['_at'] );
		$b['innerBlocks'] = unplaced( $b['innerBlocks'] );
	}
	return $blocks;
}
/** Whether what holds a block takes these: a list takes items only. */
function fits( $holder, $new ) {
	$types = \WP_Block_Type_Registry::get_instance();
	$name  = $holder ? $holder['blockName'] : null;
	$takes = $name ? ( $types->get_registered( $name )->allowed_blocks ?? null ) : null;
	foreach ( $new as $b ) {
		$type = $types->get_registered( $b['blockName'] );
		if ( ! $type || $takes && ! in_array( $b['blockName'], $takes, true ) || $type->parent && ! in_array( $name, $type->parent, true ) ) {
			return false;
		}
	}
	return true;
}
/** Moves, adds, copies or takes away a block. */
/** What is safe in a design: all that a post can hold, and the shapes of its icons for who may write any HTML. */
function design( $html ) {
	if ( false === stripos( $html, '<svg' ) ) {
		return wp_kses_post( $html );
	}
	if ( ! current_user_can( 'unfiltered_html' ) ) {
		return Content\no( 'rights', 'WordPress does not let this account put icons in a page. Ask an administrator.' );
	}
	return wp_kses( $html, drawings() + wp_kses_allowed_html( 'post' ) );
}
function drawings() {
	$has = array_fill_keys( array( 'xmlns', 'viewbox', 'width', 'height', 'preserveaspectratio', 'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'clip-rule', 'clip-path', 'mask', 'filter', 'transform', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'fx', 'fy', 'dx', 'dy', 'points', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform', 'spreadmethod', 'patternunits', 'patterntransform', 'maskunits', 'clippathunits', 'id', 'class', 'style', 'href', 'role', 'aria-hidden', 'aria-label', 'focusable', 'color', 'font-size', 'font-family', 'font-weight', 'text-anchor' ), true );
	return array_fill_keys( array( 'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'use', 'symbol', 'clippath', 'mask', 'pattern', 'lineargradient', 'radialgradient', 'stop', 'title', 'desc' ), $has );
}
function arrange( &$blocks, $c ) {
	$at = (string) $c['at'];
	if ( '' === $at && isset( $c['insert'] ) ) {
		// In the page itself: at its beginning or at its end.
		$new = design( (string) ( $c['insert']['blocks'] ?? '' ) );
		$new = is_wp_error( $new ) ? $new : array_values( array_filter( parse_blocks( $new ), static function ( $x ) {
			return null !== $x['blockName'];
		} ) );
		if ( is_wp_error( $new ) || ! $new ) {
			return $new ? $new : Content\no( 'value', 'Give what is added in WordPress blocks.' );
		}
		array_splice( $blocks, 'before' === ( $c['insert']['side'] ?? 'after' ) ? 0 : count( $blocks ), 0, $new );
		return false;
	}
	$b  = &found( $blocks, $at );
	if ( null === $b || null === $b['blockName'] ) {
		return missing( $at );
	}
	$lock = $b['attrs']['lock'] ?? array();
	if ( ! empty( $c['remove'] ) ) {
		if ( ! empty( $lock['remove'] ) ) {
			return Content\no( 'locked', 'This block is locked in WordPress: it cannot be removed.' );
		}
		take( $blocks, $at );
		return false;
	}
	if ( ! empty( $c['copy'] ) ) {
		put_in( $blocks, $at, 'after', unplaced( array( $b ) ) );
		return false;
	}
	$near = isset( $c['move'] ) ? (string) ( $c['move']['near'] ?? '' ) : $at;
	$side = ( isset( $c['move'] ) ? $c['move'] : $c['insert'] )['side'] ?? 'after';
	if ( isset( $c['move'] ) ) {
		if ( ! empty( $lock['move'] ) ) {
			return Content\no( 'locked', 'This block is locked in WordPress: it cannot be moved.' );
		}
		$in = array( $b );
		if ( $near === $at || null !== found( $in, $near ) || null === found( $blocks, $near ) ) {
			return missing( $near );
		}
		$new = array( $b );
	} else {
		$new = design( (string) ( $c['insert']['blocks'] ?? '' ) );
		if ( is_wp_error( $new ) ) {
			return $new;
		}
		$new = array_values( array_filter( parse_blocks( $new ), static function ( $x ) {
			return null !== $x['blockName'];
		} ) );
		if ( ! $new ) {
			return Content\no( 'value', 'Give what is added in WordPress blocks.' );
		}
	}
	unset( $b );
	$h = holder( $blocks, $near, $n );
	// What moves among its own keeps the company it had.
	$own = isset( $c['move'] ) ? holder( $blocks, $at, $n ) : false;
	if ( ( $h['_at'] ?? null ) !== ( false === $own ? '' : $own['_at'] ?? null ) && ! fits( $h, $new ) ) {
		return Content\no( 'place', 'WordPress does not take this block there.' );
	}
	if ( isset( $c['move'] ) ) {
		$new = take( $blocks, $at );
	}
	put_in( $blocks, $near, $side, $new );
	return false;
}

/** The content with these pieces changed, or why it cannot be. Every place is one of the content as it was given. */
function changed( $content, $changes, $t = null, $all = array() ) {
	if ( ! is_blocks( $content ) && '' !== trim( $content ) ) {
		foreach ( $changes as $c ) {
			if ( 'all' !== $c['at'] || ! isset( $c['html'] ) ) {
				return missing( $c['at'] );
			}
			$content = $c['html'];
		}
		return $content;
	}
	$blocks = placed( parsed( $content ) );
	foreach ( $changes as $c ) {
		if ( isset( $c['move'] ) || isset( $c['insert'] ) || ! empty( $c['remove'] ) || ! empty( $c['copy'] ) ) {
			$error = arrange( $blocks, $c );
			if ( $error ) {
				return $error;
			}
			continue;
		}
		if ( strpos( (string) $c['at'], '|' ) ) {
			if ( ! isset( $c['html'] ) || put_own_words( $blocks, (string) $c['at'], $c['html'] ) ) {
				return missing( $c['at'] );
			}
			continue;
		}
		$b = &found( $blocks, (string) $c['at'] );
		if ( null === $b ) {
			return missing( $c['at'] );
		}
		$error = isset( $c['bind'] ) ? bind( $b, (string) $c['bind'], $t, $all, in_list( $blocks, (string) $c['at'] ) ) : false;
		if ( ! $error && isset( $c['image'] ) ) {
			$error = put_picture( $b, $c['image'] );
		}
		if ( ! $error && isset( $c['html'] ) ) {
			$error = put_words( $b, $c['html'] );
		}
		if ( ! $error && isset( $c['link'] ) ) {
			$error = put_link( $b, $c['link'] );
		}
		if ( ! $error && isset( $c['repeat'] ) ) {
			$error = put_repeat( $b, $c['repeat'] );
		}
		if ( ! $error && isset( $c['style'] ) ) {
			$error = Style\put_style( $b, $c );
		}
		unset( $b );
		if ( $error ) {
			return is_wp_error( $error ) ? $error : missing( $c['at'] );
		}
	}
	return serialize_blocks( $blocks );
}
function put_link( &$b, $to ) {
	$to = esc_url_raw( trim( $to ), array( 'http', 'https', 'mailto', 'tel' ) );
	if ( elsewhere( $b, 'url' ) ) {
		return filled();
	}
	if ( null === link( $b ) ) {
		return true;
	}
	if ( in_array( $b['blockName'], LABELS, true ) ) {
		$b['attrs']['url'] = $to;
		// It named a page of the site: the address is now what counts.
		unset( $b['attrs']['id'], $b['attrs']['type'] );
		$b['attrs']['kind'] = 'custom';
		return false;
	}
	$p = new \WP_HTML_Tag_Processor( $b['innerContent'][0] );
	$p->next_tag( 'a' );
	if ( '' === $to ) {
		$p->remove_attribute( 'href' );
	} else {
		$p->set_attribute( 'href', $to );
	}
	$b['innerContent'][0] = $p->get_updated_html();
	$b['innerHTML']       = $b['innerContent'][0];
	return false;
}
function missing( $at ) {
	return new \WP_Error( 'kalka_place', sprintf( 'Nothing that can be changed this way is at "%s". Read the page again.', $at ) );
}
function put_words( &$b, $html ) {
	if ( null === $b['blockName'] || 'core/html' === $b['blockName'] ) {
		$b['innerHTML']    = $html;
		$b['innerContent'] = array( $html );
		return false;
	}
	if ( in_array( $b['blockName'], LABELS, true ) ) {
		$b['attrs']['label'] = inline( $html );
		return false;
	}
	if ( elsewhere( $b, 'content', 'text' ) ) {
		return filled();
	}
	$words = parted( $b );
	if ( ! $words ) {
		return true;
	}
	if ( 'core/code' !== $b['blockName'] ) {
		$html = inline( $html );
	}
	$b['innerContent'][0] = $words[0] . $html . $words[2];
	$b['innerHTML']       = implode( '', array_filter( $b['innerContent'], 'is_string' ) );
	return false;
}
/** Another picture, from the library of the site, in every place the block names it. */
function put_picture( &$b, $image ) {
	if ( elsewhere( $b, 'url', 'id' ) ) {
		return filled();
	}
	$old = picture( $b );
	if ( ! $old ) {
		return true;
	}
	$id  = (int) ( $image['id'] ?? 0 );
	$url = $id ? wp_get_attachment_url( $id ) : '';
	if ( $id && ! $url ) {
		return true;
	}
	$alt = isset( $image['alt'] ) ? sanitize_text_field( $image['alt'] ) : ( $id ? (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) : $old['alt'] );
	foreach ( $b['innerContent'] as $n => $html ) {
		if ( ! is_string( $html ) ) {
			continue;
		}
		$p = new \WP_HTML_Tag_Processor( $html );
		if ( ! $p->next_tag( 'img' ) ) {
			continue;
		}
		$p->set_attribute( 'alt', $alt );
		if ( $id ) {
			$p->set_attribute( 'src', $url );
			// The other sizes are of the picture that was there. WordPress writes the new ones as it shows the page.
			$p->remove_attribute( 'srcset' );
			$p->remove_attribute( 'sizes' );
			foreach ( preg_split( '/\s+/', (string) $p->get_attribute( 'class' ), -1, PREG_SPLIT_NO_EMPTY ) as $c ) {
				if ( preg_match( '/^wp-image-\d+$/', $c ) ) {
					$p->remove_class( $c );
				}
			}
			$p->add_class( 'wp-image-' . $id );
		}
		$b['innerContent'][ $n ] = $p->get_updated_html();
		break;
	}
	$b['innerHTML'] = implode( '', array_filter( $b['innerContent'], 'is_string' ) );
	if ( $id ) {
		$media = 'core/media-text' === $b['blockName'];
		$b['attrs'][ $media ? 'mediaId' : 'id' ] = $id;
		if ( isset( $b['attrs'][ PICTURES[ $b['blockName'] ] ] ) || 'core/cover' === $b['blockName'] ) {
			$b['attrs'][ PICTURES[ $b['blockName'] ] ] = $url;
		}
	}
	if ( isset( $b['attrs']['alt'] ) || 'core/cover' === $b['blockName'] && '' !== $alt ) {
		$b['attrs']['alt'] = $alt;
	}
	return false;
}
