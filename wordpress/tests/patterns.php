<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php patterns.php <folder of a site made by site.sh>: the templates of a theme are mostly names of patterns. What is in
// them can be changed, the rest of the page stays the same to the letter, and undoing gives the theme its file back.
// The front page must still list the articles.

require __DIR__ . '/common.php';
wp_set_current_user( 1 );
$c   = connect( signed_in( 'admin', 'admin' ) );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
/** A page without what is new each time it is drawn. */
function still( $h ) {
	$h = substr( $h, (int) strpos( $h, '<body' ) );
	$h = preg_replace( '~<(script|style)\b.*?</\1>~s', '', $h );
	$h = preg_replace( '~(wp-(?:container|elements|block)-[a-z0-9-]*?|modal-|[a-z-]*nonce[a-z-]*" value="|aria-controls="|id=")[0-9a-f-]*\d[0-9a-f-]*~', '$1', $h );
	return trim( preg_replace( '~\s+~', ' ', preg_replace( '~>\s+<~', '><', $h ) ) );
}
$places = array( 'home' => '/', 'index' => '/', '404' => '/nothing-here-at-all/', 'search' => '/?s=hello', 'single' => '/hello-world/', 'archive' => '/category/uncategorized/' );
$tried  = 0;
foreach ( $places as $slug => $where ) {
	$id   = get_stylesheet() . '//' . $slug;
	$file = get_block_template( $id );
	if ( ! $file || false === strpos( $file->content, 'wp:pattern' ) || 'index' === $slug && get_block_template( get_stylesheet() . '//home' ) ) {
		continue;
	}
	++$tried;
	$r   = call( 'read', array( 'id' => "wp_template:$id" ) );
	$was = still( seen( home_url( $where ) ) );
	// One whose words are on the page as they are written.
	$one = null;
	foreach ( $r['pieces'] ?? array() as $p ) {
		if ( 'text' === $p['kind'] && 1 === substr_count( $was, '>' . trim( $p['html'] ) . '<' ) ) {
			$one = $p;
			break;
		}
	}
	if ( ! $one ) {
		echo "$slug: no words of its own on the page\n";
		continue;
	}
	$w = call( 'change', array( 'id' => "wp_template:$id", 'version' => $r['version'], 'pieces' => array( array( 'at' => $one['at'], 'html' => 'Said by Kalka' ) ) ) );
	ok( "$slug: words of a pattern are taken", isset( $w['waiting'] ), $w );
	$h = seen( call( 'preview', array( 'id' => "wp_template:$id", 'marks' => true ) )['url'] ?? home_url( $where ) );
	ok( "$slug: online, nothing yet", still( seen( home_url( $where ) ) ) === $was );
	call( 'publish', array( 'change' => $w['waiting']['change'] ) );
	fresh();
	$now = still( seen( home_url( $where ) ) );
	$to  = str_replace( '>' . trim( $one['html'] ) . '<', '>Said by Kalka<', $was );
	$i   = strspn( $now ^ $to, "\0" );
	ok( "$slug: only these words changed", $now === $to, array( substr( $now, max( 0, $i - 150 ), 330 ), substr( $to, max( 0, $i - 150 ), 330 ) ) );
	call( 'undo', array( 'change' => $w['waiting']['change'] ) );
	fresh();
	ok( "$slug: the theme has its file back", 'theme' === get_block_template( $id )->source && still( seen( home_url( $where ) ) ) === $was );
}
// A pattern that names itself does not turn for ever, and one that is not there stays as it is.
register_block_pattern( 'trial/round', array( 'title' => 'Round', 'content' => '<!-- wp:paragraph --><p>Once</p><!-- /wp:paragraph --><!-- wp:pattern {"slug":"trial/round"} /-->' ) );
$all = Kalka\Blocks\parsed( '<!-- wp:group --><div class="wp-block-group"><!-- wp:pattern {"slug":"trial/round"} /--><!-- wp:pattern {"slug":"trial/none"} /--></div><!-- /wp:group -->' );
ok( 'a pattern in itself', array( 'core/paragraph', 'core/pattern', 'core/pattern' ) === array_column( $all[0]['innerBlocks'], 'blockName' ) && 3 === count( array_filter( $all[0]['innerContent'], 'is_null' ) ), $all );
// What a plugin keeps for itself is not a field for people, unless it has a name for them.
register_post_meta( 'post', '_trial_data', array( 'type' => 'string', 'single' => true, 'show_in_rest' => true, 'auth_callback' => '__return_true' ) );
register_post_meta( 'post', '_trial_named', array( 'type' => 'string', 'single' => true, 'show_in_rest' => true, 'label' => 'Subtitle', 'auth_callback' => '__return_true' ) );
$own = Kalka\Own\fields( (object) array( 'post' => get_post( 1 ), 'type' => 'post' ) );
ok( 'private data is not shown', ! isset( $own['meta:_trial_data'] ), $own );
ok( 'one with a name is', version_compare( get_bloginfo( 'version' ), '6.7', '<' ) || isset( $own['meta:_trial_named'] ), $own );
echo "$count tried, $bad wrong, $tried templates\n";
exit( $bad ? 1 : 0 );
