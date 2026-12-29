<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php fields.php <folder of a site made by site.sh, with Advanced Custom Fields and Polylang>: the fields a site adds
// to its contents, what links one to another, blocks that show them, and contents in two languages.

// The fields are said in a file of the site, as many agencies do: its server needs them too.
$file = rtrim( $argv[1], '/' ) . '/wp-content/mu-plugins/fields.php';
is_dir( dirname( $file ) ) || mkdir( dirname( $file ) );
copy( __DIR__ . '/own.php', $file );
// Polylang only answers once it has languages, which it takes from the pages of the administration.
passthru( escapeshellarg( PHP_BINARY ) . ' -r ' . escapeshellarg( <<<'PHP'
define( 'PLL_ADMIN', true );
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require $argv[1] . '/wp-load.php';
foreach ( function_exists( 'PLL' ) ? array( array( 'English', 'en', 'en_US', 'us' ), array( 'Français', 'fr', 'fr_FR', 'fr' ) ) : array() as $i => $l ) {
	if ( ! in_array( $l[1], pll_languages_list(), true ) ) {
		PLL()->model->languages->add( array( 'name' => $l[0], 'slug' => $l[1], 'locale' => $l[2], 'rtl' => 0, 'term_group' => $i, 'flag' => $l[3] ) );
	}
}
PHP
) . ' ' . escapeshellarg( $argv[1] ) );
require __DIR__ . '/common.php';
wp_set_current_user( 1 );
$jar = signed_in( 'admin', 'admin' );
// The first visits after these plugins are there go to their own welcome.
foreach ( array( 1, 2, 3 ) as $i ) {
	http( admin_url(), array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar, CURLOPT_FOLLOWLOCATION => true ) );
}
$c   = connect( $jar );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
function change( $id, $with ) {
	return call( 'change', array( 'id' => (string) $id, 'version' => call( 'read', array( 'id' => (string) $id ) )['version'] ?? '' ) + $with );
}
function publish( $w ) {
	$p = call( 'publish', array( 'change' => $w['waiting']['change'] ?? 0 ) );
	fresh();
	return $p;
}
function by_name( $id ) {
	$r = call( 'read', array( 'id' => (string) $id ) );
	return array_column( $r['fields'] ?? array(), null, 'name' );
}
$pics = array();
foreach ( array( 'w-logo-blue.png', 'wordpress-logo.png' ) as $n ) {
	$pics[] = call( 'upload', array( 'name' => $n, 'data' => base64_encode( file_get_contents( ABSPATH . "wp-admin/images/$n" ) ) ) );
}
$posts = array();
foreach ( array( 'One', 'Two', 'Three' ) as $n ) {
	$posts[] = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_title' => $n ) );
}
$p  = static function ( $words, $bind = '' ) {
	return '<!-- wp:paragraph ' . ( $bind ? '{"metadata":{"name":"Mine","bindings":{"content":' . $bind . '}}} ' : '' ) . "-->\n<p>$words</p>\n<!-- /wp:paragraph -->";
};
$id = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Fields', 'post_content' => $p( 'Own words' ) . "\n\n" . $p( 'Never seen', '{"source":"core/post-meta","args":{"key":"motto"}}' ) . "\n\n" . $p( 'Never seen', '{"source":"acf/field","args":{"key":"field_day"}}' ) . "\n\n<!-- wp:image -->\n<figure class=\"wp-block-image\"><img src=\"{$pics[0]['url']}\" alt=\"\"/></figure>\n<!-- /wp:image -->" ) ) );
update_post_meta( $id, 'motto', 'The <b>motto</b>' );
$old = array( 'line' => 'A line', 'body' => '<p>Body</p>', 'size' => 5, 'cover' => $pics[0]['id'], 'kind' => 'a', 'kinds' => array( 'a', '3' ), 'day' => '20270102', 'when' => '2027-01-02 10:30:00', 'paint' => '#aa0000', 'more' => array( 'url' => 'https://example.com/a', 'title' => 'Read on', 'target' => '_blank' ), 'near' => array( $posts[1], $posts[0] ), 'best' => $posts[0], 'fixed' => 'Stays', 'word' => 'hush-hush', 'who' => 1, 'card' => array( 'field_top' => 'Top', 'field_low' => 'Low', 'field_face' => $pics[1]['id'] ) );
foreach ( $old as $k => $v ) {
	update_field( "field_$k", $v, $id );
}
fresh();
$raw = static function () use ( $id ) {
	fresh();
	$all = array();
	foreach ( get_post_meta( $id ) as $k => $v ) {
		if ( ! in_array( $k, array( '_edit_last', '_edit_lock' ), true ) ) {
			$all[ $k ] = $v;
		}
	}
	ksort( $all );
	return $all;
};
$was = $raw();
$all = by_name( $id );
$of  = static function ( $k ) use ( &$all ) {
	return $all[ "acf:field_$k" ] ?? null;
};
ok( 'each field by its kind', array( 'text', 'rich', 'number', 'image', 'choice', 'several', 'date', 'moment', 'color', 'link', 'posts', 'posts' ) === array_map( static function ( $k ) use ( $of ) {
	return $of( $k )['kind'] ?? null;
}, array( 'line', 'body', 'size', 'cover', 'kind', 'kinds', 'day', 'when', 'paint', 'more', 'near', 'best' ) ), $all );
ok( 'several choices', array( 'a', '3' ) === $of( 'kinds' )['value'] && 3 === count( $of( 'kinds' )['choices'] ), $of( 'kinds' ) );
ok( 'what is linked, in its order', array( 'Two', 'One' ) === array_column( $of( 'near' )['value'], 'title' ) && 2 === $of( 'near' )['most'] && array( 'post' ) === $of( 'near' )['from'], $of( 'near' ) );
ok( 'only one', 1 === ( $of( 'best' )['most'] ?? 0 ) && ! empty( $of( 'best' )['needed'] ), $of( 'best' ) );
ok( 'the address of a link', 'https://example.com/a' === $of( 'more' )['value'] );
ok( 'each field of a group', 'Card, Top' === ( $all['acf:field_card/field_top']['label'] ?? '' ) && 'Top' === $all['acf:field_card/field_top']['value'] && 'image' === $all['acf:field_card/field_face']['kind'], $all );
ok( 'one that is only shown', ! empty( $of( 'fixed' )['fixed'] ) && 'Stays' === $of( 'fixed' )['value'] && 'other' === $of( 'who' )['kind'] && 'admin' === $of( 'who' )['value'], $of( 'who' ) );
ok( 'a password is for nobody', false === strpos( json_encode( $all ), 'hush-hush' ) && null === $of( 'word' ) && null === $of( 'tab' ) );

$new = array( 'acf:field_line' => 'Another', 'acf:field_body' => '<p>New <strong>body</strong></p>', 'acf:field_size' => 7, 'acf:field_cover' => $pics[1]['id'], 'acf:field_kind' => 'b', 'acf:field_kinds' => array( 'b' ), 'acf:field_day' => '20280203', 'acf:field_when' => '2028-02-03 08:00:00', 'acf:field_paint' => '#00bb00', 'acf:field_more' => 'https://example.com/b', 'acf:field_near' => array( $posts[2] ), 'acf:field_best' => array( $posts[1] ), 'acf:field_card/field_top' => 'New top' );
$w   = change( $id, array( 'fields' => $new ) );
ok( 'all of them wait', isset( $w['waiting'] ) && count( $new ) === count( $w['waiting']['fields'] ), $w );
ok( 'the site is as it was', $was === $raw() );
ok( 'a block shows what waits', (bool) preg_match( '~<p[^>]*>03/02/2028</p>~', seen( $w['preview'] ) ), strstr( seen( $w['preview'] ), '<main' ) );
publish( $w );
$all = by_name( $id );

foreach ( $new as $k => $v ) {
	$got = $all[ $k ]['value'];
	$got = is_array( $got ) && isset( $got['id'] ) ? $got['id'] : ( 'posts' === $all[ $k ]['kind'] ? array_column( $got, 'id' ) : $got );
	if ( $got != $v ) { // phpcs:ignore Universal.Operators.StrictComparisons
		$bad_fields[ $k ] = $got;
	}
}
ok( 'then they are there', empty( $bad_fields ), $bad_fields ?? null );
ok( 'a link keeps its words', array( 'title' => 'Read on', 'url' => 'https://example.com/b', 'target' => '_blank' ) == get_field( 'more', $id ), get_field( 'more', $id ) ); // phpcs:ignore Universal.Operators.StrictComparisons
ok( 'the others of the group stay', 'Low' === get_post_meta( $id, 'card_low', true ) && 'New top' === get_post_meta( $id, 'card_top', true ), $raw() );
call( 'undo', array( 'change' => $w['waiting']['change'] ) );
$back = $raw();
foreach ( array_keys( $was + $back ) as $k ) {
	if ( ( $was[ $k ] ?? null ) !== ( $back[ $k ] ?? null ) ) {
		$other[ $k ] = array( $was[ $k ] ?? null, $back[ $k ] ?? null );
	}
}
ok( 'undone, all is as it was', empty( $other ), $other ?? null );

foreach ( array( 'field_line' => str_repeat( 'x', 21 ), 'field_size' => 12, 'field_kinds' => array( 'z' ), 'field_kind' => 'z', 'field_when' => 'tomorrow', 'field_paint' => 'red;}', 'field_near' => array( $id ), 'field_best' => array(), 'field_fixed' => 'No', 'field_who' => '2', 'field_cover' => $id, 'field_card/field_none' => 'x', 'field_word' => 'x' ) as $k => $v ) {
	$a = change( $id, array( 'fields' => array( "acf:$k" => $v ) ) );
	ok( "$k refuses this", isset( $a['error'] ) && ! isset( $a['waiting'] ), $a );
}
$a = change( $id, array( 'fields' => array( 'acf:field_near' => $posts ) ) );
ok( 'not more than it takes', isset( $a['error'] ), $a );
$hidden = wp_insert_post( array( 'post_type' => 'secret', 'post_status' => 'private', 'post_title' => 'Quiet' ) );
update_post_meta( $id, 'near', array( $hidden, $posts[0] ) );
$c2 = username_exists( 'pen' ) ? username_exists( 'pen' ) : wp_create_user( 'pen', 'pen', 'pen@example.com' );
( new WP_User( $c2 ) )->set_role( 'editor' );
$c2  = connect( signed_in( 'pen', 'pen' ) );
$pen = form( $c2['at']['token_endpoint'], $c2['form'] )[1]['access_token'] ?? '';
$r   = call( 'read', array( 'id' => (string) $id ), $pen );
ok( 'what one may not read is not named', false === strpos( json_encode( $r ), 'Quiet' ) && 1 === ( array_column( $r['fields'], null, 'name' )['acf:field_near']['lost'] ?? 0 ), $r['fields'] ?? $r );
$w = call( 'change', array( 'id' => (string) $id, 'version' => $r['version'], 'fields' => array( 'acf:field_near' => array( $posts[1] ) ) ), $pen );
$r = call( 'read', array( 'id' => (string) $id ), $pen );
ok( 'and is not lost by whoever does not see it', 1 === ( array_column( $r['fields'], null, 'name' )['acf:field_near']['lost'] ?? 0 ) && array( $posts[1] ) === array_column( array_column( $r['fields'], null, 'name' )['acf:field_near']['value'], 'id' ), array( $w, $r['fields'] ?? $r ) );
call( 'discard', array( 'change' => $w['waiting']['change'] ?? 0 ) );
fresh();
update_post_meta( $id, 'near', array( (string) $posts[1], (string) $posts[0] ) );

// ---- a block shows a field, or its own words
$tree = static function ( $id ) {
	return array_column( call( 'read', array( 'id' => (string) $id, 'content' => true ) )['blocks'], 'shows', 'at' );
};
ok( 'which block shows what', array( '2' => 'meta:motto', '4' => 'acf:field_day' ) == $tree( $id ), $tree( $id ) ); // phpcs:ignore Universal.Operators.StrictComparisons
$text = get_post( $id )->post_content;
$w    = change( $id, array( 'pieces' => array( array( 'at' => '0', 'bind' => 'acf:field_line' ), array( 'at' => '2', 'bind' => '' ), array( 'at' => '4', 'bind' => '' ), array( 'at' => '6', 'bind' => 'acf:field_cover' ) ) ) );
$show = seen( $w['preview'] ?? '' );
ok( 'one shows a field, the others keep their words', (bool) preg_match( '~<p[^>]*>A line</p>~', $show ) && (bool) preg_match( '~<p[^>]*>The <(b|strong)>motto</\1></p>~', $show ) && (bool) preg_match( '~<p[^>]*>02/01/2027</p>~', $show ), array( $w, strstr( $show, '<main' ) ) );
publish( $w );
$now = get_post( $id )->post_content;
ok( 'and it is so on the site', false !== strpos( $now, '"key":"field_line"' ) && false !== strpos( $now, '<p>02/01/2027</p>' ) && (bool) preg_match( '~<p>The <(b|strong)>motto<~', $now ) && false === strpos( $now, 'field_day' ) && false !== strpos( $now, '"name":"Mine"' ), $now );
ok( 'the picture is that of the field', false !== strpos( seen( get_permalink( $id ) ), 'w-logo-blue' ), $now );
call( 'undo', array( 'change' => $w['waiting']['change'] ) );
fresh();
ok( 'undone', $text === get_post( $id )->post_content );
$w    = change( $id, array( 'fields' => array( 'acf:field_day' => '20280304', 'meta:motto' => 'Sent with it' ), 'pieces' => array( array( 'at' => '2', 'bind' => '' ), array( 'at' => '4', 'bind' => '' ) ) ) );
$show = seen( $w['preview'] ?? '' );
ok( 'the words kept are those of the same change', (bool) preg_match( '~<p[^>]*>Sent with it</p>~', $show ) && (bool) preg_match( '~<p[^>]*>04/03/2028</p>~', $show ), array( $w, strstr( $show, '<main' ) ) );
call( 'discard', array( 'change' => $w['waiting']['change'] ) );
foreach ( array( array( '0', '' ), array( '0', 'acf:field_word' ), array( '0', 'acf:field_card/field_top' ), array( '0', 'acf:field_cover' ), array( '6', 'acf:field_line' ), array( '0', 'title' ), array( '0', 'meta:_edit_lock' ) ) as $x ) {
	$a = change( $id, array( 'pieces' => array( array( 'at' => $x[0], 'bind' => $x[1] ) ) ) );
	ok( "{$x[0]} cannot show \"{$x[1]}\"", isset( $a['error'] ) && ! isset( $a['waiting'] ), $a );
}

// ---- a product: its gallery and what goes with it
if ( class_exists( 'WC_Product_Simple' ) ) {
	update_option( 'woocommerce_coming_soon', 'no' );
	$made = static function ( $name ) {
		$w = new WC_Product_Simple();
		$w->set_name( $name );
		$w->set_regular_price( '10' );
		$w->set_status( 'publish' );
		return $w;
	};
	$sock = $made( 'Sock' )->save();
	$w    = $made( 'Shoe' );
	$w->set_image_id( $pics[0]['id'] );
	$w->set_gallery_image_ids( array( $pics[0]['id'] ) );
	$a = new WC_Product_Attribute();
	$a->set_name( 'Fabric' );
	$a->set_options( array( 'Wool', 'Hemp' ) );
	$a->set_visible( true );
	$w->set_attributes( array( $a ) );
	$shoe = $w->save();
	$all  = by_name( $shoe );
	ok( 'the gallery of a product', $pics[0]['id'] === ( $all['gallery']['value'][0]['id'] ?? 0 ) && array() === $all['upsells']['value'], $all );
	ok( 'and what it is made of', 'Wool, Hemp' === ( $all['attribute:fabric']['value'] ?? '' ) && ! empty( $all['attribute:fabric']['fixed'] ), $all );
	$w = change( $shoe, array( 'fields' => array( 'gallery' => array( $pics[1]['id'], $pics[0]['id'] ), 'upsells' => array( $sock ), 'cross_sells' => array( $sock ) ) ) );
	ok( 'the preview has them', isset( $w['waiting'] ) && false !== strpos( seen( $w['preview'] ), 'wordpress-logo' ) && false !== strpos( seen( $w['preview'] ), 'Sock' ), $w );
	publish( $w );
	$x = wc_get_product( $shoe );
	ok( 'then the product', array( $pics[1]['id'], $pics[0]['id'] ) === $x->get_gallery_image_ids() && array( $sock ) === $x->get_upsell_ids() && array( $sock ) === $x->get_cross_sell_ids() );
	call( 'undo', array( 'change' => $w['waiting']['change'] ) );
	fresh();
	$x = wc_get_product( $shoe );
	ok( 'and back', array( $pics[0]['id'] ) === $x->get_gallery_image_ids() && array() === $x->get_upsell_ids() );
}

// ---- where the values of a field come from, and one that comes out later
$t = call( 'list', array( 'type' => 'terms:category', 'search' => 'uncat' ) );
ok( 'categories to choose from, those of each language', count( array_unique( array_column( $t['items'] ?? array(), 'language' ) ) ) === count( $t['items'] ?? array() ) && 'Uncategorized' === $t['items'][0]['title'], $t );
ok( 'not any of them', isset( call( 'list', array( 'type' => 'terms:nav_menu' ) )['error'] ) );
$later = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'future', 'post_date' => '2031-02-03 10:00:00', 'post_title' => 'Later' ) );
$s     = by_name( $later )['status'] ?? array();
ok( 'one that comes out later says so', ! empty( $s['fixed'] ) && false !== strpos( $s['value'], '2031' ), $s );

// ---- two languages
if ( in_array( 'polylang/polylang.php', get_option( 'active_plugins' ), true ) ) {
	$en = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Hello' ) );
	$fr = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Bonjour' ) );
	pll_set_post_language( $en, 'en' );
	pll_set_post_language( $fr, 'fr' );
	pll_save_post_translations( array( 'en' => $en, 'fr' => $fr ) );
	$r = call( 'read', array( 'id' => (string) $en ) );
	ok( 'a page says its language and its translations', 'English' === ( $r['language'] ?? '' ) && array( array( 'id' => (string) $fr, 'language' => 'Français', 'title' => 'Bonjour' ) ) === $r['translations'], $r );
	$l = array_column( call( 'list', array( 'type' => 'page', 'search' => 'Bonjour' ) )['items'], 'language', 'id' );
	ok( 'also in a list', 'Français' === ( $l[ $fr ] ?? '' ), $l );
	$w = change( $en, array( 'fields' => array( 'title' => 'Hi' ) ) );
	publish( $w );
	ok( 'one language changes alone', 'Hi' === get_post( $en )->post_title && 'Bonjour' === get_post( $fr )->post_title );
}
unlink( $file );
$log = is_file( "$site/debug.log" ) ? preg_grep( '~kalka/includes~', file( "$site/debug.log" ) ) : array();
ok( 'no complaint of PHP', ! $log, implode( '', array_slice( $log, 0, 3 ) ) );
echo "$count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
