<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php key.php <folder of a site made by site.sh>: puts a page and a product there, and says what the trials of
// crates/sites take: the address of the plugin, a key for this site of tests, the page, the product,
// a product in two sizes, a page with a list of articles, a page made with Elementor and one with its own fields,
// or `-` for each of these two when the site has no such plugin.

$own = rtrim( $argv[1], '/' ) . '/wp-content';
if ( is_dir( "$own/plugins/advanced-custom-fields" ) ) {
	is_dir( "$own/mu-plugins" ) || mkdir( "$own/mu-plugins" );
	copy( __DIR__ . '/own.php', "$own/mu-plugins/fields.php" );
}
require __DIR__ . '/common.php';
wp_set_current_user( 1 );
$jar = signed_in( 'admin', 'admin' );
foreach ( array( 1, 2, 3 ) as $i ) {
	http( admin_url(), array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar, CURLOPT_FOLLOWLOCATION => true ) );
}
$c    = connect( $jar );
$key  = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
$page = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Rust & co', 'post_content' => "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\">Made to last</h2>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>Sewn by hand.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:buttons -->\n<div class=\"wp-block-buttons\"><!-- wp:button -->\n<div class=\"wp-block-button\"><a class=\"wp-block-button__link wp-element-button\" href=\"/buy\">Buy</a></div>\n<!-- /wp:button --></div>\n<!-- /wp:buttons -->" ) ) );
$p    = new WC_Product_Simple();
$p->set_name( 'Rust shoe' );
$p->set_regular_price( '80' );
$p->set_status( 'publish' );
$v    = new WC_Product_Variable();
$v->set_name( 'Rust boot' );
$v->set_status( 'publish' );
$a = new WC_Product_Attribute();
$a->set_name( 'Size' );
$a->set_options( array( '40', '41' ) );
$a->set_variation( true );
$v->set_attributes( array( $a ) );
$boot = $v->save();
foreach ( array( '40', '41' ) as $size ) {
	$one = new WC_Product_Variation();
	$one->set_parent_id( $boot );
	$one->set_attributes( array( 'size' => $size ) );
	$one->set_regular_price( '100' );
	$one->save();
}
WC_Product_Variable::sync( $boot );
$list = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'All our news', 'post_content' => '<!-- wp:query {"queryId":1,"query":{"perPage":1,"postType":"post","order":"asc","orderBy":"title","inherit":false}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-title {"level":3} /--><!-- wp:post-date /--><!-- /wp:post-template --></div><!-- /wp:query -->' ) ) );
$all  = array( rest_url( 'kalka/v1/mcp' ), $key, $page, $p->save(), $boot, $list );
if ( class_exists( 'Elementor\Plugin' ) ) {
	require __DIR__ . '/elements.php';
	$all[] = made( array(
		element( 'aaa1111', 'e-flexbox', array(), array( 'padding' => t( 'size', array( 'size' => 20, 'unit' => 'px' ) ) ), array(
			element( 'bbb1111', 'e-heading', array( 'title' => words( 'Made to last' ) ) ),
			element( 'bbb2222', 'e-paragraph', array( 'paragraph' => words( 'Sewn by hand.' ) ) ),
			element( 'bbb3333', 'e-button', array( 'text' => words( 'Buy' ), 'link' => t( 'link', array( 'destination' => t( 'url', '/buy' ), 'tag' => t( 'string', 'a' ) ) ) ) ),
			array( 'id' => 'ccc0001', 'elType' => 'widget', 'widgetType' => 'heading', 'settings' => array( 'title' => 'Old one' ), 'elements' => array() ),
		) ),
	) );
} else {
	$all[] = '-';
}
if ( function_exists( 'update_field' ) ) {
	$near = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_title' => 'A near one' ) );
	$id   = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Own fields', 'post_content' => "<!-- wp:paragraph -->\n<p>Own words</p>\n<!-- /wp:paragraph -->" ) ) );
	foreach ( array( 'line' => 'A line', 'size' => 5, 'kind' => 'a', 'kinds' => array( 'a', '3' ), 'day' => '20270102', 'when' => '2027-01-02 10:30:00', 'paint' => '#aa0000', 'best' => $near, 'near' => array( $near ), 'fixed' => 'Stays', 'card' => array( 'field_top' => 'High', 'field_low' => 'Low' ) ) as $k => $v ) {
		update_field( "field_$k", $v, $id );
	}
	$all[] = $id;
} else {
	$all[] = '-';
}
echo implode( ' ', $all ), "\n";
