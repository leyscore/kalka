<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php variants.php <folder of a site made by site.sh, with WooCommerce>: one more size, one more colour of a product.

require __DIR__ . '/common.php';
wp_set_current_user( 1 );
update_option( 'woocommerce_coming_soon', 'no' );
$c   = connect( signed_in( 'admin', 'admin' ) );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];

// Sizes written for this product, colours of the whole shop.
$tax = wc_attribute_taxonomy_id_by_name( 'tint' ) ? 0 : wc_create_attribute( array( 'name' => 'Tint', 'slug' => 'tint' ) );
taxonomy_exists( 'pa_tint' ) || register_taxonomy( 'pa_tint', array( 'product' ) );
$tints = array();
foreach ( array( 'Red', 'Deep blue' ) as $n ) {
	$x             = term_exists( $n, 'pa_tint' );
	$tints[ $n ]   = (int) ( $x ? $x : wp_insert_term( $n, 'pa_tint' ) )['term_id'];
}
fresh();
$size = new WC_Product_Attribute();
$size->set_name( 'Size' );
$size->set_options( array( '40', '41', 'Large' ) );
$size->set_variation( true );
$tint = new WC_Product_Attribute();
$tint->set_id( wc_attribute_taxonomy_id_by_name( 'tint' ) );
$tint->set_name( 'pa_tint' );
$tint->set_options( array( $tints['Red'] ) );
$tint->set_variation( true );
$w = new WC_Product_Variable();
$w->set_name( 'Clog' );
$w->set_status( 'publish' );
$w->set_attributes( array( $size, $tint ) );
$clog = (string) $w->save();
foreach ( array( '40', '41' ) as $n ) {
	$v = new WC_Product_Variation();
	$v->set_parent_id( (int) $clog );
	$v->set_attributes( array( 'size' => $n, 'pa_tint' => 'red' ) );
	$v->set_regular_price( '55' );
	$v->save();
}
WC_Product_Variable::sync( (int) $clog );
fresh();
$page  = static function () use ( $clog ) {
	// Numbers used once and what the shop says of the visit differ each time.
	$h = seen( get_permalink( (int) $clog ) );
	return array( substr_count( $h, 'variation_id&quot;' ), (bool) strpos( $h, '>42<' ), (bool) strpos( $h, '>Deep blue<' ) );
};
$state = static function () use ( $clog ) {
	fresh();
	$w = wc_get_product( (int) $clog );
	return json_encode( array( $w->get_children(), $w->get_variation_attributes(), array_map( static function ( $a ) {
		return $a->get_options();
	}, $w->get_attributes( 'edit' ) ), wp_get_object_terms( (int) $clog, 'pa_tint', array( 'fields' => 'ids' ) ) ) );
};
$then  = $state();
$first = $page();
ok( 'two of them at first', array( 2, false, false ) === $first, $first );

$no = static function ( $options, $of = null ) use ( $clog ) {
	return call( 'create', array( 'of' => $of ?? $clog, 'options' => $options ) )['error'] ?? null;
};
ok( 'the same one, no', 'value' === $no( array( 'Size' => '40', 'Tint' => 'red' ) ) );
ok( 'one without its size, no', 'value' === $no( array( 'Tint' => 'Red' ) ) );
ok( 'nor in what it does not come in', 'value' === $no( array( 'Size' => '42', 'Tint' => 'Red', 'Wood' => 'Oak' ) ) );
ok( 'nor in a colour the shop does not have', 'value' === $no( array( 'Size' => '42', 'Tint' => 'Mauve' ) ) );
ok( 'nor of a page', 'type' === $no( array( 'Size' => '42' ), (string) wp_insert_post( array( 'post_type' => 'page', 'post_title' => 'A page' ) ) ) );
ok( 'and nothing is left of these tries', $then === $state(), $state() );

$n = call( 'create', array( 'of' => $clog, 'options' => array( 'Size' => '42', 'Tint' => 'Deep blue' ) ) );
ok( 'made', isset( $n['waiting'], $n['id'] ), $n );
$r = call( 'read', array( 'id' => $clog ) );
$v = array_column( $r['variants'], null, 'id' )[ $n['id'] ] ?? array();
ok( 'it is among the others', 3 === count( $r['variants'] ) && ! empty( $v['hidden'] ) && ! empty( $v['waiting'] ) && '55' === $v['price'] && array( array( 'name' => 'Size', 'value' => '42' ), array( 'name' => 'Tint', 'value' => 'Deep blue' ) ) === $v['options'], $r['variants'] );
ok( 'and its size among those there are', array( '40', '41', '42' ) === $r['options'][0]['values'] && array( 'Red', 'Deep blue' ) === $r['options'][1]['values'], $r['options'] );
ok( 'visitors see nothing', $first === $page() && $then === $state(), $state() );
$one = call( 'read', array( 'id' => $n['id'] ) );
$w   = call( 'change', array( 'id' => $n['id'], 'version' => $one['version'], 'fields' => array( 'regular_price' => '61', 'sku' => 'clog-' . $n['id'] ) ) );
ok( 'its own price', isset( $w['waiting'] ) && $w['waiting']['change'] === $n['waiting']['change'], $w );
$show = seen( $n['preview'] );
ok( 'one sees it before', 3 === substr_count( $show, 'variation_id&quot;' ) && strpos( $show, '>42<' ) && strpos( $show, '>Deep blue<' ) && strpos( $show, 'display_price&quot;:61' ), strstr( $show, 'variations_form' ) );
ok( 'and it alone', $first === $page() );
$p = call( 'publish', array( 'change' => $n['waiting']['change'] ) );
ok( 'then all do', array( 3, true, true ) === $page() && 'live' === ( $p['state'] ?? $p['waiting']['state'] ?? '' ), array( $p, $page(), $state() ) );
$u = call( 'undo', array( 'change' => $n['waiting']['change'] ) );
ok( 'and no longer', $then === $state() && $first === $page(), array( $u, $then, $state() ) );
$one = call( 'read', array( 'id' => $n['id'] ) );
$w   = call( 'change', array( 'id' => $n['id'], 'version' => $one['version'], 'fields' => array( 'status' => 'publish' ) ) );
call( 'publish', array( 'change' => $w['waiting']['change'] ) );
ok( 'it can come back', array( 3, true, true ) === $page(), $page() );
call( 'undo', array( 'change' => $w['waiting']['change'] ) );
$w = call( 'change', array( 'id' => $n['id'], 'version' => $one['version'], 'fields' => array( 'status' => 'publish' ) ) );
call( 'discard', array( 'change' => $w['waiting']['change'] ?? 0 ) );
fresh();
ok( 'one nobody wants is gone', null === get_post( (int) $n['id'] ) && $then === $state(), array( $w, $state() ) );
$n = call( 'create', array( 'of' => $clog, 'options' => array( 'Size' => 'large', 'Tint' => 'Red' ) ) );
ok( 'a size the product already names is written as there', 'Large' === ( get_post_meta( (int) ( $n['id'] ?? 0 ), 'attribute_size', true ) ), $n );
call( 'discard', array( 'change' => $n['waiting']['change'] ?? 0 ) );
$log = is_file( "$site/debug.log" ) ? preg_grep( '~kalka/includes~', file( "$site/debug.log" ) ) : array();
ok( 'no complaint of PHP', ! $log, implode( '', array_slice( $log, 0, 3 ) ) );
echo "$count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
