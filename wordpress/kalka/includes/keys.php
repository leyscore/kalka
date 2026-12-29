<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * The keys of the apps a person connected. A key opens Kalka's own address and nothing else of the site, with the
 * rights of that person and no more. Only what is needed to recognise a key is kept, never the key.
 */

namespace Kalka\Keys;

defined( 'ABSPATH' ) || exit;

const META   = 'kalka_keys';
const HOURS  = 8 * HOUR_IN_SECONDS;
const RENEW  = 90 * DAY_IN_SECONDS;
/** Two windows of an app may renew at the same moment: the last one still works for this long. */
const GRACE  = 60;
const MOST   = 20;
const ROUTE  = '/' . KALKA_API . '/mcp';

/** The key this request came with, once it is known to be good. */
final class Now {
	/** @var array|null */
	public static $key = null;
}

function chance() {
	return rtrim( strtr( base64_encode( random_bytes( 32 ) ), '+/', '-_' ), '=' );
}
function print_of( $secret ) {
	return hash( 'sha256', $secret );
}

function all_of( $user ) {
	$all = get_user_meta( $user, META, true );
	return is_array( $all ) ? array_filter( $all, static function ( $k ) {
		return $k['renew_until'] > time();
	} ) : array();
}
function keep( $user, $all ) {
	if ( $all ) {
		update_user_meta( $user, META, wp_slash( $all ) );
	} else {
		delete_user_meta( $user, META );
	}
}

/** A new pair for this key: what an app calls with, and what it renews that with. */
function give( $user, $id, $key ) {
	$token              = chance();
	$renew              = chance();
	$key['token']       = print_of( $token );
	$key['until']       = time() + HOURS;
	$key['renew']       = print_of( $renew );
	$key['renew_until'] = time() + RENEW;
	$all                = all_of( $user );
	$all[ $id ]         = $key;
	if ( count( $all ) > MOST ) {
		uasort( $all, static function ( $a, $b ) {
			return $b['used'] <=> $a['used'];
		} );
		$all = array_slice( $all, 0, MOST, true );
	}
	keep( $user, $all );
	return array(
		'access_token'  => "$user.$id.$token",
		'token_type'    => 'Bearer',
		'expires_in'    => HOURS,
		'refresh_token' => "$user.$id.$renew",
	);
}
function make( $user, $name, $publish ) {
	$id = substr( bin2hex( random_bytes( 6 ) ), 0, 12 );
	return give( $user, $id, array(
		'name'    => $name,
		'publish' => (bool) $publish,
		'made'    => time(),
		'used'    => time(),
		'last'    => '',
		'last_at' => 0,
	) );
}

/** The user, the key's name and its secret, from what an app sends. */
function parted( $sent ) {
	return preg_match( '/^(\d{1,20})\.([0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/', (string) $sent, $m ) ? array( (int) $m[1], $m[2], $m[3] ) : null;
}
function renewed( $sent ) {
	$p = parted( $sent );
	if ( ! $p ) {
		return null;
	}
	list( $user, $id, $secret ) = $p;
	$all = all_of( $user );
	$key = $all[ $id ] ?? null;
	if ( ! $key || ! get_userdata( $user ) ) {
		return null;
	}
	$print = print_of( $secret );
	if ( hash_equals( $key['renew'], $print ) ) {
		$key['last']    = $key['renew'];
		$key['last_at'] = time();
		return give( $user, $id, $key );
	}
	if ( $key['last'] && hash_equals( $key['last'], $print ) ) {
		if ( $key['last_at'] + GRACE > time() ) {
			return give( $user, $id, $key );
		}
		// It was used already, long ago: someone else may have it. Nobody goes on with this key.
		forget( $user, $id );
	}
	return null;
}
function forget( $user, $id ) {
	$all = all_of( $user );
	unset( $all[ $id ] );
	keep( $user, $all );
}
/** Forgets the key an app gives back, whichever half it sends. */
function given_back( $sent ) {
	$p = parted( $sent );
	if ( ! $p ) {
		return;
	}
	$key = all_of( $p[0] )[ $p[1] ] ?? null;
	if ( $key && ( hash_equals( $key['token'], print_of( $p[2] ) ) || hash_equals( $key['renew'], print_of( $p[2] ) ) ) ) {
		forget( $p[0], $p[1] );
	}
}

/** What the request holds as a key. Some servers take the usual header away, so an app may send it twice. */
function sent() {
	$own = sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_KALKA_KEY'] ?? '' ) );
	if ( $own ) {
		return $own;
	}
	$h = sanitize_text_field( wp_unslash( $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '' ) );
	if ( ! $h && function_exists( 'getallheaders' ) ) {
		foreach ( getallheaders() as $name => $value ) {
			if ( 'authorization' === strtolower( $name ) ) {
				$h = $value;
			}
		}
	}
	return preg_match( '/^Bearer\s+(\S+)$/i', $h, $m ) ? $m[1] : '';
}

/** Is this request for Kalka's address, and for nothing else whatever its other parts say? */
function is_ours() {
	// Nothing here is kept or shown: an address is compared, letter by letter, and the key of the request is what lets in.
	// phpcs:disable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput
	if ( empty( $GLOBALS['wp_rewrite'] ) || isset( $_POST['rest_route'] ) || 'index.php' !== basename( $_SERVER['SCRIPT_NAME'] ?? '' ) ) {
		return false;
	}
	if ( isset( $_GET['rest_route'] ) ) {
		return ROUTE === $_GET['rest_route'];
	}
	$path = wp_parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH );
	// phpcs:enable
	return is_string( $path ) && wp_parse_url( rest_url( KALKA_API . '/mcp' ), PHP_URL_PATH ) === $path;
}

function who( $user ) {
	static $asking = false;
	if ( $user || $asking ) {
		return $user;
	}
	$asking = true;
	$ours   = is_ours();
	$asking = false;
	$p      = $ours ? parted( sent() ) : null;
	if ( ! $p ) {
		return $user;
	}
	$key = all_of( $p[0] )[ $p[1] ] ?? null;
	if ( ! $key || $key['until'] < time() || ! hash_equals( $key['token'], print_of( $p[2] ) ) ) {
		return $user;
	}
	Now::$key = $key + array( 'id' => $p[1] );
	// Once in a while is enough to say when it was last used.
	if ( $key['used'] + HOUR_IN_SECONDS < time() ) {
		$all                  = all_of( $p[0] );
		$all[ $p[1] ]['used'] = time();
		keep( $p[0], $all );
	}
	return $p[0];
}
add_filter( 'determine_current_user', __NAMESPACE__ . '\\who', 25 );

/** Whatever the site made of the address, a key of ours serves this one route. */
function only_here( $answer, $server, $request ) {
	if ( Now::$key && ROUTE !== $request->get_route() ) {
		return new \WP_Error( 'kalka_elsewhere', 'This key only opens Kalka.', array( 'status' => 403 ) );
	}
	return $answer;
}
add_filter( 'rest_pre_dispatch', __NAMESPACE__ . '\\only_here', 1, 3 );

/** May this request publish? A person who came without a key, with their own session, may what WordPress lets them. */
function may_publish() {
	return ! Now::$key || Now::$key['publish'];
}
