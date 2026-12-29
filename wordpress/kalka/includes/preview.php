<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * The real site with what waits, for who has the link: a signed one, for a day. It is what an app shows of the site,
 * and what a person sends to someone who has no account here.
 *
 * With `kalka_marks`, each block also says where it comes from, so that an app knows what a click on it is about.
 */

namespace Kalka\Preview;

use Kalka\Blocks;
use Kalka\Changes;
use Kalka\Content;
use Kalka\Own;
use Kalka\Variants;

defined( 'ABSPATH' ) || exit;

const NAME = 'kalka_preview';

function link( $address, $marks = false ) {
	$until = time() + DAY_IN_SECONDS;
	$user  = get_current_user_id();
	return add_query_arg( array( NAME => "$until.$user." . signed( $until, $user ) ) + ( $marks ? array( 'kalka_marks' => 1 ) : array() ), $address );
}
function signed( $until, $user ) {
	return substr( hash_hmac( 'sha256', "kalka preview $until $user", wp_salt( 'nonce' ) ), 0, 40 );
}
function is_on() {
	static $on = null;
	if ( null === $on ) {
		$given = isset( $_GET[ NAME ] ) && is_string( $_GET[ NAME ] ) ? explode( '.', sanitize_text_field( wp_unslash( $_GET[ NAME ] ) ) ) : array(); // phpcs:ignore WordPress.Security.NonceVerification -- the link is signed.
		$on    = 3 === count( $given ) && ctype_digit( $given[0] ) && ctype_digit( $given[1] ) && (int) $given[0] > time() && hash_equals( signed( $given[0], $given[1] ), $given[2] )
			// Who made the link must still be someone who may see drafts.
			&& user_can( (int) $given[1], 'edit_posts' );
	}
	return $on && ! Changes\Off::$on;
}
function marks() {
	return isset( $_GET['kalka_marks'] ); // phpcs:ignore WordPress.Security.NonceVerification -- changes nothing.
}

/** What waits for this target, and the origin written on its blocks. */
function shown( $ref, $content ) {
	return marks() && Blocks\is_blocks( $content ) ? serialize_blocks( stamped( Blocks\parsed( $content ), $ref . '@' ) ) : $content;
}
function stamped( $blocks, $before ) {
	foreach ( $blocks as $i => &$b ) {
		if ( null !== $b['blockName'] ) {
			$b['attrs']['kalkaAt'] = $before . $i;
			foreach ( 'core/block' === $b['blockName'] ? array_keys( (array) ( $b['attrs']['content'] ?? array() ) ) : array() as $name ) {
				$b['attrs']['content'][ $name ]['kalkaAt'] = $before . $i . '|' . rawurlencode( $name );
			}
			$b['innerBlocks'] = stamped( $b['innerBlocks'], $before . $i . '.' );
		}
	}
	return $blocks;
}
function news( $ref ) {
	static $all = null;
	if ( null === $all ) {
		$all = array();
		foreach ( Changes\listed( 'waiting', 1000 ) as $c ) {
			$all[ $c->target ] = $c->new;
		}
	}
	return $all[ $ref ] ?? array();
}
function post( $p ) {
	if ( ! $p instanceof \WP_Post || isset( $p->kalka_shown ) || in_array( $p->post_type, array( 'revision', 'nav_menu_item', 'attachment' ), true ) ) {
		return $p;
	}
	$ref = (string) $p->ID;
	if ( in_array( $p->post_type, Content\TEMPLATES, true ) ) {
		$ref = $p->post_type . ':' . get_stylesheet() . '//' . $p->post_name;
	}
	$new            = news( $ref );
	$p              = clone $p;
	$p->kalka_shown = true;
	$p->post_title   = $new['title'] ?? $p->post_title;
	$p->post_excerpt = $new['excerpt'] ?? $p->post_excerpt;
	$p->post_content = shown( $ref, $new['content'] ?? $p->post_content );
	return $p;
}

function begin() {
	if ( ! is_on() || is_admin() ) {
		return;
	}
	// Neither a cache nor a search engine keeps this.
	defined( 'DONOTCACHEPAGE' ) || define( 'DONOTCACHEPAGE', true ); // phpcs:ignore WordPress.NamingConventions -- the name that caches look for.
	add_filter( 'wp_robots', 'wp_robots_no_robots' );
	add_filter( 'show_admin_bar', '__return_false' );
	add_action( 'send_headers', static function () {
		nocache_headers();
		header( 'X-Robots-Tag: noindex, nofollow' );
		header( 'Referrer-Policy: same-origin' );
	} );

	add_filter( 'the_posts', static function ( $all ) {
		return array_map( __NAMESPACE__ . '\\post', $all );
	}, 5 );
	add_action( 'the_post', static function ( $p ) {
		$new = post( $p );
		if ( $new !== $p ) {
			foreach ( array( 'post_title', 'post_excerpt', 'post_content', 'kalka_shown' ) as $k ) {
				$p->$k = $new->$k;
			}
		}
	}, 1 );
	// What is not published yet, for this link only.
	add_filter( 'posts_results', static function ( $all, $q ) {
		if ( $q->is_main_query() && $q->is_singular() && 1 === count( $all ) && in_array( $all[0]->post_status, array( 'draft', 'pending' ), true ) ) {
			$all[0]              = clone $all[0];
			$all[0]->post_status = 'publish';
		}
		return $all;
	}, 5, 2 );
	add_filter( 'the_title', static function ( $title, $id = 0 ) {
		return news( (string) $id )['title'] ?? $title;
	}, 5, 2 );

	$template = static function ( $t, $id = '', $type = '' ) {
		if ( ! $t instanceof \WP_Block_Template || isset( $t->kalka_shown ) ) {
			return $t;
		}
		$ref = "{$t->type}:{$t->id}";
		$new = news( $ref );
		// A template made from the database went through the_posts, or not: what waits is whole either way.
		$t              = clone $t;
		$t->content     = false === strpos( (string) $t->content, '"kalkaAt"' ) || isset( $new['content'] ) ? shown( $ref, $new['content'] ?? $t->content ) : $t->content;
		$t->kalka_shown = true;
		return $t;
	};
	add_filter( 'get_block_template', $template, 5 );
	add_filter( 'get_block_file_template', $template, 5 );
	add_filter( 'get_block_templates', static function ( $all ) use ( $template ) {
		return array_map( $template, $all );
	}, 5 );
	// Synced patterns and menus are read without a query.
	add_filter( 'render_block_data', static function ( $b ) {
		if ( 'core/block' === $b['blockName'] && ! empty( $b['attrs']['ref'] ) ) {
			warm( (int) $b['attrs']['ref'] );
		} elseif ( 'core/navigation' === $b['blockName'] && ! empty( $b['attrs']['ref'] ) ) {
			warm( (int) $b['attrs']['ref'] );
		}
		return $b;
	}, 5 );

	add_filter( 'get_post_metadata', static function ( $v, $id, $key, $single ) {
		if ( ! is_string( $key ) || '' === $key ) {
			return $v;
		}
		$new  = news( (string) $id );
		$name = '_thumbnail_id' === $key ? 'picture' : "meta:$key";
		return array_key_exists( $name, $new ) ? array( $new[ $name ] ) : $v;
	}, 5, 4 );
	add_filter( 'acf/load_value', static function ( $v, $id, $f ) {
		return is_numeric( $id ) ? Own\waiting( news( (string) $id ), $v, $f ) : $v;
	}, 5, 3 );
	foreach ( array( 'product', 'product_variation' ) as $kind ) {
		foreach ( array( 'regular_price', 'sale_price', 'sku', 'stock_status', 'stock' ) as $name ) {
			add_filter( "woocommerce_{$kind}_get_" . ( 'stock' === $name ? 'stock_quantity' : $name ), static function ( $v, $w ) use ( $name ) {
				$new = news( (string) $w->get_id() );
				// A count that waits also says whether there is any.
				if ( 'stock_status' === $name && isset( $new['stock'] ) ) {
					return $new['stock'] > 0 ? 'instock' : ( $w->backorders_allowed() ? 'onbackorder' : 'outofstock' );
				}
				return $new[ $name ] ?? $v;
			}, 5, 2 );
		}
		add_filter( "woocommerce_{$kind}_get_price", static function ( $v, $w ) {
			$new = news( (string) $w->get_id() );
			if ( ! array_intersect_key( $new, array( 'regular_price' => 1, 'sale_price' => 1, 'sale_from' => 1, 'sale_to' => 1 ) ) ) {
				return $v;
			}
			$sale = $w->get_sale_price();
			$now  = current_time( 'Ymd' );
			$day  = static function ( $name, $d ) use ( $new ) {
				return $new[ $name ] ?? ( $d ? $d->date( 'Ymd' ) : '' );
			};
			$from = $day( 'sale_from', $w->get_date_on_sale_from() );
			$to   = $day( 'sale_to', $w->get_date_on_sale_to() );
			if ( '' !== $from && $from > $now || '' !== $to && $to < $now ) {
				return $w->get_regular_price();
			}
			return '' !== $sale && null !== $sale ? $sale : $w->get_regular_price();
		}, 5, 2 );
		add_filter( "woocommerce_{$kind}_get_name", static function ( $v, $w ) {
			return news( (string) $w->get_id() )['title'] ?? $v;
		}, 5, 2 );
		add_filter( "woocommerce_{$kind}_get_image_id", static function ( $v, $w ) {
			return news( (string) $w->get_id() )['picture'] ?? $v;
		}, 5, 2 );
		foreach ( array( 'gallery' => 'gallery_image_ids', 'upsells' => 'upsell_ids', 'cross_sells' => 'cross_sell_ids' ) as $name => $from ) {
			add_filter( "woocommerce_{$kind}_get_$from", static function ( $v, $w ) use ( $name ) {
				return news( (string) $w->get_id() )[ $name ] ?? $v;
			}, 5, 2 );
		}
		add_filter( "woocommerce_{$kind}_get_description", static function ( $v, $w ) {
			return news( (string) $w->get_id() )['content'] ?? $v;
		}, 5, 2 );
		add_filter( "woocommerce_{$kind}_get_short_description", static function ( $v, $w ) {
			return news( (string) $w->get_id() )['excerpt'] ?? $v;
		}, 5, 2 );
	}
	if ( Content\has_shop() ) {
		Variants\shown();
	}
	// `From 12 to 20`: WooCommerce keeps the prices of all the variants together, by a name that is then our own.
	foreach ( array( 'price', 'regular_price', 'sale_price' ) as $name ) {
		add_filter( "woocommerce_variation_prices_$name", static function ( $v, $w ) use ( $name ) {
			return news( (string) $w->get_id() ) ? $w->{"get_$name"}() : $v;
		}, 5, 2 );
	}
	add_filter( 'woocommerce_get_variation_prices_hash', static function ( $hash, $w ) {
		$new = array_filter( array_map( static function ( $id ) {
			return news( (string) $id );
		}, $w->get_children() ) );
		return $new ? array_merge( (array) $hash, array( 'kalka' => $new ) ) : $hash;
	}, 5, 2 );
	$look = news( 'styles' )['look'] ?? null;
	if ( is_string( $look ) ) {
		add_filter( 'wp_get_custom_css', static function ( $css ) use ( $look ) {
			return Changes\Off::$on ? $css : $look;
		}, 5 );
	} elseif ( null !== $look ) {
		add_filter( 'wp_theme_json_data_user', static function ( $data ) use ( $look ) {
			return Changes\Off::$on ? $data : new \WP_Theme_JSON_Data( $look + array( 'version' => \WP_Theme_JSON::LATEST_SCHEMA, 'isGlobalStylesUserThemeJSON' => true ), 'custom' );
		}, 5 );
		wp_clean_theme_json_cache();
	}
	// A shop that is not open yet is what one wants to see before it opens.
	add_filter( 'woocommerce_coming_soon_exclude', '__return_true' );
	// One goes on from page to page.
	foreach ( array( 'page_link', 'post_link', 'post_type_link', 'term_link' ) as $name ) {
		add_filter( $name, __NAMESPACE__ . '\\follow', 99 );
	}
	if ( marks() ) {
		add_filter( 'render_block', __NAMESPACE__ . '\\marked', 99, 3 );
		// A page with nothing on it yet has no element that says where it is: this one does.
		add_filter( 'the_content', static function ( $html ) {
			$id    = get_the_ID();
			$empty = is_singular() && get_queried_object_id() === $id && ! preg_match( '/<(img|svg|video|iframe|picture|input|hr)\b/i', $html ) && '' === trim( str_replace( '&nbsp;', '', wp_strip_all_tags( $html ) ) );
			return $empty ? $html . '<div data-kalka-from="' . esc_attr( "$id@" ) . '" class="alignfull" style="min-height:320px"></div>' : $html;
		}, 9999 );
	}
	do_action( 'kalka_preview' );
}
add_action( 'init', __NAMESPACE__ . '\\begin', 99 );

/** Puts what waits for a post in the memory WordPress reads it from, for this request. */
function warm( $id ) {
	static $done = array();
	if ( isset( $done[ $id ] ) ) {
		return;
	}
	$done[ $id ] = true;
	$p           = get_post( $id );
	if ( $p ) {
		$raw               = clone $p;
		$new               = post( $p );
		$raw->post_content = $new->post_content;
		$raw->post_title   = $new->post_title;
		$raw->kalka_shown  = true;
		// A cache that lasts would show what waits to everyone: there, only the menu or the pattern stays as it is.
		if ( ! wp_using_ext_object_cache() ) {
			wp_cache_replace( $id, $raw, 'posts' );
		}
	}
}
function follow( $address ) {
	$given = isset( $_GET[ NAME ] ) ? sanitize_text_field( wp_unslash( $_GET[ NAME ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification -- the link is signed.
	return add_query_arg( array( NAME => $given ) + ( marks() ? array( 'kalka_marks' => 1 ) : array() ), $address );
}

function marked( $html, $b, $x ) {
	$at    = $b['attrs']['kalkaAt'] ?? null;
	$field = Blocks\shows( $b );
	// The words of this page, in a part that a pattern lets each page fill: they are in the page, not in the pattern.
	$given = $x->context['pattern/overrides'][ $b['attrs']['metadata']['name'] ?? '' ] ?? null;
	if ( $given ) {
		$at = $given['kalkaAt'] ?? null;
	}
	if ( null === $at && ! $field || '' === trim( $html ) ) {
		return $html;
	}
	$p = new \WP_HTML_Tag_Processor( $html );
	while ( $p->next_tag() ) {
		if ( in_array( $p->get_tag(), array( 'STYLE', 'SCRIPT', 'LINK' ), true ) ) {
			continue;
		}
		if ( null !== $at && null === $p->get_attribute( 'data-kalka-from' ) ) {
			$p->set_attribute( 'data-kalka-from', $at );
		}
		$id = $x->context['postId'] ?? get_the_ID();
		if ( $field && $id ) {
			$p->set_attribute( 'data-kalka-field', "$id#$field" );
		}
		return $p->get_updated_html();
	}
	return $html;
}
