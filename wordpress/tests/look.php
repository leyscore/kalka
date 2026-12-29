<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php look.php <folder of a site made by site.sh>: changes how blocks look and where they are, then hands the page to
// editor.js, which opens it in the editor of WordPress and in a browser.

require __DIR__ . '/common.php';
wp_set_current_user( 1 );
$c   = connect( signed_in( 'admin', 'admin' ) );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
function made( $content, $type = 'page' ) {
	return (string) wp_insert_post( wp_slash( array( 'post_type' => $type, 'post_status' => 'publish', 'post_title' => 'Look', 'post_content' => $content ) ) );
}
function change( $id, $pieces ) {
	return call( 'change', array( 'id' => $id, 'version' => call( 'read', array( 'id' => $id ) )['version'], 'pieces' => $pieces ) );
}
function publish( $w ) {
	$p = call( 'publish', array( 'change' => $w['waiting']['change'] ?? 0 ) );
	fresh();
	return $p;
}
$p = static function ( $words ) {
	return "<!-- wp:paragraph -->\n<p>$words</p>\n<!-- /wp:paragraph -->";
};
$pic     = call( 'upload', array( 'name' => 'shoe.png', 'data' => base64_encode( file_get_contents( ABSPATH . 'wp-admin/images/w-logo-blue.png' ) ) ) );
$content = implode( "\n\n", array(
	$p( 'Plain' ),
	"<!-- wp:heading {\"textColor\":\"accent-1\",\"style\":{\"spacing\":{\"padding\":\"4px\"}}} -->\n<h2 class=\"wp-block-heading has-accent-1-color has-text-color\" style=\"padding:4px\">Title</h2>\n<!-- /wp:heading -->",
	"<!-- wp:group {\"layout\":{\"type\":\"constrained\"}} -->\n<div class=\"wp-block-group\">" . $p( 'In a group' ) . "\n\n" . $p( 'Second' ) . "</div>\n<!-- /wp:group -->",
	"<!-- wp:buttons -->\n<div class=\"wp-block-buttons\"><!-- wp:button -->\n<div class=\"wp-block-button\"><a class=\"wp-block-button__link wp-element-button\" href=\"/buy\">Buy</a></div>\n<!-- /wp:button --></div>\n<!-- /wp:buttons -->",
	"<!-- wp:image {\"id\":{$pic['id']},\"sizeSlug\":\"large\"} -->\n<figure class=\"wp-block-image size-large\"><img src=\"{$pic['url']}\" alt=\"\" class=\"wp-image-{$pic['id']}\"/></figure>\n<!-- /wp:image -->",
	"<!-- wp:list -->\n<ul class=\"wp-block-list\"><!-- wp:list-item -->\n<li>One</li>\n<!-- /wp:list-item -->\n\n<!-- wp:list-item -->\n<li>Two</li>\n<!-- /wp:list-item --></ul>\n<!-- /wp:list -->",
	"<!-- wp:paragraph {\"lock\":{\"move\":true,\"remove\":true}} -->\n<p>Locked</p>\n<!-- /wp:paragraph -->",
) );
$id = made( $content );
$r  = call( 'read', array( 'id' => $id, 'content' => true ) );
$at = array();
foreach ( $r['pieces'] as $x ) {
	$at[ wp_strip_all_tags( $x['html'] ?? 'image' ) ] = $x['at'];
}
$group = $r['blocks'][2]['at'];
ok( 'the tree of the page', 'core/group' === $r['blocks'][2]['block'] && 2 === count( $r['blocks'][2]['blocks'] ) && array( 'move', 'remove' ) === $r['blocks'][6]['locked'], $r['blocks'] );
ok( 'where a button leads', array( '/buy' ) === array_values( array_filter( array_column( $r['pieces'], 'link' ) ) ), $r['pieces'] );

// ---- one block
$all = array( 'color' => '#112233', 'background-color' => 'rgb(250, 240, 230)', 'padding' => '10px 20px', 'margin-top' => '30px', 'border-radius' => '12px', 'border-width' => '2px', 'border-style' => 'solid', 'border-color' => '#445566', 'font-size' => '21px', 'line-height' => '1.7', 'letter-spacing' => '1px', 'font-weight' => '700', 'text-transform' => 'uppercase', 'box-shadow' => '0px 2px 4px 0px rgba(0, 0, 0, 0.5)', 'opacity' => '0.9' );
$w   = change( $id, array(
	array( 'at' => $at['Plain'], 'style' => $all ),
	array( 'at' => $at['Title'], 'style' => array( 'color' => 'var(--wp--preset--color--base)', 'padding-left' => '40px' ) ),
	array( 'at' => $group, 'style' => $all ),
	array( 'at' => $at['Buy'], 'style' => $all, 'link' => '/now?a=1&b=2', 'html' => 'Now' ),
	array( 'at' => $at['Buy'], 'style' => array( 'background-color' => '#ff0000' ), 'state' => ':hover' ),
	array( 'at' => $at['image'], 'style' => array( 'border-radius' => '40px', 'width' => '50%' ) ),
	array( 'at' => $at['One'], 'style' => $all ),
	array( 'at' => $at['Second'], 'style' => array( 'font-size' => '11px', 'text-align' => 'center' ), 'size' => 'mobile' ),
) );
ok( 'looks wait', isset( $w['waiting'] ), $w );
ok( 'and are not public', false === strpos( seen( get_permalink( (int) $id ) ), '#112233' ) );
ok( 'and are previewed', false !== strpos( seen( $w['preview'] ), 'background-color:#ff0000!important' ), substr( seen( $w['preview'] ), 0, 0 ) );
$done = publish( $w );
ok( 'and published', 'live' === ( $done['state'] ?? '' ), $done );
$styled = get_post( (int) $id )->post_content;
ok( 'a color of the site by its name', false !== strpos( $styled, '<!-- wp:heading {"style":{"spacing":{"padding":{"top":"4px","right":"4px","bottom":"4px","left":"40px"}}},"textColor":"base"} -->' ) && false === strpos( $styled, 'accent-1' ), $styled );
foreach ( array( 'red; } body { display: none', 'url(https://a.b/c)', '</style><script>', '\\3c', 'red !important', 'calc(1px' ) as $v ) {
	ok( "no harm by $v", 'value' === ( change( $id, array( array( 'at' => '0', 'style' => array( 'color' => $v ) ) ) )['error'] ?? '' ) );
}
ok( 'nor by a property', 'value' === ( change( $id, array( array( 'at' => '0', 'style' => array( 'behavior' => 'x' ) ) ) )['error'] ?? '' ) );
$evil = made( '<!-- wp:paragraph {"metadata":{"kalka":{"all":{"color":"red}</style><script>alert(1)</script>","opacity":"0.3"},"x{}":{"color":"red"}}}} --><p>x</p><!-- /wp:paragraph -->' );
$seen = seen( get_permalink( (int) $evil ) );
ok( 'nor by a content from elsewhere', false === strpos( $seen, 'alert(1)' ) && false !== strpos( $seen, 'opacity:0.3' ) );
wp_delete_post( (int) $evil, true );
$w = change( $id, array(
	array( 'at' => $at['Plain'], 'style' => array_fill_keys( array_keys( $all ), '' ) ),
	array( 'at' => $group, 'style' => array_fill_keys( array_keys( $all ), '' ) ),
	array( 'at' => $at['Buy'], 'style' => array_fill_keys( array_keys( $all ), '' ), 'link' => '/buy', 'html' => 'Buy' ),
	array( 'at' => $at['Buy'], 'style' => array( 'background-color' => '' ), 'state' => ':hover' ),
	array( 'at' => $at['One'], 'style' => array_fill_keys( array_keys( $all ), '' ) ),
	array( 'at' => $at['image'], 'style' => array( 'border-radius' => '', 'width' => '' ) ),
	array( 'at' => $at['Second'], 'style' => array( 'font-size' => '', 'text-align' => '' ), 'size' => 'mobile' ),
) );
$back = Kalka\Changes\waiting( $id )->new['content'];
$cut  = static function ( $s ) {
	return preg_replace( '~<!-- wp:heading.*?/wp:heading -->~s', '', $s );
};
ok( 'taken away, nothing is left of it', $cut( $content ) === $cut( $back ), $back );
call( 'discard', array( 'change' => $w['waiting']['change'] ) );

// ---- blocks that come and go
$id2 = made( $content );
$w   = change( $id2, array(
	array( 'at' => $at['Plain'], 'move' => array( 'near' => $at['Second'], 'side' => 'before' ) ),
	array( 'at' => $at['Title'], 'remove' => true ),
	array( 'at' => $at['Two'], 'move' => array( 'near' => $at['One'], 'side' => 'before' ) ),
	array( 'at' => $at['One'], 'copy' => true ),
	array( 'at' => $at['Buy'], 'copy' => true ),
	array( 'at' => $at['image'], 'insert' => array( 'blocks' => $p( 'New' ) . $p( 'Newer' ), 'side' => 'before' ) ),
	array( 'at' => $at['Second'], 'html' => 'Still second' ),
	array( 'at' => $at['In a group'], 'remove' => true ),
) );
publish( $w );
$moved = get_post( (int) $id2 )->post_content;
ok( 'moved, copied, added, removed', array( 'Plain', 'Still second', 'Buy', 'Buy', 'New', 'Newer', 'image', 'Two', 'One', 'One', 'Locked' ) === array_map( static function ( $x ) {
	return wp_strip_all_tags( $x['html'] ?? 'image' );
}, call( 'read', array( 'id' => $id2 ) )['pieces'] ), array( $w, $moved ) );
$r = call( 'read', array( 'id' => $id2 ) );
foreach ( array(
	array( 'locked', array( 'at' => end( $r['pieces'] )['at'], 'remove' => true ) ),
	array( 'place', array( 'at' => $r['pieces'][7]['at'], 'move' => array( 'near' => '0', 'side' => 'after' ) ) ),
	array( 'place', array( 'at' => '0', 'move' => array( 'near' => '0.0', 'side' => 'after' ) ) ),
	array( 'place', array( 'at' => $r['pieces'][7]['at'], 'insert' => array( 'blocks' => $p( 'x' ), 'side' => 'after' ) ) ),
	array( 'value', array( 'at' => '0', 'insert' => array( 'blocks' => 'words', 'side' => 'after' ) ) ),
) as $x ) {
	$e = change( $id2, array( $x[1] ) );
	ok( 'not anywhere', $x[0] === ( $e['error'] ?? '' ), array( $x, $e ) );
}
call( 'undo', array( 'change' => $w['waiting']['change'] ) );
fresh();
ok( 'and undone, letter for letter', $content === get_post( (int) $id2 )->post_content );
publish( change( $id2, array( array( 'at' => $at['Plain'], 'copy' => true ), array( 'at' => $at['One'], 'remove' => true ), array( 'at' => $at['Two'], 'remove' => true ) ) ) );

// ---- a publication cut short
global $wpdb;
$whole = get_post( (int) $id2 )->post_content;
$n = call( 'change', array( 'id' => $id2, 'fields' => array( 'title' => 'Cut', 'content' => 'Short' ) ) )['waiting']['change'];
$wpdb->update( Kalka\Changes\table(), array( 'state' => 'moving', 'live' => gmdate( 'Y-m-d H:i:s', time() - 600 ) ), array( 'id' => $n ) );
wp_update_post( array( 'ID' => (int) $id2, 'post_title' => 'Cut' ) );
ok( 'half done, it waits', $n === ( call( 'changes' )['changes'][0]['change'] ?? 0 ) );
$x = call( 'publish', array( 'change' => $n ) );
fresh();
ok( 'and goes on', 'live' === ( $x['state'] ?? '' ) && 'Short' === get_post( (int) $id2 )->post_content, $x );
call( 'undo', array( 'change' => $n ) );
fresh();
ok( 'and is all taken back', 'Look' === get_post( (int) $id2 )->post_title && $whole === get_post( (int) $id2 )->post_content, get_post( (int) $id2 )->post_title );

// ---- everywhere
$s    = call( 'read', array( 'id' => 'styles' ) );
$was  = $s['look'];
$link = get_permalink( (int) $id );
$slug = call( 'site' )['colors'][0]['slug'] ?? '';
$w    = call( 'change', array( 'id' => 'styles', 'version' => $s['version'], 'colors' => array( $slug => '#123456' ), 'looks' => array(
	array( 'what' => 'core/button', 'style' => array( 'background-color' => '#654321', 'border-radius' => '3px' ) ),
	array( 'what' => 'core/button', 'style' => array( 'opacity' => '0.5' ), 'state' => ':hover' ),
	array( 'what' => 'h2', 'style' => array( 'font-size' => '19px' ), 'size' => 'mobile' ),
) ) );
ok( 'the whole site waits', array_key_exists( 'touches', $s ) && null === $s['touches'] && isset( $w['waiting'] ), $w );
$pre = seen( call( 'preview', array( 'id' => $id ) )['url'] );
ok( 'and is previewed', false !== strpos( $pre, '#123456' ) && false !== strpos( $pre, '#654321' ) && false !== strpos( $pre, 'opacity: 0.5' ) && false === strpos( seen( $link ), '#654321' ), array( $w, $slug, strpos( $pre, '#123456' ), strpos( $pre, '#654321' ), strpos( $pre, 'opacity: 0.5' ) ) );
$n = $w['waiting']['change'];
$x = publish( $w );
ok( 'and published', false !== strpos( seen( $link ), '#654321' ), $x );
$s = call( 'read', array( 'id' => 'styles' ) );
$w = call( 'change', array( 'id' => 'styles', 'looks' => array( array( 'what' => 'core/button', 'style' => array( 'opacity' => '' ), 'state' => ':hover' ), array( 'what' => 'h2', 'style' => array( 'font-size' => '' ), 'size' => 'mobile' ) ) ) );
ok( 'rules go one by one', false === strpos( wp_json_encode( Kalka\Changes\waiting( 'styles' )->new ), 'opacity' ), Kalka\Changes\waiting( 'styles' ) );
call( 'discard', array( 'change' => $w['waiting']['change'] ) );
if ( ! in_array( '--keep', $argv, true ) ) {
	call( 'undo', array( 'change' => $n ) );
	ok( 'and undone', $was === call( 'read', array( 'id' => 'styles' ) )['look'], $was );
}
ok( 'no color that is not there', 'value' === ( call( 'change', array( 'id' => 'styles', 'colors' => array( $slug => 'red}' ) ) )['error'] ?? '' ) );

$log = is_file( "$site/debug.log" ) ? implode( "\n", array_unique( array_filter( file( "$site/debug.log" ), static function ( $l ) { return false !== strpos( $l, 'kalka' ); } ) ) ) : '';
ok( 'no complaint of PHP', '' === $log, $log );
echo get_bloginfo( 'version' ), ', ', wp_get_theme()->get( 'Name' ), ": $count checks, $bad wrong\n";
echo "PAGES $home $id $id2\n";
exit( $bad ? 1 : 0 );
