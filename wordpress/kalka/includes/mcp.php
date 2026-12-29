<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/** Kalka's address on the site: a server of the Model Context Protocol, over plain requests and answers. */

namespace Kalka\Mcp;

use Kalka\Keys;
use Kalka\Tools;

defined( 'ABSPATH' ) || exit;

const VERSIONS = array( '2025-11-25', '2025-06-18', '2025-03-26' );

add_action( 'rest_api_init', static function () {
	register_rest_route( KALKA_API, '/mcp', array(
		array(
			'methods'             => 'POST',
			'callback'            => __NAMESPACE__ . '\\heard',
			'permission_callback' => __NAMESPACE__ . '\\may',
		),
		// There is nothing to listen to, and no session to end.
		array(
			'methods'             => 'GET, DELETE',
			'callback'            => static function () {
				return new \WP_REST_Response( null, 405 );
			},
			'permission_callback' => '__return_true',
		),
	) );
} );
function may() {
	if ( is_user_logged_in() ) {
		return Tools\may() ? true : new \WP_Error( 'kalka_rights', 'Your account may not change this site.', array( 'status' => 403 ) );
	}
	return new \WP_Error( 'kalka_key', 'Connect first.', array( 'status' => 401 ) );
}
/** Who comes without a key is told where to get one. */
add_filter( 'rest_post_dispatch', static function ( $a, $server, $request ) {
	if ( Keys\ROUTE === $request->get_route() ) {
		$a->header( 'Cache-Control', 'no-store' );
		if ( 401 === $a->get_status() ) {
			$a->header( 'WWW-Authenticate', 'Bearer resource_metadata="' . rest_url( KALKA_API . '/resource' ) . '"' );
		}
	}
	return $a;
}, 10, 3 );

function answer( $id, $what, $is_error = false ) {
	return new \WP_REST_Response( array( 'jsonrpc' => '2.0', 'id' => $id, $is_error ? 'error' : 'result' => $what ) );
}
function heard( $request ) {
	$m = json_decode( $request->get_body(), true );
	if ( ! is_array( $m ) || ! isset( $m['method'] ) || ! is_string( $m['method'] ) ) {
		return answer( null, array( 'code' => -32600, 'message' => 'This is not a request.' ), true );
	}
	if ( ! array_key_exists( 'id', $m ) ) {
		return new \WP_REST_Response( null, 202 );
	}
	$with = is_array( $m['params'] ?? null ) ? $m['params'] : array();
	switch ( $m['method'] ) {
		case 'initialize':
			$asked = $with['protocolVersion'] ?? '';
			return answer( $m['id'], array(
				'protocolVersion' => in_array( $asked, VERSIONS, true ) ? $asked : VERSIONS[0],
				'capabilities'    => array( 'tools' => new \stdClass() ),
				'serverInfo'      => array( 'name' => 'kalka-wordpress', 'title' => 'Kalka, ' . get_bloginfo( 'name' ), 'version' => KALKA_VERSION ),
				'instructions'    => 'Reads and changes this WordPress site. What you change waits: visitors see it once it is published. Start with `site`, then `list` and `read`. Show the person the preview, and publish only when they ask.',
			) );
		case 'ping':
			return answer( $m['id'], new \stdClass() );
		case 'tools/list':
			$all = array();
			foreach ( Tools\all() as $name => $t ) {
				$all[] = array(
					'name'        => $name,
					'title'       => $t['title'],
					'description' => $t['about'],
					'inputSchema' => $t['takes'],
					'annotations' => array( 'readOnlyHint' => ! empty( $t['reads'] ), 'destructiveHint' => ! empty( $t['harms'] ), 'openWorldHint' => false ),
				);
			}
			return answer( $m['id'], array( 'tools' => $all ) );
		case 'tools/call':
			$name = $with['name'] ?? '';
			if ( ! is_string( $name ) || ! isset( Tools\all()[ $name ] ) ) {
				return answer( $m['id'], array( 'code' => -32602, 'message' => 'There is no such tool.' ), true );
			}
			// What another plugin prints would break the answer.
			ob_start();
			try {
				$done = Tools\run( $name, is_array( $with['arguments'] ?? null ) ? $with['arguments'] : array() );
			} catch ( \Throwable $e ) {
				$done = new \WP_Error( 'kalka_broken', 'WordPress failed while doing this: ' . $e->getMessage() );
			}
			ob_end_clean();
			if ( is_wp_error( $done ) ) {
				return answer( $m['id'], array(
					'isError'           => true,
					'content'           => array( array( 'type' => 'text', 'text' => $done->get_error_message() ) ),
					'structuredContent' => array( 'error' => preg_replace( '/^kalka_/', '', (string) $done->get_error_code() ), 'message' => $done->get_error_message() ),
				) );
			}
			return answer( $m['id'], array(
				'content'           => array( array( 'type' => 'text', 'text' => wp_json_encode( $done, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) ) ),
				'structuredContent' => $done,
			) );
	}
	return answer( $m['id'], array( 'code' => -32601, 'message' => 'Unknown method.' ), true );
}
