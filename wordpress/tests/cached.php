<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php cached.php <folder of a site made by site.sh, where a cache of pages is on>: what visitors get after a page and
// the styles of the site change, and that the cache never keeps a preview.

require __DIR__ . '/common.php';
wp_set_current_user( 1 );
$c   = connect( signed_in( 'admin', 'admin' ) );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
$add = static fn( $title ) => wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => $title, 'post_content' => "<!-- wp:paragraph -->\n<p>Words of $title.</p>\n<!-- /wp:paragraph -->" ) );
$one = $add( 'One' );
$two = $add( 'Two' );
// Some keep a page only from the second time.
for ( $i = 0; $i < 3; $i++ ) {
	seen( get_permalink( $one ) );
	seen( get_permalink( $two ) );
	sleep( 1 );
}
// Written behind the back of WordPress: only a cache still says the words of before.
$wpdb->update( $wpdb->posts, array( 'post_content' => 'Behind its back' ), array( 'ID' => $two ) );
ok( 'there is a cache', false === strpos( seen( get_permalink( $two ) ), 'Behind its back' ) );

$read = call( 'read', array( 'id' => (string) $one ) );
$sent = call( 'change', array( 'id' => (string) $one, 'version' => $read['version'], 'pieces' => array( array( 'at' => $read['pieces'][0]['at'], 'html' => 'New words.' ) ) ) );
ok( 'preview', false !== strpos( seen( $sent['preview'] ), 'New words.' ), $sent );
ok( 'preview again', false !== strpos( seen( $sent['preview'] ), 'New words.' ) );
ok( 'visitors see nothing of it', false === strpos( seen( get_permalink( $one ) ), 'New words.' ) );
call( 'publish', array( 'change' => $sent['waiting']['change'] ) );
ok( 'published', false !== strpos( seen( get_permalink( $one ) ), 'New words.' ) );
call( 'undo', array( 'change' => $sent['waiting']['change'] ) );
ok( 'undone', false === strpos( seen( get_permalink( $one ) ), 'New words.' ) );

seen( get_permalink( $two ) );
$look = call( 'change', array( 'id' => 'styles', 'looks' => array( array( 'what' => 'core/paragraph', 'style' => array( 'color' => '#a1b2c3' ) ) ) ) );
ok( 'looks wait', isset( $look['waiting']['change'] ), $look );
ok( 'not for visitors', false === strpos( seen( get_permalink( $two ) ), '#a1b2c3' ) );
call( 'publish', array( 'change' => $look['waiting']['change'] ) );
ok( 'everywhere', false !== strpos( seen( get_permalink( $two ) ), '#a1b2c3' ) );
call( 'undo', array( 'change' => $look['waiting']['change'] ) );
ok( 'nowhere again', false === strpos( seen( get_permalink( $two ) ), '#a1b2c3' ) );
echo get_bloginfo( 'version' ), ', ', implode( ', ', array_diff( array_map( 'dirname', get_option( 'active_plugins' ) ), array( 'kalka', 'woocommerce' ) ) ), ": $count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
