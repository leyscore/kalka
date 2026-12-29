<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * What waits, and what was published from here. The site a visitor sees does not move while a change waits: it is kept
 * in a table of its own, with how things were before, so that it can be taken back.
 *
 * One change waits for one target at most: the next ones add to it.
 */

namespace Kalka\Changes;

use Kalka\Blocks;
use Kalka\Content;
use Kalka\Elementor;
use Kalka\Keys;
use Kalka\Style;
use Kalka\Variants;

defined( 'ABSPATH' ) || exit;

const TABLE = 1;
/** What was published and can still be undone, at most: older ones are forgotten. */
const KEPT  = 500;

function table() {
	global $wpdb;
	return $wpdb->prefix . 'kalka_changes';
}
function make_table() {
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta( 'CREATE TABLE ' . table() . " (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  target varchar(191) NOT NULL,
  title text NOT NULL,
  state varchar(20) NOT NULL,
  person bigint(20) unsigned NOT NULL,
  app varchar(100) NOT NULL,
  made datetime NOT NULL,
  live datetime DEFAULT NULL,
  old longtext NOT NULL,
  new longtext NOT NULL,
  PRIMARY KEY  (id),
  KEY target (target),
  KEY state (state)
) " . $wpdb->get_charset_collate() . ';' );
	update_option( 'kalka_table', TABLE );
}
/** The plugin can be put there without being activated on each site of a network. */
function ready() {
	if ( (int) get_option( 'kalka_table' ) !== TABLE ) {
		make_table();
	}
}

/** Runs this with the site as it is, whatever a preview shows. */
function without( $f ) {
	$was     = Off::$on;
	Off::$on = true;
	try {
		return $f();
	} finally {
		Off::$on = $was;
	}
}
final class Off {
	public static $on = false;
}

// phpcs:disable WordPress.DB.PreparedSQL, WordPress.DB.DirectDatabaseQuery -- the table is ours, and its name is no input.
function row( $r ) {
	if ( ! $r ) {
		return null;
	}
	$r->id  = (int) $r->id;
	$r->old = json_decode( $r->old, true );
	$r->new = json_decode( $r->new, true );
	return $r;
}
function waiting( $ref ) {
	global $wpdb;
	ready();
	return row( $wpdb->get_row( $wpdb->prepare( "SELECT * FROM %i WHERE state = 'waiting' AND target = %s", table(), $ref ) ) );
}
function one( $id ) {
	global $wpdb;
	ready();
	return row( $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM %i WHERE id = %d', table(), $id ) ) );
}
function listed( $state, $most = 100 ) {
	global $wpdb;
	ready();
	mend();
	$asks = 'live' === $state
		? $wpdb->prepare( 'SELECT * FROM %i WHERE state = %s ORDER BY live DESC, id DESC LIMIT %d', table(), $state, $most )
		: $wpdb->prepare( 'SELECT * FROM %i WHERE state = %s ORDER BY id DESC LIMIT %d', table(), $state, $most );
	return array_map( __NAMESPACE__ . '\\row', $wpdb->get_results( $asks ) );
}
/** Moves a change to another state, if nobody else has just done so. */
function moved( $c, $to, $more = array() ) {
	global $wpdb;
	return 1 === $wpdb->update( table(), array( 'state' => $to ) + $more, array( 'id' => $c->id, 'state' => $c->state ) );
}
// phpcs:enable

/** What was being published when the site stopped short: looks at what is there, and says where it is. */
function mend() {
	global $wpdb;
	$ids = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM %i WHERE state = 'moving' AND live < %s", table(), gmdate( 'Y-m-d H:i:s', time() - 2 * MINUTE_IN_SECONDS ) ) ); // phpcs:ignore WordPress.DB
	foreach ( $ids as $id ) {
		$c = one( $id );
		$t = Content\target( $c->target );
		if ( is_wp_error( $t ) ) {
			continue;
		}
		$live = array_intersect_key( Content\values( $t ), $c->new );
		$all  = true;
		foreach ( $c->new as $name => $v ) {
			$all = $all && same( $v, $live[ $name ] ?? null );
		}
		// Half done, it waits: publishing again does the rest, and undoing gives back all of it.
		moved( $c, $all ? 'live' : 'waiting' );
	}
}
/** These values with what waits for the target. */
function after( $t, $values ) {
	$c = waiting( $t->ref );
	return $c ? array_merge( $values, array_intersect_key( $c->new, $values ) ) : $values;
}
function same( $a, $b ) {
	return wp_json_encode( $a ) === wp_json_encode( $b );
}
function told( $c ) {
	$who = get_userdata( (int) $c->person );
	return array(
		'change' => $c->id,
		'id'     => $c->target,
		'title'  => $c->title,
		'state'  => $c->state,
		'fields' => array_keys( $c->new ),
		'by'     => $who ? $who->display_name : '',
		'app'    => $c->app,
		'made'   => mysql_to_rfc3339( $c->made ) . 'Z',
		'live'   => $c->live ? mysql_to_rfc3339( $c->live ) . 'Z' : null,
	);
}

/**
 * Prepares a change.
 *
 * @param object $t       What it is about.
 * @param array  $values  New values, by the name of their field.
 * @param array  $pieces  Pieces of the page: `at`, and `html` or `image`.
 * @param string $version The state these pieces were read in: their places mean nothing in another.
 */
function prepare( $t, $values, $pieces, $version, $looks = array(), $colors = array() ) {
	global $wpdb;
	$fields = Content\fields( $t );
	$live   = Content\values( $t );
	$c      = waiting( $t->ref );
	$now    = after( $t, $live );
	if ( null !== $version && Content\version( $now ) !== $version ) {
		return Content\no( 'version', 'This page has changed since you read it. Read it again.' );
	}
	if ( $pieces && null === $version ) {
		return Content\no( 'version', 'Give the version you read: places are only true for that one.' );
	}
	if ( $looks || $colors ) {
		if ( ! isset( $now['look'] ) ) {
			return Content\no( 'place', 'The looks of a whole site are changed with the id `styles`.' );
		}
		$shared = Elementor\everywhere( $now, $looks, $colors );
		if ( is_wp_error( $shared ) ) {
			return $shared;
		}
		$values += $shared;
		$look    = $looks || $colors ? Style\everywhere( $now['look'], $looks, $colors ) : $now['look'];
		if ( is_wp_error( $look ) ) {
			return $look;
		}
		if ( ! same( $look, $now['look'] ) ) {
			$values['look'] = $look;
		}
	}
	if ( $pieces ) {
		$home = 'content';
		$new  = null;
		foreach ( Content\builders() as $name => $b ) {
			if ( isset( $now[ $name ] ) ) {
				$home = $name;
				$new  = $b['changed']( $now[ $name ], $pieces, $t, $values + $now );
			}
		}
		if ( null === $new ) {
			if ( ! isset( $now['content'] ) ) {
				return Content\no( 'place', 'This one has no page to change.' );
			}
			$new = Blocks\changed( $now['content'], $pieces, $t, $values + $now );
		}
		if ( is_wp_error( $new ) ) {
			return $new;
		}
		$values[ $home ] = $new;
	}
	$old = $c ? $c->old : array();
	$new = $c ? $c->new : array();
	foreach ( $values as $name => $v ) {
		if ( ! isset( $fields[ $name ] ) ) {
			return Content\no( 'field', "There is no field \"$name\" here that can be changed." );
		}
		$v = Content\checked( $t, $name, $fields[ $name ], $v );
		if ( is_wp_error( $v ) ) {
			return $v;
		}
		if ( ! array_key_exists( $name, $old ) ) {
			$old[ $name ] = $live[ $name ];
		}
		$new[ $name ] = $v;
		// Put back as it was: nothing waits for this field any more.
		if ( same( $v, $old[ $name ] ) && same( $old[ $name ], $live[ $name ] ) ) {
			unset( $new[ $name ], $old[ $name ] );
		}
	}
	$prices = $new + $live;
	if ( isset( $prices['sale_price'] ) && '' !== $prices['sale_price'] && ( '' === $prices['regular_price'] || (float) $prices['sale_price'] >= (float) $prices['regular_price'] ) ) {
		return Content\no( 'value', 'The sale price must be lower than the regular price.' );
	}
	if ( ! $new ) {
		if ( $c ) {
			$wpdb->delete( table(), array( 'id' => $c->id ) ); // phpcs:ignore WordPress.DB
		}
		return null;
	}
	$row = array(
		'title'  => $new['title'] ?? Content\name( $t ),
		'person' => get_current_user_id(),
		'app'    => Keys\Now::$key ? Keys\Now::$key['name'] : '',
		'made'   => current_time( 'mysql', true ),
		'old'    => wp_json_encode( $old ),
		'new'    => wp_json_encode( $new ),
	);
	// phpcs:disable WordPress.DB
	$done = $c ? $wpdb->update( table(), $row, array( 'id' => $c->id, 'state' => 'waiting' ) ) : $wpdb->insert( table(), $row + array( 'target' => $t->ref, 'state' => 'waiting' ) );
	// phpcs:enable
	return false === $done ? Content\no( 'store', 'The site could not keep this change.' ) : waiting( $t->ref );
}

/** Who has this page open in WordPress now: what they save would erase what is written here. */
function busy( $t ) {
	if ( ! $t->post ) {
		return null;
	}
	require_once ABSPATH . 'wp-admin/includes/post.php';
	$who = wp_check_post_lock( $t->post->ID );
	$who = $who && get_current_user_id() !== $who ? get_userdata( $who ) : null;
	return $who ? $who->display_name : null;
}

/** Puts a change on the site. `$over`: even on what someone else wrote since. */
function publish( $c, $over = false ) {
	if ( 'waiting' !== $c->state ) {
		return Content\no( 'state', 'This change does not wait any more.' );
	}
	return put( $c, $c->old, $c->new, 'live', $over );
}
/** Takes a published change back. */
function undo( $c, $over = false ) {
	if ( 'live' !== $c->state ) {
		return Content\no( 'state', 'This change is not on the site.' );
	}
	return put( $c, $c->new, $c->old, 'undone', $over );
}
function put( $c, $from, $to, $state, $over ) {
	global $wpdb;
	if ( ! Keys\may_publish() ) {
		return Content\no( 'rights', 'This app may prepare changes, not publish them. Publish from the Kalka page of WordPress.' );
	}
	$t = Content\target( $c->target );
	if ( is_wp_error( $t ) ) {
		return $t;
	}
	// A draft is not on the site yet, but what is published is: it takes the right to.
	if ( $t->post && ! $t->template && 'styles' !== $t->type && ! current_user_can( get_post_type_object( $t->type )->cap->publish_posts ) ) {
		return Content\no( 'rights', 'You may prepare this one, not publish it.' );
	}
	$live = Content\values( $t );
	if ( ! $over ) {
		$who = busy( $t );
		if ( $who ) {
			return Content\no( 'busy', "$who is changing this page in WordPress now." );
		}
		foreach ( $from as $name => $v ) {
			if ( '_file' === $name ) {
				continue;
			}
			// What is already as it will be was put there by a try that was cut short, or by someone who had the same idea.
			if ( ! array_key_exists( $name, $live ) || ! same( $live[ $name ], $v ) && ! same( $live[ $name ], $to[ $name ] ?? null ) ) {
				return Content\no( 'conflict', 'This page was changed on the site since. Publish again to replace that, or discard this change.' );
			}
		}
	}
	if ( ! moved( $c, 'moving', array( 'live' => current_time( 'mysql', true ) ) ) ) {
		return Content\no( 'state', 'Someone has just done this.' );
	}
	$was_file = $t->template && ! $t->post;
	$values   = $to;
	// A template that was a file of the theme is one again: a copy would hide its next versions.
	if ( 'undone' === $state && $t->template && ! empty( $c->old['_file'] ) ) {
		$values = array( 'content' => null );
	}
	unset( $values['_file'] );
	$done     = Content\write( $t, $values );
	$c->state = 'moving';
	if ( is_wp_error( $done ) ) {
		moved( $c, 'live' === $state ? 'waiting' : 'live' );
		return $done;
	}
	$more = array( 'live' => current_time( 'mysql', true ) );
	if ( 'live' === $state ) {
		// As the site keeps it, which may not be letter for letter what it was given.
		$t2          = Content\target( $c->target );
		$kept        = is_wp_error( $t2 ) ? array() : Content\values( $t2 );
		$old         = array_intersect_key( $live, $c->new );
		foreach ( $old as $name => $v ) {
			$old[ $name ] = same( $v, $c->new[ $name ] ) ? $c->old[ $name ] : $v;
		}
		$more['new'] = wp_json_encode( array_merge( $c->new, array_intersect_key( $kept, $c->new ) ) );
		$more['old'] = wp_json_encode( $was_file ? $old + array( '_file' => true ) : $old );
	}
	moved( $c, $state, $more );
	// phpcs:ignore WordPress.DB
	$wpdb->query( $wpdb->prepare( "DELETE FROM %i WHERE state IN ('live','undone') AND id < %d", table(), $c->id - KEPT ) );
	if ( $t->template || in_array( $t->type, array( 'styles', 'wp_block', 'wp_navigation', 'product', 'elementor_library', 'elementor_component' ), true ) ) {
		freshen();
	}
	do_action( 'kalka_' . $state, $c->target );
	return one( $c->id );
}
/**
 * Empties the caches of pages. They make a page again by themselves when that page is written, not when what many
 * pages share is: a template, a menu, a pattern, the looks of the site, a product shown elsewhere.
 */
function freshen() {
	// WP Super Cache, WP Rocket, W3 Total Cache, Pantheon, WP Fastest Cache, SiteGround.
	foreach ( array( 'wp_cache_clear_cache', 'rocket_clean_domain', 'w3tc_flush_all', 'pantheon_wp_clear_edge_all', 'wpfc_clear_all_cache', 'sg_cachepress_purge_cache' ) as $f ) {
		if ( function_exists( $f ) ) {
			'wp_cache_clear_cache' === $f ? $f( is_multisite() ? get_current_blog_id() : 0 ) : $f();
		}
	}
	// LiteSpeed, Cache Enabler, Nginx Helper, Breeze, Hummingbird.
	foreach ( array( 'litespeed_purge_all', 'cache_enabler_clear_site_cache', 'rt_nginx_helper_purge_all', 'breeze_clear_all_cache', 'wphb_clear_page_cache' ) as $hook ) {
		do_action( $hook ); // phpcs:ignore WordPress.NamingConventions -- theirs.
	}
}
function drop( $c ) {
	if ( 'waiting' !== $c->state || ! moved( $c, 'dropped', array( 'old' => '{}', 'new' => '{}' ) ) ) {
		return false;
	}
	Variants\dropped( $c->target );
	unborn( $c->target );
	return true;
}
/** What a page Kalka made was at first. */
const BORN = '_kalka_born';
/** A page Kalka made and nobody touched goes to the trash with the change that made it: it would stay there, empty. */
function unborn( $ref ) {
	$born = ctype_digit( (string) $ref ) ? get_post_meta( (int) $ref, BORN, true ) : '';
	$t    = $born ? Content\target( $ref ) : null;
	if ( $t && ! is_wp_error( $t ) && $t->post && 'draft' === $t->post->post_status && Content\version( Content\values( $t ) ) === $born && current_user_can( 'delete_post', $t->post->ID ) ) {
		wp_trash_post( $t->post->ID );
	}
}
