<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// What the trials share: how one signs in to a site made by site.sh, and calls the plugin.

$site = rtrim( $argv[1], '/' );
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require $site . '/wp-load.php';
$home = home_url();
$count = 0;
$bad   = 0;
function ok( $what, $good, $more = null ) {
	global $count, $bad;
	++$count;
	if ( ! $good ) {
		++$bad;
		echo "WRONG $what ", null === $more ? '' : substr( is_string( $more ) ? $more : json_encode( $more, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ), 0, 700 ), "\n";
	}
}
function http( $address, $o = array() ) {
	$c = curl_init( $address );
	curl_setopt_array( $c, array( CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 60, CURLOPT_USERAGENT => 'Mozilla/5.0' ) + $o );
	$all  = curl_exec( $c );
	$head = substr( $all, 0, curl_getinfo( $c, CURLINFO_HEADER_SIZE ) );
	return array( curl_getinfo( $c, CURLINFO_RESPONSE_CODE ), $head, substr( $all, strlen( $head ) ) );
}
function post_json( $address, $what, $headers = array() ) {
	return http( $address, array( CURLOPT_POSTFIELDS => json_encode( $what ), CURLOPT_HTTPHEADER => array_merge( array( 'Content-Type: application/json' ), $headers ) ) );
}
function b64( $s ) {
	return rtrim( strtr( base64_encode( $s ), '+/', '-_' ), '=' );
}
function signed_in( $name, $pw ) {
	$jar = tempnam( sys_get_temp_dir(), 'jar' );
	http( wp_login_url(), array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar ) );
	http( wp_login_url(), array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar, CURLOPT_POSTFIELDS => http_build_query( array( 'log' => $name, 'pwd' => $pw, 'testcookie' => 1 ) ) ) );
	return $jar;
}
/** A person says yes to an app. */
function connect( $jar, $publish = true, $wrong = array() ) {
	$at   = json_decode( http( rest_url( 'kalka/v1/oauth/.well-known/openid-configuration' ) )[2], true );
	$back = 'http://127.0.0.1:51234/signed-in';
	$app  = json_decode( post_json( $at['registration_endpoint'], array( 'client_name' => 'Kalka <b>', 'redirect_uris' => array( 'http://127.0.0.1:40000/signed-in' ) ) )[2], true );
	$v    = b64( random_bytes( 32 ) );
	$ask  = array_merge( array( 'response_type' => 'code', 'client_id' => $app['client_id'], 'redirect_uri' => $back, 'state' => 'a b&c', 'code_challenge' => b64( hash( 'sha256', $v, true ) ), 'code_challenge_method' => 'S256' ), $wrong );
	$page = $at['authorization_endpoint'] . '&' . http_build_query( $ask );
	$o    = array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar );
	$seen = http( $page, $o );
	if ( ! preg_match( '/name="_wpnonce" value="([^"]+)"/', $seen[2], $m ) ) {
		return array( 'seen' => $seen );
	}
	$f    = array( '_wpnonce' => $m[1], 'yes' => 1 ) + ( $publish ? array( 'publish' => 'on' ) : array() );
	$went = http( $page, $o + array( CURLOPT_POSTFIELDS => http_build_query( $f ) ) );
	preg_match( '/^Location: (\S+)/mi', $went[1], $to );
	parse_str( (string) parse_url( $to[1] ?? '', PHP_URL_QUERY ), $got );
	$form  = array( 'grant_type' => 'authorization_code', 'code' => $got['code'] ?? '', 'client_id' => $app['client_id'], 'redirect_uri' => $back, 'code_verifier' => $v );
	return compact( 'seen', 'went', 'to', 'got', 'form', 'at' );
}
function form( $address, $f ) {
	$a = http( $address, array( CURLOPT_POSTFIELDS => http_build_query( $f ) ) );
	return array( $a[0], json_decode( $a[2], true ) );
}
$key = '';
function call( $tool, $with = array(), $with_key = null ) {
	global $key;
	$a = post_json( rest_url( 'kalka/v1/mcp' ), array( 'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => array( 'name' => $tool, 'arguments' => $with ? $with : new stdClass() ) ), array( 'Authorization: Bearer ' . ( $with_key ?? $key ) ) );
	$v = json_decode( $a[2], true );
	return $v['result']['structuredContent'] ?? array( 'http' => $a[0], 'body' => $a[2] );
}
function seen( $address ) {
	return http( $address, array( CURLOPT_HTTPHEADER => array( 'Accept: text/html,*/*' ) ) )[2];
}
/** The site as another process sees it. */
function fresh() {
	wp_cache_flush();
}

