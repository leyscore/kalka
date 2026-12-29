<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * What a site holds, said the same way whatever it is: a page, an article, a product, a template of the theme. Each one
 * is a target with fields; each field has a kind that any other tool has too.
 *
 * A target is called by a word: `42` for what has a number, `wp_template:theme//home` for a template, which may only be
 * a file of the theme until it is changed.
 */

namespace Kalka\Content;

use Kalka\Blocks;
use Kalka\Changes;
use Kalka\Elementor;
use Kalka\Own;
use Kalka\Style;
use Kalka\Variants;

defined( 'ABSPATH' ) || exit;

const TEMPLATES = array( 'wp_template', 'wp_template_part' );
const PER_PAGE  = 50;
const HIDDEN    = 'kalka_hidden';

function no( $code, $why ) {
	return new \WP_Error( 'kalka_' . $code, $why );
}
function not_shown() {
	return no( 'hidden', 'An administrator of this site keeps this type of content out of Kalka.' );
}
function has_shop() {
	return class_exists( 'WooCommerce' );
}

/** The types of content a person writes, by their name. */
function types() {
	$all = array();
	foreach ( get_post_types( array( 'show_ui' => true ), 'objects' ) as $t ) {
		$own = $t->_builtin && ! in_array( $t->name, array( 'post', 'page', 'wp_block', 'wp_navigation' ), true );
		if ( $own || ! current_user_can( $t->cap->edit_posts ) || in_array( $t->name, array( 'shop_order', 'shop_coupon', 'acf-field-group', 'acf-post-type', 'acf-taxonomy', 'acf-ui-options-page', 'elementor_library', 'e-floating-buttons' ), true ) ) {
			continue;
		}
		$all[ $t->name ] = $t;
	}
	return $all;
}

/** A target by its word, if the person may change it. */
function target( $ref ) {
	$ref = (string) $ref;
	if ( 'styles' === $ref ) {
		return current_user_can( 'edit_theme_options' ) ? (object) array( 'ref' => $ref, 'type' => 'styles', 'post' => null, 'template' => null )
			: no( 'rights', 'You may not change the styles of this site.' );
	}
	if ( ctype_digit( $ref ) ) {
		$post = get_post( (int) $ref );
		if ( ! $post || 'trash' === $post->post_status || 'auto-draft' === $post->post_status ) {
			return no( 'gone', "Nothing on this site has the number $ref." );
		}
		if ( in_array( $post->post_type, TEMPLATES, true ) ) {
			$themes = get_the_terms( $post, 'wp_theme' );
			return target( $post->post_type . ':' . ( is_array( $themes ) ? $themes[0]->name : get_stylesheet() ) . '//' . $post->post_name );
		}
		if ( 'product_variation' !== $post->post_type && ! isset( types()[ $post->post_type ] ) && ! Elementor\may( $post->post_type ) ) {
			return no( 'type', 'Kalka does not change this type of content.' );
		}
		if ( ! current_user_can( 'edit_post', $post->ID ) ) {
			return no( 'rights', 'You may not change this one.' );
		}
		return (object) array( 'ref' => $ref, 'type' => $post->post_type, 'post' => $post, 'template' => null );
	}
	list( $type, $id ) = array_pad( explode( ':', $ref, 2 ), 2, '' );
	if ( ! in_array( $type, TEMPLATES, true ) ) {
		return no( 'gone', "Nothing on this site is called $ref." );
	}
	if ( ! current_user_can( 'edit_theme_options' ) ) {
		return no( 'rights', 'You may not change the templates of this site.' );
	}
	$t = Changes\without( static function () use ( $id, $type ) {
		return get_block_template( $id, $type );
	} );
	if ( ! $t ) {
		return no( 'gone', "There is no template called $id." );
	}
	return (object) array( 'ref' => $ref, 'type' => $type, 'post' => $t->wp_id ? get_post( $t->wp_id ) : null, 'template' => $t );
}
function name( $t ) {
	return 'styles' === $t->type ? __( 'Styles', 'kalka' ) : ( $t->template ? $t->template->title : $t->post->post_title );
}
function is_product( $t ) {
	return has_shop() && in_array( $t->type, array( 'product', 'product_variation' ), true );
}

/** Which tool writes the page: its words are not all in the same place. */
function editor( $t ) {
	if ( $t->template || 'styles' === $t->type ) {
		return $t->template ? 'blocks' : 'styles';
	}
	foreach ( builders() as $name => $b ) {
		if ( $b['has']( $t->post->ID ) ) {
			return $name;
		}
	}
	return has_blocks( $t->post->post_content ) || '' === $t->post->post_content && use_block_editor_for_post( $t->post ) ? 'blocks' : 'classic';
}
/**
 * The page builders this knows, each with: `has( id )`, `read( id )`, `write( id, value )`, `pieces( value )`,
 * `outline( value )`, `changed( value, changes )`, `properties()`: those of CSS it has a setting for.
 */
function builders() {
	static $all = null;
	if ( null === $all ) {
		$all = apply_filters( 'kalka_builders', array() );
	}
	return $all;
}

/** @return array name => [ label, kind, value, choices, more: `fixed`, `needed`, `from`, `most`, `min`, `max`, `binds` ] */
function fields( $t ) {
	if ( 'styles' === $t->type ) {
		return array( 'look' => array( __( 'Styles', 'kalka' ), 'look', Changes\without( 'Kalka\\Style\\live' ) ) ) + Changes\without( 'Kalka\\Elementor\\site_fields' );
	}
	if ( $t->template ) {
		return array( 'content' => array( __( 'Content', 'kalka' ), 'blocks', $t->template->content ) );
	}
	$p   = $t->post;
	$out = array();
	if ( 'product_variation' !== $p->post_type ) {
		$out['title'] = array( __( 'Title', 'kalka' ), 'text', $p->post_title );
	}
	$editor = editor( $t );
	if ( isset( builders()[ $editor ] ) ) {
		$out[ $editor ] = array( __( 'Content', 'kalka' ), 'builder', builders()[ $editor ]['read']( $p->ID ) );
	} elseif ( post_type_supports( $p->post_type, 'editor' ) || 'product_variation' === $p->post_type ) {
		$out['content'] = array( __( 'Content', 'kalka' ), 'blocks' === $editor ? 'blocks' : 'rich', $p->post_content );
	}
	if ( post_type_supports( $p->post_type, 'excerpt' ) ) {
		$out['excerpt'] = array( __( 'Excerpt', 'kalka' ), 'rich', $p->post_excerpt );
	}
	if ( post_type_supports( $p->post_type, 'thumbnail' ) || 'product_variation' === $p->post_type ) {
		$out['picture'] = array( __( 'Featured image', 'kalka' ), 'image', (int) get_post_meta( $p->ID, '_thumbnail_id', true ) );
	}
	if ( is_product( $t ) ) {
		$w = wc_get_product( $p->ID );
		if ( $w && ! $w->is_type( array( 'variable', 'grouped' ) ) ) {
			$out['regular_price'] = array( __( 'Regular price', 'kalka' ), 'price', $w->get_regular_price( 'edit' ) );
			$out['sale_price']    = array( __( 'Sale price', 'kalka' ), 'price', $w->get_sale_price( 'edit' ) );
			// The first and the last day of the sale.
			$from             = $w->get_date_on_sale_from( 'edit' );
			$to               = $w->get_date_on_sale_to( 'edit' );
			$out['sale_from'] = array( __( 'Sale start date', 'kalka' ), 'date', $from ? $from->date( 'Ymd' ) : '' );
			$out['sale_to']   = array( __( 'Sale end date', 'kalka' ), 'date', $to ? $to->date( 'Ymd' ) : '' );
		}
		if ( $w && ! $w->is_type( 'grouped' ) ) {
			if ( 'product' === $p->post_type ) {
				$out['gallery'] = array( __( 'Product gallery', 'kalka' ), 'pictures', array_values( array_map( 'intval', $w->get_gallery_image_ids( 'edit' ) ) ) );
				$out['upsells'] = array( __( 'Upsells', 'kalka' ), 'posts', array_values( array_map( 'intval', $w->get_upsell_ids( 'edit' ) ) ), null, array( 'from' => array( 'product' ) ) );
				if ( ! $w->is_type( 'external' ) ) {
					$out['cross_sells'] = array( __( 'Cross-sells', 'kalka' ), 'posts', array_values( array_map( 'intval', $w->get_cross_sell_ids( 'edit' ) ) ), null, array( 'from' => array( 'product' ) ) );
				}
				foreach ( $w->get_attributes( 'edit' ) as $slug => $a ) {
					// Those a variant is made of are its options.
					if ( ! $a->get_variation() ) {
						$out[ "attribute:$slug" ] = array( wc_attribute_label( $a->get_name(), $w ), 'other', str_replace( ' | ', ', ', (string) $w->get_attribute( $slug ) ), null, array( 'fixed' => true ) );
					}
				}
			}
			$out['sku'] = array( __( 'SKU', 'kalka' ), 'text', $w->get_sku( 'edit' ) );
			// Counted here, or only said; a variant can also follow the count of its product.
			if ( true === $w->get_manage_stock( 'edit' ) ) {
				$out['stock'] = array( __( 'Stock quantity', 'kalka' ), 'number', (int) $w->get_stock_quantity( 'edit' ) );
			} elseif ( ! $w->is_type( array( 'variable', 'external' ) ) && 'parent' !== $w->get_manage_stock() ) {
				$out['stock_status'] = array( __( 'Stock status', 'kalka' ), 'choice', $w->get_stock_status( 'edit' ), wc_get_product_stock_status_options() );
			}
		}
	}
	if ( 'draft' === $p->post_status || 'pending' === $p->post_status || 'publish' === $p->post_status ) {
		$out['status'] = array( __( 'Status', 'kalka' ), 'choice', $p->post_status );
	} else {
		// One that comes out later, or that few see: WordPress is where that is decided.
		$as            = get_post_status_object( $p->post_status );
		$out['status'] = array( __( 'Status', 'kalka' ), 'other', ( $as ? $as->label : $p->post_status ) . ( 'future' === $p->post_status ? ', ' . get_the_date( '', $p ) . ' ' . get_the_time( '', $p ) : '' ), null, array( 'fixed' => true ) );
	}
	foreach ( get_object_taxonomies( $p->post_type, 'objects' ) as $tax ) {
		if ( $tax->show_ui && $tax->show_in_rest && current_user_can( $tax->cap->assign_terms ) ) {
			$ids = wp_get_object_terms( $p->ID, $tax->name, array( 'fields' => 'ids' ) );
			$ids = is_array( $ids ) ? array_map( 'intval', $ids ) : array();
			sort( $ids );
			$out[ 'terms:' . $tax->name ] = array( $tax->labels->name, 'refs', $ids, null, array( 'from' => array( "terms:{$tax->name}" ) ) );
		}
	}
	return $out + Own\fields( $t );
}
function values( $t ) {
	return array_map( static function ( $f ) {
		return $f[2];
	}, fields( $t ) );
}

/** The value as it can be kept for this field, or why it cannot. */
function checked( $t, $name, $f, $v ) {
	$bad  = no( 'value', "This value does not fit in the field $name." );
	$more = $f[4] ?? array();
	if ( ! empty( $more['fixed'] ) ) {
		return no( 'fixed', "The field $name is only changed in WordPress." );
	}
	if ( ! empty( $more['needed'] ) && ( '' === $v || null === $v || 0 === $v || array() === $v ) ) {
		return no( 'value', "The field $name cannot be empty." );
	}
	if ( isset( $more['min'] ) && is_numeric( $v ) && $v < $more['min'] || isset( $more['max'] ) && is_numeric( $v ) && $v > $more['max'] || isset( $more['most'] ) && ( is_array( $v ) ? count( $v ) : mb_strlen( (string) $v ) ) > $more['most'] ) {
		return $bad;
	}
	switch ( $f[1] ) {
		case 'text':
			if ( ! is_scalar( $v ) ) {
				return $bad;
			}
			$v = (string) $v;
			if ( 'sku' === $name && is_product( $t ) ) {
				$v = wc_clean( $v );
				return '' === $v || wc_product_has_unique_sku( $t->post->ID, $v ) ? $v : no( 'value', 'Another product has this SKU.' );
			}
			return 'title' === $name ? ( current_user_can( 'unfiltered_html' ) ? $v : wp_kses( $v, 'data' ) ) : sanitize_textarea_field( $v );
		case 'rich':
		case 'blocks':
			return ! is_string( $v ) ? $bad : ( current_user_can( 'unfiltered_html' ) ? $v : wp_unslash( wp_filter_post_kses( wp_slash( $v ) ) ) );
		case 'number':
			if ( 'stock' === $name && is_product( $t ) ) {
				return is_numeric( $v ) ? (int) $v : $bad;
			}
			return is_numeric( $v ) ? $v + 0 : ( '' === $v || null === $v ? '' : $bad );
		case 'color':
			return is_string( $v ) && ( Style\is_color( $v ) || '' === $v && 0 === strpos( $name, 'acf:' ) ) ? $v : $bad;
		case 'yes':
			return (bool) $v;
		case 'price':
			if ( '' === $v || null === $v ) {
				return '';
			}
			return is_numeric( $v ) && $v >= 0 ? wc_format_decimal( $v ) : $bad;
		case 'image':
			return ! $v ? 0 : ( wp_attachment_is_image( (int) $v ) ? (int) $v : no( 'value', 'This picture is not in the library of the site.' ) );
		case 'link':
			return '' === $v ? '' : ( is_string( $v ) && esc_url_raw( $v, array( 'http', 'https', 'mailto', 'tel' ) ) ? esc_url_raw( $v ) : $bad );
		case 'date':
			return is_string( $v ) && preg_match( '/^(\d{8})?$/', $v ) ? $v : $bad;
		case 'moment':
			return is_string( $v ) && preg_match( '/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)?$/', $v ) ? $v : $bad;
		case 'several':
			$v = is_array( $v ) ? array_values( array_unique( array_map( 'strval', array_filter( $v, 'is_scalar' ) ) ) ) : array( null );
			return array_diff( $v, array_map( 'strval', array_keys( (array) $f[3] ) ) ) ? $bad : $v;
		case 'pictures':
			$v = is_array( $v ) ? array_values( array_unique( array_map( 'intval', $v ) ) ) : array( 0 );
			foreach ( $v as $id ) {
				if ( ! wp_attachment_is_image( $id ) ) {
					return no( 'value', 'This picture is not in the library of the site.' );
				}
			}
			return $v;
		case 'posts':
			$v = is_array( $v ) ? array_values( array_unique( array_map( 'intval', $v ) ) ) : array( 0 );
			// Those that were there and are not for this person: they were not told, so they are not lost here.
			foreach ( array_diff( $f[2], $v ) as $id ) {
				if ( get_post( $id ) && ! current_user_can( 'read_post', $id ) ) {
					$v[] = $id;
				}
			}
			foreach ( array_diff( $v, $f[2] ) as $id ) {
				$p = $id ? get_post( $id ) : null;
				if ( ! $p || $id === $t->post->ID || ! empty( $more['from'] ) && ! in_array( $p->post_type, $more['from'], true ) || ! current_user_can( 'read_post', $id ) ) {
					return $bad;
				}
			}
			return $v;
		case 'choice':
			$all = 'status' === $name ? array( 'draft' => 1, 'publish' => 1 ) : (array) $f[3];
			return is_scalar( $v ) && ( isset( $all[ $v ] ) || '' === $v && 'status' !== $name ) ? (string) $v : $bad;
		case 'refs':
			$tax = substr( $name, 6 );
			$v   = array_values( array_unique( array_map( 'intval', (array) $v ) ) );
			foreach ( $v as $id ) {
				if ( ! term_exists( $id, $tax ) ) {
					return $bad;
				}
			}
			sort( $v );
			return $v;
		case 'look':
			return is_array( $v ) === is_array( $f[2] ) ? $v : $bad;
		case 'builder':
			return is_array( $v ) ? $v : $bad;
	}
	return $bad;
}

/** `20261231` as `2026-12-31`. */
function day( $d ) {
	return substr( $d, 0, 4 ) . '-' . substr( $d, 4, 2 ) . '-' . substr( $d, 6 );
}

/** Writes these values on the site itself. */
function write( $t, $values ) {
	if ( 'styles' === $t->type ) {
		$done = array_key_exists( 'look', $values ) ? Style\write( $values['look'] ) : true;
		return is_wp_error( $done ) ? $done : Elementor\write_site( $values );
	}
	if ( $t->template ) {
		return write_template( $t, $values['content'] );
	}
	$id   = $t->post->ID;
	$post = array();
	foreach ( array( 'title' => 'post_title', 'content' => 'post_content', 'excerpt' => 'post_excerpt', 'status' => 'post_status' ) as $name => $column ) {
		if ( array_key_exists( $name, $values ) ) {
			$post[ $column ] = $values[ $name ];
		}
	}
	if ( 'publish' === ( $post['post_status'] ?? '' ) && ! current_user_can( get_post_type_object( $t->type )->cap->publish_posts ) ) {
		return no( 'rights', 'You may prepare this one, not publish it.' );
	}
	foreach ( $values as $name => $v ) {
		if ( isset( builders()[ $name ] ) ) {
			$done = builders()[ $name ]['write']( $id, $v );
			if ( is_wp_error( $done ) ) {
				return $done;
			}
		} elseif ( 0 === strpos( $name, 'terms:' ) ) {
			wp_set_object_terms( $id, $v, substr( $name, 6 ) );
		} elseif ( 0 === strpos( $name, 'acf:' ) ) {
			Own\write( $id, $name, $v );
		} elseif ( 0 === strpos( $name, 'meta:' ) ) {
			update_post_meta( $id, wp_slash( substr( $name, 5 ) ), wp_slash( $v ) );
		} elseif ( 'picture' === $name && ! is_product( $t ) ) {
			if ( $v ) {
				set_post_thumbnail( $id, $v );
			} else {
				delete_post_thumbnail( $id );
			}
		}
	}
	if ( is_product( $t ) ) {
		$w = wc_get_product( $id );
		if ( isset( $values['regular_price'] ) || isset( $values['sale_price'] ) ) {
			$w->set_regular_price( $values['regular_price'] ?? $w->get_regular_price( 'edit' ) );
			$w->set_sale_price( $values['sale_price'] ?? $w->get_sale_price( 'edit' ) );
		}
		if ( isset( $values['sale_from'] ) ) {
			$w->set_date_on_sale_from( '' === $values['sale_from'] ? null : day( $values['sale_from'] ) );
		}
		if ( isset( $values['sale_to'] ) ) {
			$w->set_date_on_sale_to( '' === $values['sale_to'] ? null : day( $values['sale_to'] ) . 'T23:59:59' );
		}
		if ( isset( $values['picture'] ) ) {
			$w->set_image_id( $values['picture'] );
		}
		foreach ( array( 'gallery' => 'set_gallery_image_ids', 'upsells' => 'set_upsell_ids', 'cross_sells' => 'set_cross_sell_ids' ) as $name => $put ) {
			if ( isset( $values[ $name ] ) ) {
				$w->$put( $values[ $name ] );
			}
		}
		if ( isset( $values['sku'] ) ) {
			try {
				$w->set_sku( $values['sku'] );
			} catch ( \WC_Data_Exception $e ) {
				return no( 'value', 'Another product has this SKU.' );
			}
		}
		if ( isset( $values['stock'] ) && true === $w->get_manage_stock( 'edit' ) ) {
			$w->set_stock_quantity( $values['stock'] );
		}
		if ( isset( $values['stock_status'] ) ) {
			$w->set_stock_status( $values['stock_status'] );
		}
		// WooCommerce keeps its own copies of these, so it is told of them its own way.
		if ( isset( $values['title'] ) ) {
			$w->set_name( $values['title'] );
		}
		if ( isset( $values['content'] ) ) {
			$w->set_description( $values['content'] );
		}
		if ( isset( $values['excerpt'] ) ) {
			$w->set_short_description( $values['excerpt'] );
		}
		if ( isset( $values['status'] ) ) {
			$w->set_status( $values['status'] );
			if ( 'product_variation' === $t->type ) {
				Variants\moved( $w, $values['status'] );
			}
		}
		$w->save();
		if ( isset( $values['status'] ) && 'product_variation' === $t->type ) {
			\WC_Product_Variable::sync( $w->get_parent_id() );
		}
		return true;
	}
	if ( ! $post ) {
		clean_post_cache( $id );
		// Pages kept ready by a cache are made again when a page is updated: this tells of it.
		$done = wp_update_post( array( 'ID' => $id ), true );
	} else {
		$done = wp_update_post( wp_slash( array( 'ID' => $id ) + $post ), true );
	}
	return is_wp_error( $done ) ? $done : true;
}
/** `null` takes the template back to the file of the theme. */
function write_template( $t, $content ) {
	if ( null === $content ) {
		if ( $t->post ) {
			wp_delete_post( $t->post->ID, true );
		}
		return true;
	}
	if ( $t->post ) {
		$done = wp_update_post( wp_slash( array( 'ID' => $t->post->ID, 'post_content' => $content ) ), true );
		return is_wp_error( $done ) ? $done : true;
	}
	$x    = $t->template;
	$tax  = array( 'wp_theme' => $x->theme );
	$meta = array( 'origin' => $x->source );
	if ( 'wp_template_part' === $t->type ) {
		$tax['wp_template_part_area'] = $x->area;
	} elseif ( ! empty( $x->is_custom ) ) {
		$meta['is_wp_suggestion'] = false;
	}
	$done = wp_insert_post( wp_slash( array(
		'post_type'    => $t->type,
		'post_status'  => 'publish',
		'post_name'    => $x->slug,
		'post_title'   => $x->title,
		'post_excerpt' => $x->description,
		'post_content' => $content,
		'tax_input'    => $tax,
		'meta_input'   => $meta,
	) ), true );
	if ( is_wp_error( $done ) ) {
		return $done;
	}
	// `tax_input` is not taken from a person who may not name terms.
	foreach ( $tax as $name => $term ) {
		wp_set_object_terms( $done, $term, $name );
	}
	return true;
}

/** An address of the site for this one, if it has one. */
function address( $t ) {
	if ( ! $t->post || $t->template ) {
		return null;
	}
	if ( 'product_variation' === $t->type ) {
		return get_permalink( $t->post->post_parent ) ?: null;
	}
	return is_post_type_viewable( $t->type ) ? ( get_permalink( $t->post ) ?: null ) : null;
}
/** Where WordPress lets this person write it, if it has such a page: a variation is written with its product. */
function written_at( $t ) {
	if ( ! $t->post || $t->template || 'styles' === $t->type ) {
		return null;
	}
	return get_edit_post_link( 'product_variation' === $t->type ? $t->post->post_parent : $t->post->ID, 'raw' ) ?: null;
}
function brief( $t ) {
	$p = $t->post;
	return array(
		'id'       => $t->ref,
		'type'     => $t->type,
		'title'    => name( $t ),
		'status'   => $t->template || ! $p ? 'publish' : $p->post_status,
		'url'      => address( $t ),
		'modified' => $p && $p->post_modified_gmt ? mysql_to_rfc3339( $p->post_modified_gmt ) . 'Z' : null,
		'editor'   => editor( $t ),
		'waiting'  => (bool) Changes\waiting( $t->ref ),
		'language' => $p ? Own\language( $p->ID ) : '',
	);
}
function of_picture( $id ) {
	$url = $id ? wp_get_attachment_url( $id ) : '';
	return $url ? array( 'id' => (int) $id, 'url' => $url, 'alt' => (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) ) : null;
}
/** Which state of a target something was said about. */
function version( $values ) {
	// A sale moves the stock at any time: it says nothing of the page. Publishing looks at it for itself.
	unset( $values['stock'], $values['stock_status'] );
	return substr( hash( 'sha256', wp_json_encode( $values ) ), 0, 16 );
}

/** The pieces of the page itself, whichever tool wrote it. */
function pieces( $t, $values ) {
	foreach ( builders() as $name => $b ) {
		if ( isset( $values[ $name ] ) ) {
			return $b['pieces']( $values[ $name ] );
		}
	}
	return isset( $values['content'] ) ? Blocks\pieces( $values['content'] ) : array();
}
/** One target as it will be with what waits, field by field and piece by piece. */
function read( $t, $whole ) {
	$fields = fields( $t );
	$now    = Changes\after( $t, values( $t ) );
	$out    = brief( $t ) + array( 'edit' => written_at( $t ), 'version' => version( $now ), 'fields' => array(), 'pieces' => pieces( $t, $now ) );
	foreach ( $fields as $name => $f ) {
		// The page itself is told by its pieces. One in blocks is also a text to write, as WordPress keeps it.
		if ( in_array( $f[1], array( 'builder', 'look' ), true ) || 'blocks' === $f[1] && $t->template ) {
			continue;
		}
		$one = array( 'name' => $name, 'label' => $f[0], 'kind' => $f[1], 'value' => $now[ $name ] );
		if ( 'blocks' === $f[1] ) {
			$one['kind']  = 'rich';
			$one['value'] = '' === trim( $now[ $name ] ) ? "<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->" : $now[ $name ];
		}
		if ( 'image' === $f[1] ) {
			$one['value'] = of_picture( $now[ $name ] );
		} elseif ( 'refs' === $f[1] ) {
			$one['value'] = array_map( static function ( $id ) {
				$term = get_term( $id );
				return array( 'id' => $id, 'title' => $term instanceof \WP_Term ? $term->name : '' );
			}, $now[ $name ] );
		} elseif ( 'pictures' === $f[1] ) {
			$one['value'] = array_values( array_filter( array_map( __NAMESPACE__ . '\\of_picture', $now[ $name ] ) ) );
		} elseif ( 'posts' === $f[1] ) {
			// One that is gone, or that is not for this person, is not told: `lost` says how many.
			$all          = array_filter( $now[ $name ], static function ( $id ) {
				return get_post( $id ) && current_user_can( 'read_post', $id );
			} );
			$one['value'] = array_map( static function ( $id ) {
				return array( 'id' => $id, 'title' => get_the_title( $id ) );
			}, array_values( $all ) );
			$one['lost']  = count( $now[ $name ] ) - count( $all );
		} elseif ( 'price' === $f[1] ) {
			$one['currency'] = get_woocommerce_currency();
		}
		if ( ! empty( $f[3] ) ) {
			$one['choices'] = $f[3];
		}
		$out['fields'][] = $one + ( $f[4] ?? array() );
	}
	$out += Own\languages( $t );
	$out['touches'] = touches( $t );
	if ( $whole && isset( $now['content'] ) ) {
		$out['content'] = $now['content'];
		$out['blocks']  = Blocks\is_blocks( $now['content'] ) ? Blocks\outline( Blocks\parsed( $now['content'] ) ) : array();
	}
	foreach ( $whole ? builders() : array() as $name => $b ) {
		if ( isset( $now[ $name ] ) ) {
			$out['blocks']     = $b['outline']( $now[ $name ] );
			$out['properties'] = $b['properties']();
		}
	}
	if ( isset( $now['look'] ) ) {
		$out['look'] = $now['look'];
	}
	if ( is_product( $t ) && 'product' === $t->type ) {
		$w               = wc_get_product( $t->post->ID );
		$out['variants'] = $w->is_type( 'variable' ) ? array_values( array_filter( array_map( __NAMESPACE__ . '\\variant', Variants\all( $w ) ) ) ) : array();
		// All that a variant can be made of, whether or not one has it.
		$out['options'] = array();
		$drafts         = array_filter( array_map( 'wc_get_product', $w->is_type( 'variable' ) ? Variants\drafts( $w->get_id() ) : array() ) );
		foreach ( $w->is_type( 'variable' ) ? $w->get_variation_attributes() : array() as $name => $slugs ) {
			foreach ( $drafts as $one ) {
				$slugs[] = $one->get_attributes( 'edit' )[ sanitize_title( $name ) ] ?? '';
			}
			$slugs            = array_unique( array_filter( $slugs, 'strlen' ) );
			$out['options'][] = array(
				'name'   => wc_attribute_label( $name, $w ),
				'values' => array_values( array_map( static function ( $slug ) use ( $name ) {
					$term = taxonomy_exists( $name ) ? get_term_by( 'slug', $slug, $name ) : null;
					return $term ? $term->name : (string) $slug;
				}, $slugs ) ),
			);
		}
	}
	return $out;
}

/** One size, one colour of a product, with what waits for it. Its other fields are read by its number. */
function variant( $id ) {
	$w = wc_get_product( $id );
	$t = target( $id );
	if ( ! $w || is_wp_error( $t ) ) {
		return null;
	}
	$now     = Changes\after( $t, values( $t ) );
	$options = array();
	foreach ( $w->get_variation_attributes( false ) as $name => $value ) {
		$term      = taxonomy_exists( $name ) && '' !== $value ? get_term_by( 'slug', $value, $name ) : null;
		// Without a value, it is for any of them.
		$options[] = array( 'name' => wc_attribute_label( $name, $w ), 'value' => $term ? $term->name : (string) $value );
	}
	$sale = $now['sale_price'];
	return array(
		'id'            => (string) $id,
		'title'         => wc_get_formatted_variation( $w, true, false ),
		'options'       => $options,
		'price'         => '' !== $sale ? $sale : $now['regular_price'],
		'regular_price' => $now['regular_price'],
		'currency'      => get_woocommerce_currency(),
		// Without its own, it shows that of its product; `inherits` says which of these are not its own.
		'picture'       => of_picture( $now['picture'] ? $now['picture'] : (int) get_post_thumbnail_id( $w->get_parent_id() ) ),
		'inherits'      => array_keys( array_filter( array( 'picture' => ! $now['picture'], 'sku' => '' === $now['sku'], 'stock' => 'parent' === $w->get_manage_stock() ) ) ),
		'sku'           => $now['sku'],
		// null: not counted.
		'stock'         => $now['stock'] ?? ( 'parent' === $w->get_manage_stock() ? (int) $w->get_stock_quantity() : null ),
		'sold_out'      => isset( $now['stock'] ) ? $now['stock'] <= 0 && ! $w->backorders_allowed() : 'outofstock' === ( $now['stock_status'] ?? $w->get_stock_status() ),
		'hidden'        => 'publish' !== $t->post->post_status,
		'waiting'       => (bool) Changes\waiting( $t->ref ),
	);
}

/** How many pages a change here shows on; null when it is on every page, or nearly. */
function touches( $t ) {
	global $wpdb;
	if ( 'styles' === $t->type || 'wp_navigation' === $t->type ) {
		return null;
	}
	$many = static function ( $type ) {
		return post_type_exists( $type ) ? (int) wp_count_posts( $type )->publish : 0;
	};
	$of   = static function ( $slug ) use ( $many, $wpdb ) {
		$chosen = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_wp_page_template' AND m.meta_value = %s AND p.post_status = 'publish'", $slug ) ); // phpcs:ignore WordPress.DB
		if ( 'single' === $slug ) {
			return $many( 'post' );
		}
		if ( preg_match( '/^single-([a-z0-9_-]+)$/', $slug, $m ) && post_type_exists( $m[1] ) ) {
			return $many( $m[1] );
		}
		if ( 'page' === $slug ) {
			$other = (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_wp_page_template' AND m.meta_value NOT IN ('', 'default') AND p.post_status = 'publish' AND p.post_type = 'page'" ); // phpcs:ignore WordPress.DB
			return max( 0, $many( 'page' ) - $other );
		}
		return $chosen ? $chosen : 1;
	};
	if ( 'wp_template' === $t->type ) {
		return $of( $t->template->slug );
	}
	if ( 'wp_template_part' === $t->type ) {
		$n = 0;
		foreach ( get_block_templates() as $x ) {
			if ( false !== strpos( $x->content, '"slug":"' . $t->template->slug . '"' ) ) {
				// The one that serves whatever has none of its own.
				if ( 'index' === $x->slug ) {
					return null;
				}
				$n += $of( $x->slug );
			}
		}
		return $n;
	}
	if ( 0 === strpos( $t->type, 'elementor_' ) ) {
		return Elementor\touches( $t->post->ID, $t->type );
	}
	if ( 'wp_block' === $t->type ) {
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_status = 'publish' AND ( post_content LIKE %s OR post_content LIKE %s )", '%"ref":' . $t->post->ID . '}%', '%"ref":' . $t->post->ID . ',%' ) ); // phpcs:ignore WordPress.DB
	}
	return 1;
}

/** What a content can be filed under: categories, tags. */
function listed_terms( $name, $search, $page ) {
	$tax = get_taxonomy( $name );
	if ( ! $tax || ! $tax->show_ui || ! $tax->show_in_rest || ! current_user_can( $tax->cap->assign_terms ) ) {
		return no( 'type', "This site has no \"$name\" one can choose from." );
	}
	$ask   = array( 'taxonomy' => $name, 'hide_empty' => false, 'search' => $search );
	$total = (int) wp_count_terms( $ask );
	return array(
		'items' => array_map( static function ( $term ) use ( $name ) {
			return array( 'id' => (string) $term->term_id, 'type' => "terms:$name", 'title' => $term->name, 'status' => 'publish', 'count' => $term->count, 'language' => Own\language( $term->term_id, true ) );
		}, get_terms( $ask + array( 'number' => PER_PAGE, 'offset' => PER_PAGE * ( max( 1, $page ) - 1 ) ) ) ),
		'page'  => max( 1, $page ),
		'pages' => (int) ceil( $total / PER_PAGE ),
		'total' => $total,
	);
}
function listed( $type, $search, $page ) {
	if ( is_hidden( $type ) ) {
		return not_shown();
	}
	if ( in_array( $type, TEMPLATES, true ) ) {
		if ( ! current_user_can( 'edit_theme_options' ) ) {
			return no( 'rights', 'You may not change the templates of this site.' );
		}
		$all = array();
		foreach ( get_block_templates( array(), $type ) as $x ) {
			if ( '' === $search || false !== stripos( $x->title . ' ' . $x->slug, $search ) ) {
				$t = target( "$type:{$x->id}" );
				if ( ! is_wp_error( $t ) ) {
					$all[] = brief( $t );
				}
			}
		}
		return array( 'items' => $all, 'page' => 1, 'pages' => 1, 'total' => count( $all ) );
	}
	if ( 0 === strpos( $type, 'terms:' ) ) {
		return listed_terms( substr( $type, 6 ), $search, $page );
	}
	if ( ! isset( types()[ $type ] ) ) {
		return no( 'type', "This site has no \"$type\" one can change. `site` gives the types there are." );
	}
	$q   = new \WP_Query( array(
		'post_type'        => $type,
		'post_status'      => array( 'publish', 'draft', 'pending', 'future', 'private' ),
		'perm'             => 'editable',
		's'                => $search,
		'paged'            => max( 1, $page ),
		'posts_per_page'   => PER_PAGE,
		'orderby'          => 'page' === $type ? array( 'menu_order' => 'ASC', 'title' => 'ASC' ) : 'modified',
		'suppress_filters' => false,
	) );
	$all = array();
	foreach ( $q->posts as $p ) {
		$t = target( $p->ID );
		if ( is_wp_error( $t ) ) {
			continue;
		}
		$one = brief( $t ) + array( 'picture' => of_picture( (int) get_post_meta( $p->ID, '_thumbnail_id', true ) ) );
		if ( is_product( $t ) ) {
			$w                    = wc_get_product( $p->ID );
			$one['price']         = $w ? $w->get_price( 'edit' ) : '';
			$one['regular_price'] = $w ? $w->get_regular_price( 'edit' ) : '';
			$one['currency']      = get_woocommerce_currency();
			$one['about']         = $w ? $w->get_short_description() : '';
			$one['sold_out']      = $w ? ! $w->is_in_stock() : false;
		}
		$all[] = $one;
	}
	return array( 'items' => $all, 'page' => max( 1, $page ), 'pages' => (int) $q->max_num_pages, 'total' => (int) $q->found_posts );
}

/** Everything this person may change, one kind after the other, templates of the theme included. */
function kinds() {
	$all = array();
	foreach ( types() as $t ) {
		$n     = wp_count_posts( $t->name );
		$all[] = array( 'name' => $t->name, 'label' => $t->labels->name, 'count' => (int) $n->publish + (int) $n->draft, 'create' => current_user_can( $t->cap->create_posts ) );
	}
	$blocks = wp_is_block_theme();
	if ( current_user_can( 'edit_theme_options' ) && ( $blocks || current_theme_supports( 'block-template-parts' ) ) ) {
		foreach ( $blocks ? TEMPLATES : array( 'wp_template_part' ) as $type ) {
			$all[] = array( 'name' => $type, 'label' => get_post_type_object( $type )->labels->name, 'count' => count( get_block_templates( array(), $type ) ), 'create' => false );
		}
	}
	return $all;
}
/**
 * The kinds an administrator keeps out of the apps. It is not a right: each person keeps theirs in WordPress. What is
 * kept is what is hidden, so that a kind that comes later shows.
 */
function hidden() {
	$all = get_option( HIDDEN, array() );
	return is_array( $all ) ? $all : array();
}
function is_hidden( $type ) {
	return in_array( 'product_variation' === $type ? 'product' : $type, hidden(), true );
}
/** Shows these kinds and hides the others of the list; what the list did not have stays as it was. */
function show_only( $shown, $listed ) {
	update_option( HIDDEN, array_values( array_unique( array_merge( array_diff( hidden(), $listed ), array_diff( $listed, $shown ) ) ) ) );
}

/** What this site is, and what can be done with it from here. */
function site() {
	$types = array_values( array_filter( kinds(), static function ( $k ) {
		return ! is_hidden( $k['name'] );
	} ) );
	$theme  = wp_get_theme();
	$blocks = wp_is_block_theme();
	$look = wp_get_global_settings();
	$pick = static function ( $path, $keys ) use ( $look ) {
		$by  = _wp_array_get( $look, $path, array() );
		$all = $by['custom'] ?? $by['theme'] ?? array();
		return array_values( array_map( static function ( $one ) use ( $keys ) {
			return array_intersect_key( $one, array_flip( $keys ) );
		}, is_array( $all ) ? $all : array() ) );
	};
	return array(
		'tool'     => 'wordpress',
		'name'     => get_bloginfo( 'name' ),
		'url'      => home_url( '/' ),
		'icon'     => get_site_icon_url( 128 ) ?: null,
		'language' => get_bloginfo( 'language' ),
		'version'  => get_bloginfo( 'version' ),
		'plugin'   => KALKA_VERSION,
		'theme'    => array( 'name' => $theme->get( 'Name' ), 'blocks' => $blocks ),
		'shop'     => has_shop() ? array( 'currency' => get_woocommerce_currency(), 'decimals' => wc_get_price_decimals() ) : null,
		'builders' => array_keys( builders() ),
		// What a new page can be made with, beside WordPress itself: `create` takes `page+elementor`.
		'makers'   => makers(),
		'person'   => wp_get_current_user()->display_name,
		'can'      => array(
			'write'   => true,
			'publish' => \Kalka\Keys\may_publish() && current_user_can( 'publish_posts' ),
			'upload'  => current_user_can( 'upload_files' ),
			'restyle' => current_user_can( 'edit_theme_options' ),
		),
		'types'    => $types,
		'colors'   => array_merge( $pick( array( 'color', 'palette' ), array( 'name', 'slug', 'color' ) ), Elementor\tokens( 'color' ) ),
		'fonts'    => array_merge( $pick( array( 'typography', 'fontFamilies' ), array( 'name', 'slug', 'fontFamily' ) ), Elementor\tokens( 'font' ) ),
		'waiting'  => count( Changes\listed( 'waiting' ) ),
	);
}

// ---- a page that comes from a design

const BLANK = 'kalka-blank';

/** What a new page can be made with, beside WordPress as it is. */
function makers() {
	$out = array();
	if ( wp_is_block_theme() && ! is_hidden( 'page' ) && ( current_user_can( 'edit_theme_options' ) || get_block_template( get_stylesheet() . '//' . BLANK ) ) ) {
		$out[] = array( 'id' => 'page+blank', 'maker' => 'blank', 'name' => 'Blank page' );
	}
	if ( \Kalka\Elementor\here() && ! is_hidden( 'page' ) ) {
		$out[] = array( 'id' => 'page+elementor', 'maker' => 'elementor', 'name' => 'Elementor' );
	}
	return $out;
}
/**
 * Gives a page the top and the foot of the site and nothing else: no title, and all the width. It is a template of
 * the site like those one makes in its editor: it can be changed there, and it stays when the plugin goes.
 */
function blank( $id ) {
	$all = get_stylesheet() . '//';
	if ( ! get_block_template( $all . BLANK ) ) {
		if ( ! current_user_can( 'edit_theme_options' ) ) {
			return;
		}
		$from = get_block_template( $all . 'page' );
		$from = $from ? $from : get_block_template( $all . 'index' );
		$top  = '';
		$foot = '';
		$seen = false;
		$walk = static function ( $blocks ) use ( &$walk, &$top, &$foot, &$seen ) {
			foreach ( $blocks as $b ) {
				if ( 'core/template-part' === $b['blockName'] ) {
					// What stands beside the words of a page, such as a sidebar, is none of these.
					$tag = $b['attrs']['tagName'] ?? $b['attrs']['area'] ?? '';
					$tag = $tag ? $tag : ( $seen ? 'footer' : 'header' );
					if ( 'header' === $tag && ! $seen ) {
						$top .= serialize_block( $b );
					} elseif ( 'footer' === $tag && $seen ) {
						$foot .= serialize_block( $b );
					}
				}
				$seen = $seen || in_array( $b['blockName'], array( 'core/post-content', 'core/query' ), true );
				$walk( $b['innerBlocks'] );
			}
		};
		$walk( $from ? \Kalka\Blocks\parsed( $from->content ) : array() );
		$new = wp_insert_post( wp_slash( array(
			'post_type'    => 'wp_template',
			'post_status'  => 'publish',
			'post_name'    => BLANK,
			'post_title'   => __( 'Blank page', 'kalka' ),
			'post_content' => "$top\n\n<!-- wp:group {\"tagName\":\"main\",\"style\":{\"spacing\":{\"margin\":{\"top\":\"0\",\"bottom\":\"0\"}}}} -->\n<main class=\"wp-block-group\" style=\"margin-top:0;margin-bottom:0\"><!-- wp:post-content /--></main>\n<!-- /wp:group -->\n\n$foot",
			'tax_input'    => array( 'wp_theme' => array( get_stylesheet() ) ),
		) ), true );
		if ( is_wp_error( $new ) ) {
			return;
		}
		wp_set_object_terms( $new, get_stylesheet(), 'wp_theme' );
	}
	update_post_meta( $id, '_wp_page_template', BLANK );
}
