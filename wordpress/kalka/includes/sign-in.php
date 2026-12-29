<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * How an app gets a key: OAuth 2.1 with PKCE, as the Model Context Protocol asks. The person says yes on a page of
 * their own site, where they are signed in already; an app never sees their password.
 *
 * Everything is under WordPress's own API, so that it works on sites whose server hides `/.well-known/`.
 */

namespace Kalka\SignIn;

use Kalka\Admin;
use Kalka\Keys;

defined( 'ABSPATH' ) || exit;

const PAGE = 'kalka-connect';
const CODE = 'kalka_code_';

function issuer() {
	return rest_url( KALKA_API . '/oauth' );
}

function routes() {
	$open = array( 'permission_callback' => '__return_true' );
	register_rest_route( KALKA_API, '/resource', $open + array(
		'methods'  => 'GET',
		'callback' => __NAMESPACE__ . '\\resource',
	) );
	// The place the specification gives for a server that lives in a folder.
	register_rest_route( KALKA_API, '/oauth/\.well-known/openid-configuration', $open + array(
		'methods'  => 'GET',
		'callback' => __NAMESPACE__ . '\\server',
	) );
	register_rest_route( KALKA_API, '/oauth/register', $open + array(
		'methods'  => 'POST',
		'callback' => __NAMESPACE__ . '\\register',
	) );
	register_rest_route( KALKA_API, '/oauth/token', $open + array(
		'methods'  => 'POST',
		'callback' => __NAMESPACE__ . '\\token',
	) );
	register_rest_route( KALKA_API, '/oauth/revoke', $open + array(
		'methods'  => 'POST',
		'callback' => static function ( $r ) {
			Keys\given_back( $r['token'] );
			return quiet( new \stdClass() );
		},
	) );
}
add_action( 'rest_api_init', __NAMESPACE__ . '\\routes' );

function quiet( $what, $status = 200 ) {
	$a = new \WP_REST_Response( $what, $status );
	$a->header( 'Cache-Control', 'no-store' );
	return $a;
}
function no( $error, $why = '', $status = 400 ) {
	return quiet( array_filter( array( 'error' => $error, 'error_description' => $why ) ), $status );
}

function resource() {
	return array(
		'resource'                 => rest_url( KALKA_API . '/mcp' ),
		'authorization_servers'    => array( issuer() ),
		'bearer_methods_supported' => array( 'header' ),
		'resource_name'            => get_bloginfo( 'name' ),
	);
}
function server() {
	return array(
		'issuer'                                         => issuer(),
		'authorization_endpoint'                         => admin_url( 'admin.php?page=' . PAGE ),
		'token_endpoint'                                 => rest_url( KALKA_API . '/oauth/token' ),
		'registration_endpoint'                          => rest_url( KALKA_API . '/oauth/register' ),
		'revocation_endpoint'                            => rest_url( KALKA_API . '/oauth/revoke' ),
		'response_types_supported'                       => array( 'code' ),
		'grant_types_supported'                          => array( 'authorization_code', 'refresh_token' ),
		'token_endpoint_auth_methods_supported'          => array( 'none' ),
		'code_challenge_methods_supported'               => array( 'S256' ),
		'authorization_response_iss_parameter_supported' => true,
	);
}

/** Where the browser may be sent with a code: over a secure connection, to this computer, or to an app by its own scheme. */
function is_safe( $address ) {
	if ( ! is_string( $address ) || strlen( $address ) > 500 || preg_match( '/[\s\x00-\x1f"<>\\\\#]/', $address ) ) {
		return false;
	}
	$scheme = strtolower( (string) wp_parse_url( $address, PHP_URL_SCHEME ) );
	$host   = (string) wp_parse_url( $address, PHP_URL_HOST );
	if ( wp_parse_url( $address, PHP_URL_USER ) || '' === $scheme ) {
		return false;
	}
	if ( 'http' === $scheme ) {
		return is_here( $host );
	}
	if ( 'https' === $scheme ) {
		return '' !== $host;
	}
	return preg_match( '/^[a-z][a-z0-9.+-]{2,}$/', $scheme ) && ! in_array( $scheme, array( 'javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'view-source', 'ftp' ), true );
}
function is_here( $host ) {
	return in_array( $host, array( '127.0.0.1', '[::1]', 'localhost' ), true );
}

/**
 * Nothing is kept of an app that presents itself: its name comes back sealed in the name we give it, so that nobody
 * can fill the site with them.
 */
function register( $r ) {
	$uris = $r['redirect_uris'];
	if ( ! is_array( $uris ) || ! $uris || count( $uris ) > 5 || count( array_filter( $uris, __NAMESPACE__ . '\\is_safe' ) ) !== count( $uris ) ) {
		return no( 'invalid_redirect_uri' );
	}
	$name = is_string( $r['client_name'] ) ? sanitize_text_field( $r['client_name'] ) : '';
	$name = '' === $name ? 'App' : mb_substr( $name, 0, 60 );
	$held = bare64( wp_json_encode( array( $name, array_values( $uris ) ) ) );
	return quiet( array(
		'client_id'                  => $held . '.' . sealed( $held ),
		'client_name'                => $name,
		'redirect_uris'              => array_values( $uris ),
		'grant_types'                => array( 'authorization_code', 'refresh_token' ),
		'response_types'             => array( 'code' ),
		'token_endpoint_auth_method' => 'none',
	), 201 );
}
function bare64( $s ) {
	return rtrim( strtr( base64_encode( $s ), '+/', '-_' ), '=' );
}
function sealed( $held ) {
	return substr( hash_hmac( 'sha256', 'kalka app ' . $held, wp_salt( 'auth' ) ), 0, 32 );
}
/** The name and the addresses of an app that presented itself. */
function app( $client ) {
	$two = explode( '.', is_string( $client ) ? $client : '' );
	if ( 2 !== count( $two ) || ! hash_equals( sealed( $two[0] ), $two[1] ) ) {
		return null;
	}
	return json_decode( base64_decode( strtr( $two[0], '-_', '+/' ) ), true );
}
/** The door of this computer an app opens has another number each time. */
function is_known( $address, $uris ) {
	$bare = static function ( $a ) {
		return is_here( (string) wp_parse_url( $a, PHP_URL_HOST ) ) ? preg_replace( '~^(http://[^/:]+|http://\[::1\]):\d+~', '$1', $a ) : $a;
	};
	return in_array( $bare( $address ), array_map( $bare, $uris ), true );
}

function token( $r ) {
	if ( 'refresh_token' === $r['grant_type'] ) {
		$new = Keys\renewed( $r['refresh_token'] );
		return $new ? quiet( $new ) : no( 'invalid_grant' );
	}
	if ( 'authorization_code' !== $r['grant_type'] ) {
		return no( 'unsupported_grant_type' );
	}
	$name = CODE . hash( 'sha256', (string) $r['code'] );
	$kept = get_transient( $name );
	// It is worth one try, a wrong one included.
	if ( ! is_array( $kept ) || ! delete_transient( $name ) ) {
		return no( 'invalid_grant' );
	}
	$proof = is_string( $r['code_verifier'] ) ? bare64( hash( 'sha256', $r['code_verifier'], true ) ) : '';
	if ( ! hash_equals( $kept['challenge'], $proof ) || $kept['client'] !== $r['client_id'] || $kept['back'] !== $r['redirect_uri'] || ! get_userdata( $kept['user'] ) ) {
		return no( 'invalid_grant' );
	}
	return quiet( Keys\make( $kept['user'], $kept['name'], $kept['publish'] ) );
}

// ---- the page where the person says yes

function menu() {
	// It is reached from an app only: no line in the menu.
	$hook = add_submenu_page( '', __( 'Connect an app', 'kalka' ), '', 'edit_posts', PAGE, __NAMESPACE__ . '\\show' );
	if ( $hook ) {
		add_action( "load-$hook", __NAMESPACE__ . '\\answer' );
		add_action( "load-$hook", static function () {
			Admin\dress( 'kalka-ask' );
		} );
	}
}
add_action( 'admin_menu', __NAMESPACE__ . '\\menu' );

/** What the app asks, or why it cannot be answered. */
function asked() {
	// phpcs:disable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- the person's yes is checked in answer(), and each of these is compared or cleaned below.
	$of   = static function ( $name ) {
		return isset( $_GET[ $name ] ) && is_string( $_GET[ $name ] ) ? wp_unslash( $_GET[ $name ] ) : '';
	};
	// phpcs:enable
	$app  = app( $of( 'client_id' ) );
	$back = $of( 'redirect_uri' );
	if ( ! $app || ! is_safe( $back ) || ! is_known( $back, $app[1] ) ) {
		return null;
	}
	return array(
		'name'      => $app[0],
		'client'    => $of( 'client_id' ),
		'back'      => $back,
		'state'     => $of( 'state' ),
		'challenge' => $of( 'code_challenge' ),
		'good'      => 'code' === $of( 'response_type' ) && 'S256' === $of( 'code_challenge_method' ) && preg_match( '/^[A-Za-z0-9_-]{43}$/', $of( 'code_challenge' ) ),
	);
}
function send_back( $a, $with ) {
	$with['iss'] = issuer();
	if ( '' !== $a['state'] ) {
		$with['state'] = $a['state'];
	}
	$to = $a['back'] . ( strpos( $a['back'], '?' ) === false ? '?' : '&' ) . http_build_query( $with, '', '&', PHP_QUERY_RFC3986 );
	nocache_headers();
	header( 'Referrer-Policy: no-referrer' );
	// Not wp_redirect(), which takes out of an address what it does not know: it was checked above.
	header( 'Location: ' . $to, true, 302 );
	exit;
}
function answer() {
	// A page out of the menu has no title of its own.
	$GLOBALS['title'] = __( 'Connect an app', 'kalka' ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride
	$a = asked();
	if ( ! $a ) {
		return;
	}
	if ( ! $a['good'] ) {
		send_back( $a, array( 'error' => 'invalid_request' ) );
	}
	if ( ! isset( $_SERVER['REQUEST_METHOD'] ) || 'POST' !== $_SERVER['REQUEST_METHOD'] ) {
		return;
	}
	check_admin_referer( 'kalka-connect-' . $a['client'] );
	if ( ! isset( $_POST['yes'] ) ) {
		send_back( $a, array( 'error' => 'access_denied' ) );
	}
	$code = Keys\chance();
	set_transient( CODE . hash( 'sha256', $code ), array(
		'user'      => get_current_user_id(),
		'name'      => $a['name'],
		'client'    => $a['client'],
		'back'      => $a['back'],
		'challenge' => $a['challenge'],
		'publish'   => isset( $_POST['publish'] ),
	), 5 * MINUTE_IN_SECONDS );
	send_back( $a, array( 'code' => $code ) );
}

function show() {
	$a = asked();
	echo '<div class="kalka ask"><main>';
	Admin\mark();
	if ( ! $a ) {
		echo '<h1>' . esc_html__( 'This link does not work', 'kalka' ) . '</h1><p>' . esc_html__( 'Go back to the app and connect again from there.', 'kalka' ) . '</p></main></div>';
		return;
	}
	$host = (string) wp_parse_url( $a['back'], PHP_URL_HOST );
	$web  = 'https' === wp_parse_url( $a['back'], PHP_URL_SCHEME );
	/* translators: %s: the name of an app */
	echo '<h1>' . esc_html( sprintf( __( 'Connect %s to this site?', 'kalka' ), $a['name'] ) ) . '</h1>';
	/* translators: 1: the name of a person, 2: the name of the site */
	echo '<p>' . esc_html( sprintf( __( 'It will act as %1$s on %2$s: read pages, texts, pictures and products, add pictures, and prepare changes.', 'kalka' ), wp_get_current_user()->display_name, wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ) ) ) . '</p>';
	echo '<p>' . esc_html__( 'A change waits until it is published, and can be undone. It never sees your password. You can disconnect it at any time from the Kalka page.', 'kalka' ) . '</p>';
	echo '<p class="heed">' . esc_html( $web
		/* translators: %s: the name of a website */
		? sprintf( __( 'You will be sent to %s. Say no if you do not know this site.', 'kalka' ), $host )
		: __( 'Say yes only if you have just asked for this in the app on this computer.', 'kalka' ) ) . '</p>';
	echo '<form method="post">';
	wp_nonce_field( 'kalka-connect-' . $a['client'] );
	echo '<label>' . esc_html__( 'It may also publish what is ready', 'kalka' ) . '<input type="checkbox" class="switch" role="switch" name="publish" checked></label>';
	echo '<div class="ends"><button class="button-k" name="no" value="1">' . esc_html__( 'Cancel', 'kalka' ) . '</button><button class="button-k full" name="yes" value="1">' . esc_html__( 'Connect', 'kalka' ) . '</button></div></form></main></div>';
}
