<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php shown.php <folder of a site made by site.sh>: an administrator chooses what shows in Kalka, and an app then finds
// nothing of the rest, while the Kalka page of WordPress keeps what waited.

require __DIR__ . '/common.php';
require_once ABSPATH . 'wp-admin/includes/user.php';

use Kalka\Changes;
use Kalka\Content;
use Kalka\Tools;

wp_set_current_user( 1 );
$was = get_option( 'kalka_hidden' );
delete_option( 'kalka_hidden' );
$jar  = signed_in( 'admin', 'admin' );
$o    = array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar );
$at   = admin_url( 'admin.php?page=kalka' );
$page = http( $at, $o )[2];
$all  = array_column( Content\kinds(), 'name' );
ok( 'everything shows at first', array_column( Content\site()['types'], 'name' ) === $all && count( $all ) === substr_count( $page, 'name="shown[]"' ) && count( $all ) === substr_count( $page, "checked='checked'" ), $all );
preg_match( '/name="_wpnonce" value="([^"]+)"/', $page, $m );
$keep = static function ( $shown, $listed, $more = array(), $jar_of = null ) use ( $m, $at, $o ) {
	$a = http( $at, ( $jar_of ?? $o ) + array( CURLOPT_POSTFIELDS => http_build_query( array( '_wpnonce' => $m[1], 'do' => 'show', 'shown' => $shown, 'listed' => $listed ) + $more ) ) );
	wp_cache_flush();
	return $a;
};

$post = wp_insert_post( array( 'post_title' => 'Kept out', 'post_content' => "<!-- wp:paragraph -->\n<p>One</p>\n<!-- /wp:paragraph -->", 'post_status' => 'publish' ) );
$c    = Tools\run( 'change', array( 'id' => (string) $post, 'fields' => array( 'title' => 'Another' ) ) )['waiting']['change'];
$less = array_values( array_diff( $all, array( 'post', 'product', 'wp_template_part' ) ) );
ok( 'the page keeps it at once', '{"success":true}' === $keep( $less, $all, array( 'quiet' => 1 ) )[2] );
ok( 'they are gone from the site', array_column( Content\site()['types'], 'name' ) === $less, get_option( 'kalka_hidden' ) );
$code = static function ( $r ) {
	return is_wp_error( $r ) ? $r->get_error_code() : $r;
};
foreach ( array(
	array( 'list', array( 'type' => 'post' ) ),
	array( 'list', array( 'type' => 'wp_template_part' ) ),
	array( 'read', array( 'id' => (string) $post ) ),
	array( 'preview', array( 'id' => (string) $post ) ),
	array( 'change', array( 'id' => (string) $post, 'fields' => array( 'title' => 'No' ) ) ),
	array( 'create', array( 'type' => 'post', 'title' => 'No' ) ),
	array( 'publish', array( 'change' => $c ) ),
	array( 'discard', array( 'change' => $c ) ),
) as $ask ) {
	$r = $code( Tools\run( ...$ask ) );
	ok( "$ask[0] refuses", 'kalka_hidden' === $r, array( $ask, $r ) );
}
if ( class_exists( 'WooCommerce' ) ) {
	$p = new WC_Product_Variable();
	$p->set_name( 'Shoe' );
	$p->save();
	$v = new WC_Product_Variation();
	$v->set_parent_id( $p->get_id() );
	$v->save();
	ok( 'a size of a product goes with it', 'kalka_hidden' === $code( Tools\run( 'read', array( 'id' => (string) $v->get_id() ) ) ) );
	$p->delete( true );
}
ok( 'its change is not listed', ! in_array( $c, array_column( Tools\run( 'changes', array() )['changes'], 'change' ), true ) );
ok( 'a page still opens', ! is_wp_error( Tools\run( 'list', array( 'type' => 'page' ) ) ) );
$page = http( $at, $o )[2];
ok( 'WordPress still has the change', false !== strpos( $page, 'name="change" value="' . $c . '"' ) );
ok( 'and what is off, off', count( $less ) === substr_count( $page, "checked='checked'" ) );

update_option( 'kalka_hidden', array( 'later' ) );
$keep( $all, $all );
ok( 'what the list did not have stays', array( 'later' ) === get_option( 'kalka_hidden' ), get_option( 'kalka_hidden' ) );
ok( 'without a script too', 302 === $keep( $less, $all )[0] && count( get_option( 'kalka_hidden' ) ) === 1 + count( $all ) - count( $less ) );

// Someone who writes, and does not run the site.
$name = 'writer' . wp_rand();
$who  = wp_insert_user( array( 'user_login' => $name, 'user_pass' => 'pw', 'user_email' => "$name@example.com", 'role' => 'editor' ) );
$j    = signed_in( $name, 'pw' );
$o2   = array( CURLOPT_COOKIEJAR => $j, CURLOPT_COOKIEFILE => $j );
$page = http( $at, $o2 )[2];
ok( 'an editor has no such list', false !== strpos( $page, 'class="wrap kalka"' ) && false === strpos( $page, 'shown[]' ) );
$now = get_option( 'kalka_hidden' );
preg_match( '/name="_wpnonce" value="([^"]+)"/', $page, $m );
if ( $m ) {
	$a = http( $at, $o2 + array( CURLOPT_POSTFIELDS => http_build_query( array( '_wpnonce' => $m[1], 'do' => 'show', 'quiet' => 1, 'listed' => $all ) ) ) );
	ok( 'nor may they change it', 403 === $a[0], $a[2] );
}
ok( 'nor a page elsewhere, without its number', 403 === http( $at, $o + array( CURLOPT_POSTFIELDS => http_build_query( array( 'do' => 'show', 'listed' => $all ) ) ) )[0] );
wp_cache_flush();
ok( 'it is as it was', get_option( 'kalka_hidden' ) === $now );

Changes\drop( Changes\one( $c ) );
wp_delete_post( $post, true );
wp_delete_user( $who );
false === $was ? delete_option( 'kalka_hidden' ) : update_option( 'kalka_hidden', $was );
$log = is_file( "$site/debug.log" ) ? preg_grep( '~kalka/includes~', file( "$site/debug.log" ) ) : array();
ok( 'no complaint of PHP', ! $log, implode( '', array_slice( $log, 0, 3 ) ) );
echo "$count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
