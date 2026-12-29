<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php big.php <folder of a site made by site.sh>: a page of 250 blocks and a shop of 1,000 products. Says how long
// each step takes, and is wrong past two seconds.

require __DIR__ . '/common.php';
wp_set_current_user( 1 );
wp_defer_term_counting( true );
$c   = connect( signed_in( 'admin', 'admin' ) );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
function timed( $what, $f ) {
	$at = microtime( true );
	$v  = $f();
	$ms = (int) ( 1000 * ( microtime( true ) - $at ) );
	echo str_pad( $what, 26 ), $ms, " ms\n";
	ok( "$what in time", $ms < 2000, $ms );
	return $v;
}

$have = array_sum( (array) wp_count_posts( 'product' ) );
for ( $i = $have; $i < 1000; $i++ ) {
	$p = new WC_Product_Simple();
	$p->set_name( "Thing $i" );
	$p->set_regular_price( (string) ( 5 + $i % 90 ) );
	$p->set_short_description( 'One of many.' );
	$p->save();
}
$text = '';
for ( $i = 0; $i < 50; $i++ ) {
	$text .= "<!-- wp:group {\"layout\":{\"type\":\"constrained\"}} -->\n<div class=\"wp-block-group\"><!-- wp:heading -->\n<h2 class=\"wp-block-heading\">Part $i</h2>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>Words of <strong>part $i</strong>, sewn by hand.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:buttons -->\n<div class=\"wp-block-buttons\"><!-- wp:button -->\n<div class=\"wp-block-button\"><a class=\"wp-block-button__link wp-element-button\" href=\"/buy/$i\">Buy $i</a></div>\n<!-- /wp:button --></div>\n<!-- /wp:buttons --></div>\n<!-- /wp:group -->\n\n";
}
$id = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Long', 'post_content' => $text ) ) );

$first = timed( 'first products', fn() => call( 'list', array( 'type' => 'product' ) ) );
ok( 'all the shop', $first['total'] >= 1000 && $first['pages'] > 1, array( $first['total'] ?? null, $first['pages'] ?? null ) );
$last = timed( 'last products', fn() => call( 'list', array( 'type' => 'product', 'page' => $first['pages'] ) ) );
ok( 'the last ones', count( $last['items'] ) > 0 && $last['items'][0]['id'] !== $first['items'][0]['id'] );
$found = timed( 'a search', fn() => call( 'list', array( 'type' => 'product', 'search' => 'Thing 777' ) ) );
ok( 'found', 'Thing 777' === ( $found['items'][0]['title'] ?? '' ), $found );

$read = timed( 'read the page', fn() => call( 'read', array( 'id' => (string) $id ) ) );
ok( 'its pieces', 150 === count( $read['pieces'] ), count( $read['pieces'] ?? array() ) );
$many = array();
foreach ( $read['pieces'] as $p ) {
	if ( isset( $p['html'] ) && 0 === strpos( $p['html'], 'Part ' ) ) {
		$many[] = array( 'at' => $p['at'], 'html' => str_replace( 'Part', 'Chapter', $p['html'] ) );
		$many[] = array( 'at' => $p['at'], 'style' => array( 'color' => '#123456' ) );
	}
}
ok( 'fifty titles', 100 === count( $many ), count( $many ) );
$sent = timed( 'change a hundred things', fn() => call( 'change', array( 'id' => (string) $id, 'version' => $read['version'], 'pieces' => $many ) ) );
ok( 'waits', isset( $sent['waiting']['change'] ), $sent );
$seen = timed( 'look at it', fn() => seen( $sent['preview'] ?? get_permalink( $id ) ) );
$live = timed( 'publish', fn() => call( 'publish', array( 'change' => $sent['waiting']['change'] ) ) );
ok( 'published', 50 === substr_count( seen( get_permalink( $id ) ), 'Chapter' ), $live );
timed( 'undo', fn() => call( 'undo', array( 'change' => $sent['waiting']['change'] ) ) );
fresh();
ok( 'letter for letter', get_post( $id )->post_content === $text );
echo get_bloginfo( 'version' ), ', ', wp_get_theme()->get( 'Name' ), ": $count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
