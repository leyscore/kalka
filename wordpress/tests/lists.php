<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php lists.php <folder of a site made by site.sh>: a list of contents on a page shows a field of each of them, and a
// new page that is thrown away is gone.

$file = rtrim( $argv[1], '/' ) . '/wp-content/mu-plugins/lists.php';
is_dir( dirname( $file ) ) || mkdir( dirname( $file ) );
file_put_contents( $file, "<?php\nadd_action( 'init', function () { register_post_meta( 'post', 'baker', array( 'type' => 'string', 'single' => true, 'show_in_rest' => true ) ); } );\n" );
require __DIR__ . '/common.php';
wp_set_current_user( 1 );
$jar = signed_in( 'admin', 'admin' );
$c   = connect( $jar );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
$post = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_title' => 'Rye' ) );
update_post_meta( $post, 'baker', 'Made by Ana' );
$id  = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Breads', 'post_content' => "<!-- wp:paragraph -->\n<p>Alone</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:query {\"query\":{\"perPage\":3,\"postType\":\"post\",\"inherit\":false}} -->\n<div class=\"wp-block-query\"><!-- wp:post-template -->\n<!-- wp:paragraph -->\n<p>Who made it</p>\n<!-- /wp:paragraph -->\n<!-- /wp:post-template --></div>\n<!-- /wp:query -->" ) ) );
fresh();
$read  = call( 'read', array( 'id' => (string) $id ) );
$at_of = static function ( $words ) use ( $read ) {
	foreach ( $read['pieces'] ?? array() as $at => $b ) {
		if ( false !== strpos( json_encode( $b ), $words ) ) {
			return (string) ( $b['at'] ?? $at );
		}
	}
	return '';
};
$bind = static function ( $at ) use ( $id, $read ) {
	return call( 'change', array( 'id' => (string) $id, 'version' => $read['version'], 'pieces' => array( array( 'at' => $at, 'bind' => 'meta:baker' ) ) ) );
};
$no = $bind( $at_of( 'Alone' ) );
ok( 'a page has no baker', ! isset( $no['waiting'] ), $no );
$w = $bind( $at_of( 'Who made it' ) );
ok( 'each bread of its list has one', isset( $w['waiting'] ), $w );
ok( 'and it shows', false !== strpos( seen( $w['preview'] ?? '' ), 'Made by Ana' ), $w );
call( 'discard', array( 'change' => $w['waiting']['change'] ?? 0 ) );

$new = call( 'create', array( 'type' => 'page', 'title' => 'Winter' ) );
$ref = (string) ( $new['waiting']['id'] ?? '' );
ok( 'a new page is there', 'Winter' === ( call( 'read', array( 'id' => $ref ) )['title'] ?? '' ), $new );
call( 'discard', array( 'change' => $new['waiting']['change'] ?? 0 ) );
fresh();
$gone = call( 'read', array( 'id' => $ref ) );
ok( 'thrown away, it is gone', false !== strpos( json_encode( $gone ), 'gone' ), $gone );

wp_delete_post( $post, true );
wp_delete_post( $id, true );
unlink( $file );
$log = is_file( "$site/debug.log" ) ? preg_grep( '~kalka/includes~', file( "$site/debug.log" ) ) : array();
ok( 'no complaint of PHP', ! $log, implode( '', array_slice( $log, 0, 3 ) ) );
echo "$count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
