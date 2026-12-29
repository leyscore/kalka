<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * The Kalka page of WordPress: what waits, what was published and can be undone, which contents show in Kalka, and the
 * apps that are connected. It looks like the app: `assets/kalka.css`.
 */

namespace Kalka\Admin;

use Kalka\Changes;
use Kalka\Content;
use Kalka\Keys;
use Kalka\Preview;

defined( 'ABSPATH' ) || exit;

const PAGE = 'kalka';
/** How many published changes show at first. */
const FEW  = 4;
/** The K of Kalka. */
const MARK = 'M14 14h22v72H14zM40 50 86 14v36zM86 50H40a46 36 0 0 0 46 36z';
/** Icons, drawn in lines on a square of 24. */
const ICONS = array(
	'eye'   => 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6',
	'trash' => 'M4 6.5h16M9.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.5M18 6.5l-.8 12a2 2 0 0 1-2 2H8.8a2 2 0 0 1-2-2L6 6.5M10 11v5M14 11v5',
);

add_action( 'admin_menu', static function () {
	$many = count( mine( 'waiting' ) );
	$hook = add_menu_page( 'Kalka', 'Kalka' . ( $many ? " <span class='awaiting-mod'>" . number_format_i18n( $many ) . '</span>' : '' ), 'edit_posts', PAGE, __NAMESPACE__ . '\\show', 'data:image/svg+xml;base64,' . base64_encode( '<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 92 92"><path fill="black" d="' . MARK . '"/></svg>' ), 59 );
	add_action( "load-$hook", __NAMESPACE__ . '\\act' );
	add_action( "load-$hook", static function () {
		dress( 'kalka-page' );
	} );
} );
add_filter( 'plugin_action_links_' . plugin_basename( KALKA_FILE ), static function ( $links ) {
	array_unshift( $links, '<a href="' . esc_url( admin_url( 'admin.php?page=' . PAGE ) ) . '">' . esc_html__( 'Open', 'kalka' ) . '</a>' );
	return $links;
} );

/** The changes of what this person may change, and that is still there. */
function mine( $state, $most = 100 ) {
	return array_values( array_filter( Changes\listed( $state, $most ), static function ( $c ) {
		return ! is_wp_error( Content\target( $c->target ) );
	} ) );
}
/** Gives a page the look of the app, and its body this class. */
function dress( $class ) {
	add_action( 'admin_enqueue_scripts', static function () {
		wp_enqueue_style( 'kalka', plugins_url( 'assets/kalka.css', KALKA_FILE ), array(), KALKA_VERSION );
		wp_enqueue_script( 'kalka', plugins_url( 'assets/kalka.js', KALKA_FILE ), array(), KALKA_VERSION, true );
	} );
	add_filter( 'admin_body_class', static function ( $all ) use ( $class ) {
		return "$all $class";
	} );
}
function mark() {
	echo '<svg class="mark" viewBox="14 14 72 72" fill="currentColor" aria-hidden="true"><path d="' . esc_attr( MARK ) . '"/></svg>';
}

/** Why something was refused, in the words of the person. */
function why( $e ) {
	switch ( $e->get_error_code() ) {
		case 'kalka_conflict':
			return __( 'This page was changed on the site since. Publish it again to replace that, or discard the change.', 'kalka' );
		case 'kalka_busy':
			return __( 'Someone is changing this page in WordPress right now. Try again when they are done.', 'kalka' );
		case 'kalka_rights':
			return __( 'Your account may not do this. Ask an administrator of the site.', 'kalka' );
		case 'kalka_state':
			return __( 'This was already done.', 'kalka' );
	}
	return $e->get_error_message();
}
function act() {
	if ( ! isset( $_SERVER['REQUEST_METHOD'] ) || 'POST' !== $_SERVER['REQUEST_METHOD'] ) {
		return;
	}
	check_admin_referer( 'kalka' );
	$do   = sanitize_key( $_POST['do'] ?? '' );
	$said = 'done';
	$id   = absint( $_POST['change'] ?? 0 );
	if ( 'leave' === $do ) {
		Keys\forget( get_current_user_id(), sanitize_key( $_POST['key'] ?? '' ) );
	} elseif ( 'show' === $do ) {
		$names = static function ( $of ) {
			// phpcs:ignore WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- asked above, and each is cleaned here.
			return array_map( 'sanitize_key', array_filter( (array) wp_unslash( $_POST[ $of ] ?? array() ), 'is_string' ) );
		};
		$may   = current_user_can( 'manage_options' );
		if ( $may ) {
			Content\show_only( $names( 'shown' ), $names( 'listed' ) );
		}
		if ( ! empty( $_POST['quiet'] ) ) {
			$may ? wp_send_json_success() : wp_send_json_error( null, 403 );
		}
		if ( ! $may ) {
			set_transient( 'kalka_said_' . get_current_user_id(), array( why( Content\no( 'rights', '' ) ), 'kalka_rights', 0 ), MINUTE_IN_SECONDS );
			$said = 'no';
		}
	} else {
		$c    = Changes\one( $id );
		$t    = $c ? Content\target( $c->target ) : new \WP_Error( 'kalka_state', '' );
		$over = ! empty( $_POST['over'] );
		if ( ! is_wp_error( $t ) ) {
			$t = 'publish' === $do ? Changes\publish( $c, $over ) : ( 'undo' === $do ? Changes\undo( $c, $over ) : ( 'discard' === $do ? Changes\drop( $c ) : null ) );
		}
		if ( is_wp_error( $t ) ) {
			set_transient( 'kalka_said_' . get_current_user_id(), array( why( $t ), $t->get_error_code(), $id ), MINUTE_IN_SECONDS );
			$said = 'no';
		}
	}
	wp_safe_redirect( add_query_arg( 'said', $said, admin_url( 'admin.php?page=' . PAGE ) ) );
	exit;
}

/** @param string $as how it looks: `go`, `full`, or the name of an icon, whose words then come on hover */
function button( $do, $words, $fields, $as = '' ) {
	echo '<form method="post">';
	wp_nonce_field( 'kalka', '_wpnonce', false );
	foreach ( $fields + array( 'do' => $do ) as $name => $v ) {
		echo '<input type="hidden" name="' . esc_attr( $name ) . '" value="' . esc_attr( $v ) . '">';
	}
	echo '<button ';
	face( $words, $as );
	echo '</button></form>';
}
/** The rest of the tag of a button or a link, and what is in it. */
function face( $words, $as = '' ) {
	if ( isset( ICONS[ $as ] ) ) {
		echo 'class="button-k icon" title="' . esc_attr( $words ) . '" aria-label="' . esc_attr( $words ) . '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' . esc_attr( ICONS[ $as ] ) . '"/></svg>';
	} else {
		echo 'class="button-k ' . esc_attr( $as ) . '">' . esc_html( $words );
	}
}
/** What was done, or not, as the app says it. */
function pill( $words, $good, $more = '' ) {
	echo '<div class="pill ' . ( $good ? 'done' : 'wrong' ) . esc_attr( $more ? " $more" : '' ) . '" role="' . ( $good ? 'status' : 'alert' ) . '"' . ( $more ? ' hidden' : '' ) . '><i><svg viewBox="0 0 20 20" aria-hidden="true"><path d="' . ( $good ? 'M6 10.4l2.7 2.7L14 7.6' : 'M10 5.5v5.5M10 14.2v.1' ) . '"/></svg></i>' . esc_html( $words ) . '</div>';
}
function names( $c, $t ) {
	$fields = Content\fields( $t );
	$all    = array();
	foreach ( array_keys( $c->new ) as $name ) {
		if ( isset( $fields[ $name ] ) ) {
			$all[] = $fields[ $name ][0];
		}
	}
	return implode( ', ', $all );
}
/** Before and after, line by line, as WordPress shows its revisions. */
function difference( $c, $t ) {
	$fields = Content\fields( $t );
	$plain  = static function ( $name, $v ) use ( $fields, $t ) {
		$kind = $fields[ $name ][1] ?? 'text';
		if ( 'image' === $kind ) {
			return $v ? basename( (string) wp_get_attachment_url( $v ) ) : '';
		}
		if ( 'styles' !== $t->type && ( 'blocks' === $kind || 'builder' === $kind ) ) {
			return implode( "\n", array_filter( array_map( static function ( $p ) {
				$said = isset( $p['image'] ) ? basename( $p['image']['url'] ) . ' ' . $p['image']['alt'] : wp_strip_all_tags( $p['html'] ?? '' );
				return trim( $said . ' ' . ( $p['link'] ?? '' ) );
			}, Content\pieces( $t, array( $name => $v ) ) ) ) );
		}
		if ( 'look' === $kind || 'builder' === $kind ) {
			return is_string( $v ) ? $v : wp_json_encode( $v, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		}
		if ( 'refs' === $kind ) {
			return implode( ', ', array_map( static function ( $id ) {
				$term = get_term( $id );
				return $term instanceof \WP_Term ? $term->name : $id;
			}, $v ) );
		}
		return is_scalar( $v ) ? (string) $v : wp_json_encode( $v );
	};
	$out = '';
	foreach ( $c->new as $name => $v ) {
		$old  = $plain( $name, $c->old[ $name ] ?? '' );
		$new  = $plain( $name, $v );
		$diff = wp_text_diff( $old, $new, array( 'show_split_view' => true ) );
		$out .= '<h3>' . esc_html( $fields[ $name ][0] ?? $name ) . '</h3>' . ( $diff ? $diff : '<p class="soft">' . esc_html__( 'Only the look of the page changes.', 'kalka' ) . '</p>' );
	}
	return $out;
}
function rows( $all, $live, $last ) {
	echo '<ul>';
	foreach ( $all as $c ) {
		$t = Content\target( $c->target );
		if ( is_wp_error( $t ) ) {
			continue;
		}
		$who  = get_userdata( (int) $c->person );
		$when = strtotime( ( $live ? $c->live : $c->made ) . ' UTC' );
		$sure = $last && (int) $last[2] === $c->id && in_array( $last[1], $live ? array( 'kalka_conflict' ) : array( 'kalka_conflict', 'kalka_busy' ), true );
		$with = array( 'change' => $c->id ) + ( $sure ? array( 'over' => 1 ) : array() );
		echo '<li class="row ' . ( $live ? 'one' : 'three' ) . '"><details><summary title="' . esc_attr__( 'See what changes', 'kalka' ) . '"><strong>' . esc_html( $c->title ? $c->title : __( '(no title)', 'kalka' ) ) . '</strong>';
		/* translators: 1: the name of a person, 2: a duration, such as "2 hours" */
		$by = sprintf( __( '%1$s, %2$s ago', 'kalka' ), $who ? $who->display_name : '?', human_time_diff( $when ) );
		echo '<span class="soft">' . esc_html( implode( ', ', array_filter( array( names( $c, $t ), $by ) ) ) ) . '</span></summary><div class="change">';
		echo difference( $c, $t ) . '</div></details><div class="does">'; // phpcs:ignore WordPress.Security.EscapeOutput -- made by wp_text_diff().
		if ( $live ) {
			button( 'undo', $sure ? __( 'Undo anyway', 'kalka' ) : __( 'Undo', 'kalka' ), $with );
		} else {
			$at = Content\address( $t );
			if ( 'draft' === ( $t->post->post_status ?? '' ) ) {
				$at = add_query_arg( array( 'p' => $t->post->ID, 'post_type' => $t->type ), home_url( '/' ) );
			}
			echo '<a target="_blank" href="' . esc_url( Preview\link( $at ? $at : home_url( '/' ) ) ) . '" ';
			face( __( 'Preview', 'kalka' ), 'eye' );
			echo '</a>';
			button( 'discard', __( 'Discard', 'kalka' ), array( 'change' => $c->id ), 'trash' );
			button( 'publish', $sure ? __( 'Publish anyway', 'kalka' ) : __( 'Publish', 'kalka' ), $with, 'go' );
		}
		echo '</div></li>';
	}
	echo '</ul>';
}
/** Which contents show in Kalka: for everyone, so only an administrator says it. */
function shows() {
	echo '<section><h2>' . esc_html__( 'What shows in Kalka', 'kalka' ) . '</h2><p class="soft">' . esc_html__( 'What you turn off is neither seen nor changed from Kalka. Nothing changes on your site.', 'kalka' ) . '</p>';
	echo '<form method="post" class="shows" action="' . esc_url( admin_url( 'admin.php?page=' . PAGE ) ) . '">';
	wp_nonce_field( 'kalka', '_wpnonce', false );
	echo '<input type="hidden" name="do" value="show"><ul class="kinds">';
	// What is written first, then what the pages are made of.
	$all  = Content\kinds();
	$made = static function ( $k ) {
		return in_array( $k['name'], array_merge( array( 'wp_block', 'wp_navigation' ), Content\TEMPLATES ), true );
	};
	foreach ( array_merge( array_filter( $all, static function ( $k ) use ( $made ) {
		return ! $made( $k );
	} ), array_filter( $all, $made ) ) as $k ) {
		echo '<li><label><span class="name">' . esc_html( $k['label'] ) . '</span><span class="many">' . esc_html( number_format_i18n( $k['count'] ) ) . '</span>';
		echo '<input type="hidden" name="listed[]" value="' . esc_attr( $k['name'] ) . '"><input type="checkbox" class="switch" role="switch" name="shown[]" value="' . esc_attr( $k['name'] ) . '"' . checked( ! Content\is_hidden( $k['name'] ), true, false ) . '></label></li>';
	}
	echo '</ul><p class="save"><button class="button-k go">' . esc_html__( 'Save', 'kalka' ) . '</button></p></form></section>';
	pill( __( 'This was not kept. Load the page again.', 'kalka' ), false, 'not-kept' );
}
function show() {
	$last = get_transient( 'kalka_said_' . get_current_user_id() );
	delete_transient( 'kalka_said_' . get_current_user_id() );
	echo '<div class="wrap kalka"><div class="top">';
	mark();
	// The notices of WordPress and of other plugins come after this line.
	echo '<h1>Kalka</h1></div><hr class="wp-header-end">';
	if ( $last ) {
		pill( $last[0], false );
	} elseif ( isset( $_GET['said'] ) && 'done' === $_GET['said'] ) { // phpcs:ignore WordPress.Security.NonceVerification -- only says it is done.
		pill( __( 'Done.', 'kalka' ), true );
	}
	$waiting = mine( 'waiting' );
	echo '<section><h2>' . esc_html__( 'Ready to publish', 'kalka' ) . '</h2><p class="soft">' . esc_html( $waiting ? __( 'Your visitors do not see these changes yet.', 'kalka' ) : __( 'Nothing is waiting. What you change in Kalka comes here first.', 'kalka' ) ) . '</p>';
	if ( $waiting ) {
		rows( $waiting, false, $last );
	}
	echo '</section>';
	$live = mine( 'live', 20 );
	if ( $live ) {
		echo '<section><h2>' . esc_html__( 'Published', 'kalka' ) . '</h2>';
		rows( array_slice( $live, 0, FEW ), true, $last );
		if ( count( $live ) > FEW ) {
			echo '<details class="more"><summary>' . esc_html__( 'Older', 'kalka' ) . '</summary>';
			rows( array_slice( $live, FEW ), true, $last );
			echo '</details>';
		}
		echo '</section>';
	}
	if ( current_user_can( 'manage_options' ) ) {
		shows();
	}
	echo '<section><h2>' . esc_html__( 'Connected apps', 'kalka' ) . '</h2>';
	$keys = Keys\all_of( get_current_user_id() );
	if ( ! $keys ) {
		/* translators: %s: the address of the site */
		echo '<p class="soft">' . esc_html( sprintf( __( 'No app is connected with your account. In Kalka, connect a WordPress site and give this address: %s', 'kalka' ), home_url() ) ) . '</p>';
	} else {
		echo '<ul>';
		foreach ( $keys as $id => $k ) {
			echo '<li class="row one"><div class="said"><strong>' . esc_html( $k['name'] ) . '</strong><span class="soft">' . esc_html( $k['publish'] ? __( 'Prepares changes and publishes them', 'kalka' ) : __( 'Prepares changes only', 'kalka' ) ) . '. ';
			/* translators: %s: a duration, such as "2 hours" */
			echo esc_html( sprintf( __( 'Used %s ago', 'kalka' ), human_time_diff( $k['used'] ) ) ) . '</span></div><div class="does">';
			button( 'leave', __( 'Disconnect', 'kalka' ), array( 'key' => $id ) );
			echo '</div></li>';
		}
		echo '</ul>';
	}
	echo '</section></div>';
}
