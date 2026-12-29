<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php try.php <folder of a site made by site.sh>: uses the plugin as an app and as a person do, over the network, and
// looks at what the site then holds.

require __DIR__ . '/common.php';

// ---- signing in
$jar = signed_in( 'admin', 'admin' );
// The first visit after WooCommerce is there goes to its own welcome.
http( admin_url(), array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar, CURLOPT_FOLLOWLOCATION => true ) );
$c   = connect( $jar );
ok( 'the page names the app without its markup', false !== strpos( $c['seen'][2], 'Connect Kalka to this site?' ), $c['seen'][2] );
ok( 'the browser goes back with the state', 'a b&c' === ( $c['got']['state'] ?? '' ) && 0 === strpos( $c['to'][1], 'http://127.0.0.1:51234/signed-in?' ), $c['to'] ?? $c['went'] );
$no = form( $c['at']['token_endpoint'], array( 'code_verifier' => b64( random_bytes( 32 ) ) ) + $c['form'] );
ok( 'a wrong proof gives nothing', 400 === $no[0], $no );
ok( 'and spends the code', 400 === form( $c['at']['token_endpoint'], $c['form'] )[0] );
$c   = connect( $jar );
$got = form( $c['at']['token_endpoint'], $c['form'] );
ok( 'a key', 200 === $got[0] && ! empty( $got[1]['refresh_token'] ), $got );
ok( 'a code is used once', 400 === form( $c['at']['token_endpoint'], $c['form'] )[0] );
$key = $got[1]['access_token'];
ok( 'the key is not kept as it is', false === strpos( json_encode( get_user_meta( 1, 'kalka_keys', true ) ), explode( '.', $key )[2] ) );
foreach ( array( array( 'redirect_uri' => 'http://127.0.0.1:1/other' ), array( 'redirect_uri' => 'https://evil.example/signed-in' ), array( 'client_id' => 'x.y' ) ) as $w ) {
	$x = connect( $jar, true, $w );
	ok( 'a wrong link is refused', ! isset( $x['got'] ) && false !== strpos( $x['seen'][2], 'This link does not work' ), $w );
}
$x = connect( $jar, true, array( 'code_challenge_method' => 'plain' ) );
ok( 'no sign-in without proof', 302 === $x['seen'][0] && false !== strpos( $x['seen'][1], 'error=invalid_request' ), $x['seen'][1] );
foreach ( array( 'javascript:alert(1)', 'http://example.com/', 'data:text/html,x', "https://a.b/\r\nX: y", 'https://u:p@a.b/' ) as $u ) {
	ok( "an app cannot ask to go to $u", 400 === post_json( $c['at']['registration_endpoint'], array( 'redirect_uris' => array( $u ) ) )[0] );
}

// ---- what a key opens
$h = array( CURLOPT_HTTPHEADER => array( "Authorization: Bearer $key" ) );
ok( 'not the rest of the site', in_array( http( rest_url( 'wp/v2/users/me' ), $h )[0], array( 401, 403 ), true ) );
foreach ( array( '/wp-json/kalka/v1/mcp?rest_route=/wp/v2/users/me', '/?rest_route=/wp/v2/users/me&x=/kalka/v1/mcp', '/wp-json/wp/v2/users/me?/kalka/v1/mcp' ) as $u ) {
	$a = http( $home . $u, $h );
	ok( "nor by a trick $u", ! isset( json_decode( $a[2], true )['id'] ), $a[2] );
}
$a = http( $home . '/wp-json/kalka/v1/mcp', $h + array( CURLOPT_POSTFIELDS => 'rest_route=/wp/v2/users/me' ) );
ok( 'nor by a form', ! isset( json_decode( $a[2], true )['slug'] ), $a[2] );
$a = http( $home . '/wp-admin/admin-ajax.php/wp-json/kalka/v1/mcp?action=heartbeat', $h );
ok( 'nor in the back office', false === ( json_decode( $a[2], true )['wp-auth-check'] ?? null ), $a[2] );
ok( 'a key also comes by its own header', 'wordpress' === ( json_decode( post_json( rest_url( 'kalka/v1/mcp' ), array( 'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => array( 'name' => 'site' ) ), array( "X-Kalka-Key: $key" ) )[2], true )['result']['structuredContent']['tool'] ?? '' ) );
ok( 'a wrong key opens nothing', 401 === ( call( 'site', array(), substr( $key, 0, -3 ) . 'abc' )['http'] ?? 0 ) );
$plain = post_json( $home . '/?rest_route=/kalka/v1/mcp', array( 'jsonrpc' => '2.0', 'id' => 7, 'method' => 'ping' ), array( "Authorization: Bearer $key" ) );
ok( 'also without written addresses', 7 === ( json_decode( $plain[2], true )['id'] ?? 0 ), $plain[2] );

// ---- renewing
$r   = $got[1]['refresh_token'];
$new = form( $c['at']['token_endpoint'], array( 'grant_type' => 'refresh_token', 'refresh_token' => $r ) );
ok( 'a key is renewed', 200 === $new[0], $new );
ok( 'the last one is worth nothing', 401 === ( call( 'site' )['http'] ?? 0 ) );
$two = form( $c['at']['token_endpoint'], array( 'grant_type' => 'refresh_token', 'refresh_token' => $r ) );
ok( 'two windows may renew at once', 200 === $two[0], $two );
fresh();
$all = get_user_meta( 1, 'kalka_keys', true );
$id  = explode( '.', $key )[1];
$key = $two[1]['access_token'];
$all[ $id ]['last_at'] = time() - 3600;
update_user_meta( 1, 'kalka_keys', $all );
form( $c['at']['token_endpoint'], array( 'grant_type' => 'refresh_token', 'refresh_token' => $r ) );
ok( 'one used long ago closes the door', 401 === ( call( 'site' )['http'] ?? 0 ) );
$c   = connect( $jar );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];

// ---- reading
$s = call( 'site' );
ok( 'the site', 'Shoes' === ( $s['name'] ?? '' ) && $s['can']['publish'] && 'USD' === ( $s['shop']['currency'] ?? '' ) && $s['colors'] && $s['fonts'], $s );
$names = array_column( $s['types'], 'name' );
ok( 'its types', ! array_diff( array_merge( array( 'post', 'page', 'product', 'wp_navigation' ), wp_is_block_theme() ? array( 'wp_template', 'wp_template_part' ) : array() ), $names ), $names );
$png = base64_encode( file_get_contents( ABSPATH . 'wp-admin/images/w-logo-blue.png' ) );
$pic = call( 'upload', array( 'name' => 'shoe.png', 'data' => $png, 'alt' => 'A "blue" shoe' ) );
ok( 'a picture goes in the library', ( $pic['id'] ?? 0 ) > 0 && 'A "blue" shoe' === $pic['alt'], $pic );
ok( 'once', ( call( 'upload', array( 'name' => 'again.png', 'data' => $png ) )['id'] ?? 0 ) === ( $pic['id'] ?? 1 ) );
ok( 'no program goes there', 'value' === ( call( 'upload', array( 'name' => 'x.php', 'data' => base64_encode( '<?php' ) ) )['error'] ?? '' ) );
$fake = call( 'upload', array( 'name' => 'x.png', 'data' => base64_encode( '<?php echo 1;' ) ) );
ok( 'nor under a false name', isset( $fake['error'] ), $fake );

$content = '<!-- wp:heading {"className":"big"} -->' . "\n" . '<h2 class="wp-block-heading big">Our <em>best</em> shoes</h2>' . "\n" . '<!-- /wp:heading -->' . "\n\n"
	. '<!-- wp:columns --><div class="wp-block-columns"><!-- wp:column {"width":"33%"} --><div class="wp-block-column" style="flex-basis:33%"><!-- wp:paragraph {"style":{"color":{"text":"#ff0000"}}} -->' . "\n" . '<p class="has-text-color" style="color:#ff0000">Made to last, 100\% \u0041.</p>' . "\n" . '<!-- /wp:paragraph -->'
	. '<!-- wp:buttons --><div class="wp-block-buttons"><!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/buy">Buy</a></div><!-- /wp:button --></div><!-- /wp:buttons --></div><!-- /wp:column --></div><!-- /wp:columns -->' . "\n\n"
	. '<!-- wp:list --><ul class="wp-block-list"><!-- wp:list-item --><li>One<!-- wp:list --><ul class="wp-block-list"><!-- wp:list-item --><li>Inner</li><!-- /wp:list-item --></ul><!-- /wp:list --></li><!-- /wp:list-item --></ul><!-- /wp:list -->' . "\n\n"
	. '<!-- wp:image {"id":999,"sizeSlug":"large"} --><figure class="wp-block-image size-large"><img src="' . $home . '/old.png" alt="Old" class="wp-image-999"/></figure><!-- /wp:image -->';
wp_set_current_user( 1 );
$page = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Best "shoes" \o/', 'post_content' => $content ) ) );
$r    = call( 'read', array( 'id' => (string) $page ) );
$at   = array();
foreach ( $r['pieces'] ?? array() as $p ) {
	$at[ $p['html'] ?? 'image' ] = $p['at'];
}
ok( 'the pieces of a page', array( 'Our <em>best</em> shoes', 'Made to last, 100\% \u0041.', 'Buy', 'One', 'Inner', 'image' ) === array_keys( $at ), $r );
ok( 'listed', in_array( (string) $page, array_column( call( 'list', array( 'type' => 'page' ) )['items'], 'id' ), true ) && 1 === call( 'list', array( 'type' => 'page', 'search' => 'Best' ) )['total'] );

// ---- a change waits
$link = get_permalink( $page );
$w    = call( 'change', array( 'id' => (string) $page, 'version' => $r['version'], 'fields' => array( 'title' => 'New "title" \n' ), 'pieces' => array(
	array( 'at' => $at['Our <em>best</em> shoes'], 'html' => 'Une <strong>été</strong> \u00e9 <script>alert(1)</script>$1 \\1' ),
	array( 'at' => $at['Buy'], 'html' => 'Buy now' ),
	array( 'at' => $at['One'], 'html' => 'First' ),
	array( 'at' => $at['image'], 'image' => array( 'id' => $pic['id'] ) ),
) ) );
ok( 'it waits', 'waiting' === ( $w['waiting']['state'] ?? '' ), $w );
$pub = seen( $link );
ok( 'visitors see nothing of it', false !== strpos( $pub, 'Our <em>best</em> shoes' ) && false === strpos( $pub, 'Buy now' ) );
$pre = seen( $w['preview'] );
ok( 'the preview shows it', false !== strpos( $pre, 'Une <strong>été</strong>' ) && false !== strpos( $pre, 'Buy now' ) && false !== strpos( $pre, $pic['url'] ) && false === strpos( $pre, 'alert(1)</script>' ), substr( $pre, strpos( $pre, '<main' ), 1500 ) );
ok( 'its title too', false !== strpos( $pre, 'New &#8220;title&#8221;' ), substr( $pre, strpos( $pre, '<title' ), 200 ) );
ok( 'no search engine keeps it', false !== stripos( http( $w['preview'] )[1], 'X-Robots-Tag: noindex' ) );
ok( 'a link changed by hand shows nothing', false === strpos( seen( preg_replace( '/.$/', 'z', $w['preview'] ) ), 'Buy now' ) );
$old = call( 'change', array( 'id' => (string) $page, 'version' => $r['version'], 'pieces' => array( array( 'at' => '0', 'html' => 'x' ) ) ) );
ok( 'places of an older state are refused', 'version' === ( $old['error'] ?? '' ), $old );
$old = call( 'change', array( 'id' => (string) $page, 'version' => $w['version'], 'pieces' => array( array( 'at' => '9.9', 'html' => 'x' ) ) ) );
ok( 'and places that are nowhere', 'place' === ( $old['error'] ?? '' ), $old );
$more = call( 'change', array( 'id' => (string) $page, 'version' => $w['version'], 'pieces' => array( array( 'at' => $at['Inner'], 'html' => 'Deep' ) ) ) );
ok( 'changes add up', $more['waiting']['change'] === $w['waiting']['change'] && 1 === count( call( 'changes' )['changes'] ), $more );

// ---- publishing, undoing
$n = $w['waiting']['change'];
$p = call( 'publish', array( 'change' => $n ) );
ok( 'published', 'live' === ( $p['state'] ?? '' ), $p );
fresh();
$is = get_post( $page );
$want = strtr( $content, array( 'Our <em>best</em> shoes' => Kalka\Blocks\inline( 'Une <strong>été</strong> \u00e9 <script>alert(1)</script>$1 \\1' ), '>Buy<' => '>Buy now<', '<li>One' => '<li>First', '>Inner<' => '>Deep<', '"id":999' => '"id":' . $pic['id'], 'src="' . $home . '/old.png" alt="Old" class="wp-image-999"' => 'src="' . $pic['url'] . '" alt="A &quot;blue&quot; shoe" class="wp-image-' . $pic['id'] . '"' ) );
ok( 'nothing else has moved', $want === $is->post_content,  array( substr( $is->post_content, strspn( $is->post_content ^ $want, "\0" ) - 60, 160 ), substr( $want, strspn( $is->post_content ^ $want, "\0" ) - 60, 160 ) ) );
ok( 'letter for letter', 'New "title" \n' === $is->post_title, $is->post_title );
ok( 'WordPress keeps a revision', count( wp_get_post_revisions( $page ) ) > 0 );
ok( 'not twice', 'state' === ( call( 'publish', array( 'change' => $n ) )['error'] ?? '' ) );
$u = call( 'undo', array( 'change' => $n ) );
fresh();
ok( 'undone, letter for letter', 'undone' === ( $u['state'] ?? '' ) && get_post( $page )->post_content === $content && 'Best "shoes" \o/' === get_post( $page )->post_title, $u );

// ---- someone else works on the site
$r = call( 'read', array( 'id' => (string) $page ) );
$w = call( 'change', array( 'id' => (string) $page, 'version' => $r['version'], 'pieces' => array( array( 'at' => '0', 'html' => 'Mine' ) ) ) );
wp_update_post( wp_slash( array( 'ID' => $page, 'post_content' => $content . '<!-- wp:paragraph --><p>Theirs</p><!-- /wp:paragraph -->' ) ) );
$p = call( 'publish', array( 'change' => $w['waiting']['change'] ) );
ok( 'their work is not erased', 'conflict' === ( $p['error'] ?? '' ) && false !== strpos( seen( $link ), 'Theirs' ), $p );
ok( 'the change still waits', 1 === count( call( 'changes' )['changes'] ) );
ok( 'discarded', 'dropped' === ( call( 'discard', array( 'change' => $w['waiting']['change'] ) )['state'] ?? '' ) && ! call( 'changes' )['changes'] );
$ed = wp_insert_user( array( 'user_login' => 'ed' . uniqid(), 'user_pass' => 'ed', 'role' => 'editor', 'display_name' => 'Ed' ) );
update_post_meta( $page, '_edit_lock', time() . ":$ed" );
$w = call( 'change', array( 'id' => (string) $page, 'fields' => array( 'title' => 'Busy' ) ) );
ok( 'nor what they have open', 'busy' === ( call( 'publish', array( 'change' => $w['waiting']['change'] ) )['error'] ?? '' ) );
ok( 'unless one insists', 'live' === ( call( 'publish', array( 'change' => $w['waiting']['change'], 'over' => true ) )['state'] ?? '' ) );
delete_post_meta( $page, '_edit_lock' );
$w = call( 'change', array( 'id' => (string) $page, 'fields' => array( 'title' => 'Other' ) ) );
$w = call( 'change', array( 'id' => (string) $page, 'fields' => array( 'title' => 'Busy' ) ) );
ok( 'put back as it was, nothing waits', array_key_exists( 'waiting', $w ) && null === $w['waiting'], $w );

// ---- products
$pr = new WC_Product_Simple();
$pr->set_name( 'Runner' );
$pr->set_regular_price( '80' );
$pr->set_short_description( 'Light.' );
$pr->set_status( 'publish' );
$pr = $pr->save();
$l  = call( 'list', array( 'type' => 'product' ) );
ok( 'products and prices', '80' === ( $l['items'][0]['price'] ?? '' ) && 'USD' === $l['items'][0]['currency'], $l );
ok( 'a sale is lower', 'value' === ( call( 'change', array( 'id' => (string) $pr, 'fields' => array( 'sale_price' => '90' ) ) )['error'] ?? '' ) );
ok( 'a price is a number', 'value' === ( call( 'change', array( 'id' => (string) $pr, 'fields' => array( 'regular_price' => 'free' ) ) )['error'] ?? '' ) );
$w = call( 'change', array( 'id' => (string) $pr, 'fields' => array( 'title' => 'Fast runner', 'regular_price' => '95.50', 'sale_price' => '70', 'picture' => $pic['id'], 'excerpt' => 'Very light.' ) ) );
ok( 'a price waits', isset( $w['waiting'] ), $w );
$pre = seen( $w['preview'] );
ok( 'and is previewed', false !== strpos( $pre, '95.50' ) && false !== strpos( $pre, '70.00' ) && false !== strpos( $pre, 'Fast runner' ) && false !== strpos( $pre, 'Very light.' ), substr( strip_tags( $pre ), 0, 100 ) );
ok( 'even while the shop is not open', false === strpos( seen( get_permalink( $pr ) ), '80.00' ) );
update_option( 'woocommerce_coming_soon', 'no' );
$pub = seen( get_permalink( $pr ) );
ok( 'and nowhere else', false !== strpos( $pub, '80.00' ) && false === strpos( $pub, '95.50' ) );
$p = call( 'publish', array( 'change' => $w['waiting']['change'] ) );
fresh();
$x = wc_get_product( $pr );
ok( 'a price is published', '70' === $x->get_price() && '95.50' === $x->get_regular_price() && 'Fast runner' === $x->get_name() && $pic['id'] === (int) $x->get_image_id(), $p );
global $wpdb;
ok( 'where shops are searched too', 70.0 === (float) $wpdb->get_var( "select min_price from {$wpdb->wc_product_meta_lookup} where product_id = $pr" ) );
call( 'undo', array( 'change' => $w['waiting']['change'] ) );
fresh();
$x = wc_get_product( $pr );
ok( 'and undone', '80' === $x->get_price() && '' === $x->get_sale_price() && 'Runner' === $x->get_name() && ! $x->get_image_id(), $x->get_data() );
$v = new WC_Product_Variable();
$v->set_name( 'Boot' );
$a = new WC_Product_Attribute();
$a->set_name( 'Size' );
$a->set_options( array( '40', '41' ) );
$a->set_variation( true );
$a->set_visible( true );
$v->set_attributes( array( $a ) );
$v = $v->save();
foreach ( array( '40', '41' ) as $size ) {
	$one = new WC_Product_Variation();
	$one->set_parent_id( $v );
	$one->set_attributes( array( 'size' => $size ) );
	$one->set_regular_price( '100' );
	$one = $one->save();
}
WC_Product_Variable::sync( $v );
$r = call( 'read', array( 'id' => (string) $v ) );
ok( 'a product in several sizes', 2 === count( $r['variants'] ?? array() ) && false !== strpos( $r['variants'][1]['title'], '41' ) && ! in_array( 'regular_price', array_column( $r['fields'], 'name' ), true ), $r );
$w = call( 'change', array( 'id' => (string) $one, 'fields' => array( 'regular_price' => '120' ) ) );
$p = call( 'publish', array( 'change' => $w['waiting']['change'] ?? 0 ) );
fresh();
ok( 'one of its sizes changes price', 120.0 === (float) wc_get_product( $v )->get_variation_price( 'max' ), array( $w, $p ) );
$w = call( 'change', array( 'id' => (string) $one, 'fields' => array( 'regular_price' => '150', 'sale_price' => '145', 'sku' => 'BOOT-41', 'stock_status' => 'outofstock' ) ) );
$r = call( 'read', array( 'id' => (string) $v ) )['variants'][1] ?? array();
ok( 'a size says all of itself', array( array( 'name' => 'Size', 'value' => '41' ) ) === $r['options'] && array( '145', '150', 'BOOT-41', null, true, true ) === array( $r['price'], $r['regular_price'], $r['sku'], $r['stock'], $r['sold_out'], $r['waiting'] ), array( $r, $w ) );
ok( 'and what is not its own', array( 'picture' ) === $r['inherits'], $r );
ok( 'all that can be chosen', array( array( 'name' => 'Size', 'values' => array( '40', '41' ) ) ) === ( $o = call( 'read', array( 'id' => (string) $v ) )['options'] ), $o );
$h = seen( call( 'preview', array( 'id' => (string) $v ) )['url'] );
ok( 'the range of prices shows what waits', false !== strpos( $h, '145.00' ) && false === strpos( seen( get_permalink( $v ) ), '145.00' ), $w );
call( 'publish', array( 'change' => $w['waiting']['change'] ) );
fresh();
$x = wc_get_product( $one );
ok( 'and is all published', array( '145', 'BOOT-41', 'outofstock' ) === array( $x->get_price(), $x->get_sku(), $x->get_stock_status() ), $x->get_data() );
ok( 'a number is of one product', 'value' === str_replace( 'kalka_', '', call( 'change', array( 'id' => (string) $pr, 'fields' => array( 'sku' => 'BOOT-41' ) ) )['error'] ?? '' ) );
$w = call( 'change', array( 'id' => (string) $one, 'fields' => array( 'sale_from' => '20200101', 'sale_to' => '20200131' ) ) );
ok( 'a sale that is over', false === strpos( seen( call( 'preview', array( 'id' => (string) $v ) )['url'] ), '145.00' ), $w );
call( 'publish', array( 'change' => $w['waiting']['change'] ) );
fresh();
$x = wc_get_product( $one );
ok( 'is over for all', '150' === $x->get_price() && '2020-01-31 23:59:59' === $x->get_date_on_sale_to()->date( 'Y-m-d H:i:s' ), $x->get_data() );
call( 'undo', array( 'change' => $w['waiting']['change'] ) );
fresh();
$x = wc_get_product( $one );
ok( 'and comes back', '145' === $x->get_price() && null === $x->get_date_on_sale_to(), $x->get_data() );
$x->set_manage_stock( true );
$x->set_stock_quantity( 5 );
$x->save();
$r = call( 'read', array( 'id' => (string) $one ) );
ok( 'it is counted', 5 === array_column( $r['fields'], 'value', 'name' )['stock'], $r['fields'] );
wc_update_product_stock( $one, 1, 'decrease' );
$w = call( 'change', array( 'id' => (string) $one, 'version' => $r['version'], 'fields' => array( 'stock' => 20 ) ) );
ok( 'a sale meanwhile does not stop one', isset( $w['waiting'] ), $w );
wc_update_product_stock( $one, 1, 'decrease' );
ok( 'but is not lost by publishing', 'conflict' === str_replace( 'kalka_', '', call( 'publish', array( 'change' => $w['waiting']['change'] ) )['error'] ?? '' ) );
call( 'discard', array( 'change' => $w['waiting']['change'] ) );

// ---- templates of the theme
$parts = call( 'list', array( 'type' => 'wp_template_part' ) )['items'] ?? array();
if ( $parts ) {
	$part = null;
	foreach ( $parts as $one ) {
		$r = call( 'read', array( 'id' => $one['id'], 'content' => true ) );
		if ( preg_match( '~//(footer|header)$~', $one['id'] ) ) {
			$part = $r;
		}
	}
	$file = $part['content'];
	$w    = call( 'change', array( 'id' => $part['id'], 'fields' => array( 'content' => $file . '<!-- wp:paragraph --><p>Free returns</p><!-- /wp:paragraph -->' ) ) );
	ok( 'a part of the theme waits', isset( $w['waiting'] ), $w );
	ok( 'and is previewed', false !== strpos( seen( $w['preview'] ), 'Free returns' ) && false === strpos( seen( $home . '/' ), 'Free returns' ) );
	$p = call( 'publish', array( 'change' => $w['waiting']['change'] ) );
	ok( 'and published', false !== strpos( seen( $home . '/' ), 'Free returns' ), $p );
	$r = call( 'read', array( 'id' => $part['id'] ) );
	$last = end( $r['pieces'] );
	$w2 = call( 'change', array( 'id' => $part['id'], 'version' => $r['version'], 'pieces' => array( array( 'at' => $last['at'], 'html' => 'Free returns for 30 days' ) ) ) );
	ok( 'changed again from the database', false !== strpos( seen( $w2['preview'] ), '30 days' ), $w2 );
	call( 'publish', array( 'change' => $w2['waiting']['change'] ) );
	call( 'undo', array( 'change' => $w2['waiting']['change'] ) );
	call( 'undo', array( 'change' => $w['waiting']['change'] ) );
	fresh();
	$t = get_block_template( explode( ':', $part['id'], 2 )[1], 'wp_template_part' );
	ok( 'the file of the theme is back', 'theme' === $t->source && ! $t->wp_id && false === strpos( seen( $home . '/' ), 'Free returns' ), $t->source );
}

// ---- where things come from
$m   = call( 'preview', array( 'id' => (string) $page, 'marks' => true ) );
$pre = seen( $m['url'] );
ok( 'a block says where it comes from', false !== strpos( $pre, 'data-kalka-from="' . $page . '@0"' ) && false !== strpos( $pre, 'data-kalka-from="' . $page . '@' . $at['Buy'] . '"' ), substr( $pre, strpos( $pre, '<main' ), 900 ) );
if ( $parts ) {
	ok( 'and those of the theme', false !== strpos( $pre, 'data-kalka-from="wp_template:' ) && false !== strpos( $pre, 'data-kalka-from="wp_template_part:' ) && false !== strpos( $pre, "data-kalka-field=\"$page#title\"" ) );
}
ok( 'visitors never see that', false === strpos( seen( $link ), 'kalka' ) );

// A list: what is inside it is drawn once for each entry.
$text = '<!-- wp:query {"queryId":1,"query":{"perPage":2,"postType":"post","order":"asc","orderBy":"title","inherit":false}} --><div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-title {"level":3} /--><!-- wp:paragraph --><p>Read on</p><!-- /wp:paragraph --><!-- /wp:post-template --></div><!-- /wp:query -->';
$news = array();
foreach ( array( 'Aa first', 'Aa second', 'Aa third' ) as $title ) {
	$news[] = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_title' => $title, 'post_content' => 'x' ) );
}
$id = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'News', 'post_content' => $text ) ) );
$r  = call( 'read', array( 'id' => (string) $id, 'content' => true ) );
$q  = $r['blocks'][0];
ok( 'a list says what it repeats', array( 'list' => 'post', 'count' => 2, 'by' => 'title', 'down' => false, 'page' => false, 'only' => array(), 'skips' => 0, 'total' => (int) wp_count_posts()->publish, 'more' => false, 'none' => false ) === $q['repeats'] && 'title' === $q['blocks'][0]['blocks'][0]['shows'], $q );
$w = call( 'change', array( 'id' => (string) $id, 'version' => $r['version'], 'pieces' => array( array( 'at' => '0', 'repeat' => array( 'count' => 3 ) ), array( 'at' => '0.0.1', 'html' => 'See more' ) ) ) );
call( 'change', array( 'id' => (string) $news[1], 'fields' => array( 'title' => 'Aa changed' ) ) );
$h = seen( call( 'preview', array( 'id' => (string) $id, 'marks' => true ) )['url'] );
ok( 'the model changes for all', 3 === substr_count( $h, 'See more' ), $w );
ok( 'an entry for itself', 1 === preg_match( '~data-kalka-field="' . $news[1] . '#title"[^>]*>(<a[^>]*>)?Aa changed~', $h ) && false !== strpos( $h, 'Aa first' ), substr( $h, (int) strpos( $h, '#title' ) - 200, 700 ) );
ok( 'not in any order', 'value' === str_replace( 'kalka_', '', call( 'change', array( 'id' => (string) $id, 'version' => $w['version'], 'pieces' => array( array( 'at' => '0', 'repeat' => array( 'by' => 'price' ) ) ) ) )['error'] ?? '' ) );

// A synced pattern whose title each page writes for itself, since WordPress 6.6.
if ( version_compare( get_bloginfo( 'version' ), '6.6', '>=' ) ) {
	$pat = wp_insert_post( wp_slash( array( 'post_type' => 'wp_block', 'post_status' => 'publish', 'post_title' => 'Card', 'post_content' => '<!-- wp:heading {"metadata":{"name":"The @title","bindings":{"__default":{"source":"core/pattern-overrides"}}}} --><h2 class="wp-block-heading">Of the pattern</h2><!-- /wp:heading --><!-- wp:paragraph --><p>Shared</p><!-- /wp:paragraph -->' ) ) );
	$id  = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Cards', 'post_content' => '<!-- wp:block {"ref":' . $pat . ',"content":{"The @title":{"content":"Of this page"}}} /-->' ) ) );
	$r   = call( 'read', array( 'id' => (string) $id ) );
	ok( 'the words of this page', array( 'Of this page' ) === array_column( $r['pieces'], 'html' ), $r['pieces'] );
	$w = call( 'change', array( 'id' => (string) $id, 'version' => $r['version'], 'pieces' => array( array( 'at' => $r['pieces'][0]['at'], 'html' => 'Written <b>here</b>' ) ) ) );
	$h = seen( call( 'preview', array( 'id' => (string) $id, 'marks' => true ) )['url'] );
	ok( 'say where they are', false !== strpos( $h, 'data-kalka-from="' . $id . '@' . $r['pieces'][0]['at'] . '"' ) && false !== strpos( $h, 'Written <b>here</b>' ) && false !== strpos( $h, "data-kalka-from=\"$pat@1\"" ), array( $w, substr( $h, (int) strpos( $h, 'Written' ) - 300, 600 ) ) );
}

// What WordPress fills from a field is changed in that field.
register_post_meta( 'page', 'motto', array( 'type' => 'string', 'single' => true, 'show_in_rest' => true ) );
wp_mkdir_p( WP_CONTENT_DIR . '/mu-plugins' );
file_put_contents( WP_CONTENT_DIR . '/mu-plugins/motto.php', "<?php add_action( 'init', static function () { register_post_meta( 'page', 'motto', array( 'type' => 'string', 'single' => true, 'show_in_rest' => true ) ); } );" );
$from = '{"metadata":{"bindings":{"content":{"source":"core/post-meta","args":{"key":"motto"}}}}}';
$id   = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Bound', 'meta_input' => array( 'motto' => 'From a field' ), 'post_content' => "<!-- wp:paragraph $from -->\n<p>Never seen</p>\n<!-- /wp:paragraph -->" ) ) );
$r    = call( 'read', array( 'id' => (string) $id ) );
ok( 'bound words are no piece', array() === $r['pieces'], $r['pieces'] );
$w = call( 'change', array( 'id' => (string) $id, 'version' => $r['version'], 'pieces' => array( array( 'at' => '0', 'html' => 'No' ) ) ) );
ok( 'bound words refuse', 'kalka_bound' === ( $w['error'] ?? '' ) || 'bound' === ( $w['error'] ?? '' ), $w );
$w = call( 'change', array( 'id' => (string) $id, 'fields' => array( 'meta:motto' => 'From Kalka' ) ) );
ok( 'its field takes them', isset( $w['waiting'] ), $w );
$h = seen( add_query_arg( 'kalka_marks', 1, $w['preview'] ) );
ok( 'the field shows, and says where it is', preg_match( '~<p[^>]*data-kalka-field="' . $id . '#meta:motto"[^>]*>From Kalka</p>~', $h ), substr( $h, (int) strpos( $h, 'kalka-field' ) - 200, 600 ) );
unlink( WP_CONTENT_DIR . '/mu-plugins/motto.php' );

// ---- a new page
$n = call( 'create', array( 'type' => 'page', 'title' => 'Sizes', 'content' => '<!-- wp:paragraph --><p>All of them</p><!-- /wp:paragraph -->' ) );
ok( 'a new page is a draft', 'draft' === get_post( $n['id'] ?? 0 )->post_status && false !== strpos( seen( $n['preview'] ), 'All of them' ), $n );
$p = call( 'publish', array( 'change' => $n['waiting']['change'] ) );
fresh();
ok( 'then a page', 'publish' === get_post( $n['id'] )->post_status, $p );
call( 'undo', array( 'change' => $n['waiting']['change'] ) );
fresh();
ok( 'then a draft again', 'draft' === get_post( $n['id'] )->post_status );
wp_delete_post( $n['id'], true );
foreach ( array( 'trash' => null, 'draft' => 'Mine now' ) as $state => $words ) {
	$n = call( 'create', array( 'type' => 'page', 'title' => 'Dropped' ) );
	if ( $words ) {
		wp_update_post( array( 'ID' => $n['id'], 'post_content' => $words ) );
	}
	call( 'discard', array( 'change' => $n['waiting']['change'] ) );
	fresh();
	ok( 'dropped, it leaves unless someone wrote there', get_post( $n['id'] )->post_status === $state, get_post( $n['id'] )->post_status );
	wp_delete_post( $n['id'], true );
}

// ---- terms, and the site's own fields
$news = wp_insert_term( 'News ' . uniqid(), 'category' )['term_id'];
$art  = wp_insert_post( array( 'post_title' => 'Article', 'post_status' => 'publish', 'post_content' => '<p>Old way</p>' ) );
$r    = call( 'read', array( 'id' => (string) $art ) );
ok( 'an article written the old way', 'classic' === ( $r['editor'] ?? '' ) && 'all' === ( $r['pieces'][0]['at'] ?? '' ), $r );
$w = call( 'change', array( 'id' => (string) $art, 'version' => $r['version'], 'fields' => array( 'terms:category' => array( $news ) ), 'pieces' => array( array( 'at' => 'all', 'html' => '<p>New words</p>' ) ) ) );
call( 'publish', array( 'change' => $w['waiting']['change'] ?? 0 ) );
fresh();
ok( 'its words and its category', '<p>New words</p>' === get_post( $art )->post_content && array( $news ) === wp_get_post_categories( $art ), $w );

// ---- rights
$ejar = signed_in( get_userdata( $ed )->user_login, 'ed' );
$c    = connect( $ejar, false );
$ekey = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
$s    = call( 'site', array(), $ekey );
ok( 'an app that may not publish knows it', false === ( $s['can']['publish'] ?? null ), $s );
$w = call( 'change', array( 'id' => (string) $page, 'fields' => array( 'title' => 'By Ed' ) ), $ekey );
ok( 'and cannot', 'rights' === ( call( 'publish', array( 'change' => $w['waiting']['change'] ?? 0 ), $ekey )['error'] ?? '' ), $w );
ok( 'nor touch the theme', 'rights' === ( call( 'list', array( 'type' => 'wp_template' ), $ekey )['error'] ?? '' ) );
$writer = wp_insert_user( array( 'user_login' => 'w' . uniqid(), 'user_pass' => 'w', 'role' => 'author', 'display_name' => 'W' ) );
$wjar   = signed_in( get_userdata( $writer )->user_login, 'w' );
$c      = connect( $wjar );
$wkey   = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];
ok( 'an author has no hand on the pages of others', 'rights' === ( call( 'change', array( 'id' => (string) $art, 'fields' => array( 'title' => 'x' ) ), $wkey )['error'] ?? '' ) && ! call( 'changes', array(), $wkey )['changes'] );
$own = call( 'create', array( 'type' => 'post', 'title' => 'Mine <script>x</script>', 'content' => '<!-- wp:html --><script>alert(1)</script><p>ok</p><!-- /wp:html -->' ), $wkey );
fresh();
ok( 'and puts no script on the site', isset( $own['id'] ) && false === strpos( get_post( $own['id'] )->post_content . get_post( $own['id'] )->post_title, '<script' ), $own );
$r = call( 'read', array( 'id' => $own['id'] ), $wkey );
$x = call( 'change', array( 'id' => $own['id'], 'fields' => array( 'content' => '<!-- wp:html --><script>alert(2)</script><p>ok</p><!-- /wp:html -->', 'title' => '<script>y</script>z' ) ), $wkey );
ok( 'not even in what waits', false === strpos( wp_json_encode( Kalka\Changes\waiting( $own['id'] )->new ), 'script' ), Kalka\Changes\waiting( $own['id'] ) );
$reader = wp_insert_user( array( 'user_login' => 'r' . uniqid(), 'user_pass' => 'r', 'role' => 'subscriber' ) );
$rjar   = signed_in( get_userdata( $reader )->user_login, 'r' );
ok( 'a reader connects nothing', 403 === connect( $rjar )['seen'][0] );

// ---- the page of the plugin
$o    = array( CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar );
$own_page = admin_url( 'admin.php?page=kalka' );
$seen = http( $own_page, $o )[2];
ok( 'what waits is on the page', false !== strpos( $seen, 'By Ed' ) && false !== strpos( $seen, 'Ready to publish' ), strip_tags( substr( $seen, strpos( $seen, '<h1>Kalka' ), 3000 ) ) );
preg_match( '/name="_wpnonce" value="([^"]+)"/', $seen, $m );
$change = Kalka\Changes\waiting( (string) $page )->id;
http( $own_page, $o + array( CURLOPT_POSTFIELDS => http_build_query( array( '_wpnonce' => 'x', 'do' => 'publish', 'change' => $change ) ) ) );
fresh();
ok( 'a click from elsewhere does nothing', 'By Ed' !== get_post( $page )->post_title );
http( $own_page, $o + array( CURLOPT_POSTFIELDS => http_build_query( array( '_wpnonce' => $m[1], 'do' => 'publish', 'change' => $change ) ) ) );
fresh();
ok( 'its button publishes', 'By Ed' === get_post( $page )->post_title );
http( $own_page, $o + array( CURLOPT_POSTFIELDS => http_build_query( array( '_wpnonce' => $m[1], 'do' => 'leave', 'key' => explode( '.', $key )[1] ) ) ) );
ok( 'an app is sent away', 401 === ( call( 'site' )['http'] ?? 0 ) );

// ---- what WordPress itself knows of it
if ( function_exists( 'wp_get_ability' ) ) {
	wp_set_current_user( 1 );
	$a = wp_get_ability( 'kalka/list' );
	$x = $a ? $a->execute( array( 'type' => 'page' ) ) : null;
	ok( 'its tools are abilities', is_array( $x ) && $x['items'], $x );
	$a = wp_get_ability( 'kalka/site' );
	$x = $a->execute();
	ok( 'even those that take nothing', is_array( $x ), $x );
	wp_set_current_user( $reader );
	ok( 'with the same rights', is_wp_error( $a->execute() ) );
}
$log = is_file( "$site/debug.log" ) ? implode( "\n", array_unique( array_filter( file( "$site/debug.log" ), static function ( $l ) { return false !== strpos( $l, 'kalka' ); } ) ) ) : '';
ok( 'no complaint of PHP', '' === $log, $log );
echo get_bloginfo( 'version' ), ', ', wp_get_theme()->get( 'Name' ), ": $count checks, $bad wrong\n";
exit( $bad ? 1 : 0 );
