<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * One more size, one more colour of a product. It is a draft first, which WooCommerce shows nowhere, not even in its
 * own pages; publishing it also adds its size to those the product comes in, and undoing takes it away again.
 */

namespace Kalka\Variants;

use Kalka\Changes;
use Kalka\Content;
use Kalka\Preview;

defined( 'ABSPATH' ) || exit;

/** Says a variant was made here. */
const OURS = '_kalka_variant';
/** What was added to its product for it. */
const ADDED = '_kalka_added';

/** The drafts made here for a product: WooCommerce does not count them among its variants. */
function drafts( $product ) {
	return array_map( 'intval', get_posts( array( 'post_type' => 'product_variation', 'post_parent' => $product, 'post_status' => 'draft', 'meta_key' => OURS, 'fields' => 'ids', 'numberposts' => -1, 'orderby' => 'ID', 'order' => 'ASC', 'suppress_filters' => true ) ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
}
function all( $w ) {
	$all = $w->get_children();
	return array_merge( $all, array_diff( drafts( $w->get_id() ), $all ) );
}
/** What its variants differ by: the key WooCommerce keeps a value under => the attribute. */
function options( $w ) {
	return array_filter( $w->get_attributes( 'edit' ), static function ( $a ) {
		return $a instanceof \WC_Product_Attribute && $a->get_variation();
	} );
}

function make( $t, $said ) {
	$w = Content\is_product( $t ) ? wc_get_product( $t->post->ID ) : null;
	if ( ! $w || ! $w->is_type( 'variable' ) ) {
		return Content\no( 'type', 'Only a product that comes in several forms can have one more.' );
	}
	if ( ! current_user_can( 'edit_products' ) ) {
		return Content\no( 'rights', 'You may not add to this product.' );
	}
	$values = array();
	foreach ( options( $w ) as $key => $a ) {
		$name = wc_attribute_label( $a->get_name(), $w );
		$v    = $said[ $name ] ?? '';
		$v    = is_scalar( $v ) ? trim( wc_clean( (string) $v ) ) : '';
		unset( $said[ $name ] );
		// A bar is what WooCommerce puts between two values.
		if ( '' === $v || strlen( $v ) > 200 || false !== strpos( $v, '|' ) ) {
			return Content\no( 'value', "Say which $name it is." );
		}
		if ( $a->is_taxonomy() ) {
			$term = get_term_by( 'name', $v, $a->get_name() );
			$term = $term ? $term : get_term_by( 'slug', $v, $a->get_name() );
			if ( ! $term ) {
				return Content\no( 'value', "The shop has no $name called \"$v\". Add it in WooCommerce, under Attributes." );
			}
			$v = $term->slug;
		} else {
			// `large` is the `Large` there is.
			foreach ( $a->get_options() as $old ) {
				$v = 0 === strcasecmp( $old, $v ) ? $old : $v;
			}
		}
		$values[ $key ] = $v;
	}
	if ( $said || ! $values ) {
		return Content\no( 'value', 'This product does not come in ' . implode( ', ', array_keys( $said ) ) . '.' );
	}
	$like = null;
	foreach ( all( $w ) as $id ) {
		$one = wc_get_product( $id );
		if ( ! $one ) {
			continue;
		}
		$like = $like ?? $one;
		$has  = array_intersect_key( $one->get_attributes( 'edit' ), $values );
		ksort( $has );
		$new = $values;
		ksort( $new );
		if ( $has === $new ) {
			return Content\no( 'value', "There is already one: $id." );
		}
	}
	$v = new \WC_Product_Variation();
	$v->set_parent_id( $w->get_id() );
	$v->set_attributes( $values );
	$v->set_status( 'draft' );
	$v->set_menu_order( count( all( $w ) ) + 1 );
	// Without a price nobody can buy it: it begins with that of the first.
	$v->set_regular_price( $like ? $like->get_regular_price( 'edit' ) : '' );
	$v->update_meta_data( OURS, 1 );
	$id = $v->save();
	return $id ? Content\target( $id ) : Content\no( 'store', 'The site could not keep it.' );
}

/** The attributes of a product with these values too. @return array [ attributes, what was not there: key => value ] */
function with( $attributes, $values ) {
	$added = array();
	foreach ( $attributes as $key => $a ) {
		$v = $values[ $key ] ?? '';
		if ( ! $a instanceof \WC_Product_Attribute || ! $a->get_variation() || '' === $v ) {
			continue;
		}
		$has = $a->get_options();
		if ( $a->is_taxonomy() ) {
			$term = get_term_by( 'slug', $v, $a->get_name() );
			$v    = $term ? $term->term_id : null;
			$has  = array_map( 'intval', $has );
		}
		if ( null === $v || in_array( $v, $has, true ) ) {
			continue;
		}
		$a = clone $a;
		$a->set_options( array_merge( $has, array( $v ) ) );
		$attributes[ $key ] = $a;
		$added[ $key ]      = $v;
	}
	return array( $attributes, $added );
}
/** As a variant made here comes out, or goes back: its product says its size, or no longer. */
function moved( $v, $status ) {
	$w = $v->get_meta( OURS ) ? wc_get_product( $v->get_parent_id() ) : null;
	if ( ! $w ) {
		return;
	}
	$attributes = $w->get_attributes( 'edit' );
	if ( 'publish' === $status ) {
		list( $attributes, $added ) = with( $attributes, $v->get_attributes( 'edit' ) );
		if ( ! $added ) {
			return;
		}
		$v->update_meta_data( ADDED, $added );
	} else {
		$added = (array) ( $v->get_meta( ADDED ) ?: array() );
		foreach ( $added as $key => $value ) {
			$own  = $v->get_attributes( 'edit' )[ $key ] ?? '';
			$used = array_filter( $w->get_children(), static function ( $id ) use ( $v, $key, $own ) {
				$one = $id === $v->get_id() ? null : wc_get_product( $id );
				return $one && ( $one->get_attributes( 'edit' )[ $key ] ?? '' ) === $own;
			} );
			// Another of the same size came since.
			if ( ! $used && isset( $attributes[ $key ] ) ) {
				$attributes[ $key ] = clone $attributes[ $key ];
				$attributes[ $key ]->set_options( array_values( array_diff( $attributes[ $key ]->get_options(), array( $value ) ) ) );
			}
		}
		$v->delete_meta_data( ADDED );
		if ( ! $added ) {
			return;
		}
	}
	$w->set_attributes( $attributes );
	$w->save();
}
/** One nobody wants any more goes: WooCommerce has no page where it could be found again. */
function dropped( $ref ) {
	$p = ctype_digit( (string) $ref ) ? get_post( (int) $ref ) : null;
	if ( $p && 'product_variation' === $p->post_type && 'draft' === $p->post_status && get_post_meta( $p->ID, OURS, true ) && current_user_can( 'edit_post', $p->ID ) ) {
		wp_delete_post( $p->ID, true );
	}
}

/** What a variant is, without making it: WooCommerce would read its product again for that, which asks here. */
function values_of( $id ) {
	$all = array();
	foreach ( (array) get_post_meta( $id ) as $key => $v ) {
		if ( 0 === strpos( $key, 'attribute_' ) ) {
			$all[ substr( $key, 10 ) ] = (string) $v[0];
		}
	}
	return $all;
}
/** Those that wait are on the page one looks at before publishing. */
function shown() {
	$new = static function ( $product ) {
		static $all = array();
		if ( ! isset( $all[ $product ] ) ) {
			$all[ $product ] = array_values( array_filter( drafts( $product ), static function ( $id ) {
				return 'publish' === ( Preview\news( (string) $id )['status'] ?? '' );
			} ) );
		}
		return $all[ $product ];
	};
	// WooCommerce keeps what a product comes in from one visit to the next: not what is only seen here.
	wp_cache_add_non_persistent_groups( array( 'products' ) );
	add_filter( 'woocommerce_get_children', static function ( $ids, $w ) use ( $new ) {
		return array_merge( $ids, array_diff( $new( $w->get_id() ), $ids ) );
	}, 5, 2 );
	add_filter( 'woocommerce_product_get_attributes', static function ( $all, $w ) use ( $new ) {
		foreach ( $w->is_type( 'variable' ) ? $new( $w->get_id() ) : array() as $id ) {
			$all = with( $all, values_of( $id ) )[0];
		}
		return $all;
	}, 5, 2 );
	add_filter( 'woocommerce_get_product_terms', static function ( $terms, $product, $name, $args ) use ( $new ) {
		if ( 'all' !== ( $args['fields'] ?? 'all' ) ) {
			return $terms;
		}
		foreach ( $new( (int) $product ) as $id ) {
			$slug = values_of( $id )[ $name ] ?? '';
			$term = '' !== $slug && ! in_array( $slug, wp_list_pluck( $terms, 'slug' ), true ) ? get_term_by( 'slug', $slug, $name ) : null;
			if ( $term ) {
				$terms[] = $term;
			}
		}
		return $terms;
	}, 5, 4 );
	add_filter( 'woocommerce_product_variation_get_status', static function ( $v, $w ) {
		return Preview\news( (string) $w->get_id() )['status'] ?? $v;
	}, 5, 2 );
	// It is asked of the database, not of the variant.
	add_filter( 'woocommerce_variation_is_visible', static function ( $yes, $id, $product, $w ) {
		return $yes || 'publish' === ( Preview\news( (string) $id )['status'] ?? '' ) && '' !== $w->get_price();
	}, 5, 4 );
}
