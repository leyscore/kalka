<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php elementor.php <folder of a site made by site.sh, with Elementor 4>: changes pages made with Elementor, over the
// network, and looks at what the site then holds; then hands a page to elementor.js.

// Words that come from a field, as Elementor Pro and others give: the free one has none. The server of the site needs them too.
$tags = rtrim( $argv[1], '/' ) . '/wp-content/mu-plugins/tags.php';
is_dir( dirname( $tags ) ) || mkdir( dirname( $tags ) );
file_put_contents( $tags, <<<'PHP'
<?php
add_action( 'elementor/dynamic_tags/register', function ( $all ) {
	class Trial_Title extends Elementor\Core\DynamicTags\Tag {
		public function get_name() { return 'post-title'; }
		public function get_title() { return 'Title'; }
		public function get_group() { return 'site'; }
		protected function register_advanced_section() {}
		public function get_categories() { return array( 'text' ); }
		public function render() { echo esc_html( get_the_title() ); }
	}
	class Trial_Other extends Trial_Title {
		public function get_name() { return 'trial-other'; }
		public function render() { echo 'From elsewhere'; }
	}
	$all->register( new Trial_Title() );
	$all->register( new Trial_Other() );
} );
PHP
);
require __DIR__ . '/common.php';
require __DIR__ . '/elements.php';
use Elementor\Plugin;
wp_set_current_user( 1 );
$logged = is_file( "$site/debug.log" ) ? filesize( "$site/debug.log" ) : 0;
add_filter( 'wp_redirect', '__return_false' );
$c   = connect( signed_in( 'admin', 'admin' ) );
$key = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'];

function data( $id ) {
	fresh();
	return json_decode( get_post_meta( (int) $id, '_elementor_data', true ), true );
}
function change( $id, $pieces, $more = array() ) {
	return call( 'change', array( 'id' => $id, 'version' => call( 'read', array( 'id' => $id ) )['version'] ?? '' ) + ( $pieces ? array( 'pieces' => $pieces ) : array() ) + $more );
}
function publish( $w ) {
	$p = call( 'publish', array( 'change' => $w['waiting']['change'] ?? 0 ) );
	fresh();
	return $p;
}
function undo( $w ) {
	$p = call( 'undo', array( 'change' => $w['waiting']['change'] ?? 0 ) );
	fresh();
	return $p;
}
function page( $id ) {
	return seen( get_permalink( (int) $id ) );
}
/** The page with the style sheets it asks for. */
function dressed( $id ) {
	$html = page( $id );
	preg_match_all( '~<link[^>]+href=[\'"]([^\'"]+elementor/css/[^\'"]+)~', $html, $m );
	return $html . implode( '', array_map( static function ( $u ) {
		return http( html_entity_decode( $u ) )[2];
	}, $m[1] ) );
}
function files() {
	$out = array();
	foreach ( glob( wp_upload_dir()['basedir'] . '/elementor/css/*' ) as $f ) {
		$out[ basename( $f ) ] = file_get_contents( $f );
	}
	return $out;
}
$px = static function ( $n, $u = 'px' ) {
	return t( 'size', array( 'size' => $n, 'unit' => $u ) );
};

// ---- what the site shares: a class, a colour, a font
$repo = Elementor\Modules\GlobalClasses\Global_Classes_Repository::make();
$repo->put( array( 'g-0000001' => array( 'id' => 'g-0000001', 'type' => 'class', 'label' => 'card', 'variants' => array( array( 'meta' => array( 'breakpoint' => 'desktop', 'state' => null ), 'props' => array( 'letter-spacing' => $px( 3 ) ), 'custom_css' => null ) ) ) ), array( 'g-0000001' ) );
$vars = new Elementor\Modules\Variables\Services\Variables_Service( new Elementor\Modules\Variables\Storage\Variables_Repository( Plugin::$instance->kits_manager->get_active_kit() ), new Elementor\Modules\Variables\Services\Batch_Operations\Batch_Processor() );
foreach ( $vars->get_variables_list() as $id => $v ) {
	if ( empty( $v['deleted'] ) && empty( $v['deleted_at'] ) ) {
		$vars->delete( $id );
	}
}
$accent = $vars->create( array( 'type' => 'global-color-variable', 'label' => 'accent', 'value' => '#aa0011' ) )['variable']['id'];
$vars->create( array( 'type' => 'global-font-variable', 'label' => 'title-font', 'value' => 'Roboto' ) );

$pic  = call( 'upload', array( 'name' => 'shoe.png', 'data' => base64_encode( file_get_contents( ABSPATH . 'wp-admin/images/w-logo-blue.png' ) ) ) );
$tree = array(
	element( 'aaa1111', 'e-flexbox', array(), array( 'padding' => $px( 20 ) ), array(
		element( 'bbb1111', 'e-heading', array( 'title' => words( 'Hello <strong>you</strong>' ), 'tag' => t( 'string', 'h1' ) ), array( 'color' => t( 'color', '#112233' ), 'font-size' => $px( 40 ) ) ),
		element( 'bbb2222', 'e-paragraph', array( 'paragraph' => words( 'Some words' ), 'classes' => t( 'classes', array( 'g-0000001' ) ) ) ),
		element( 'bbb3333', 'e-button', array( 'text' => words( 'Buy' ), 'link' => t( 'link', array( 'destination' => t( 'url', 'https://example.com/a' ), 'tag' => t( 'string', 'a' ), 'isTargetBlank' => t( 'boolean', true ) ) ) ) ),
		element( 'bbb4444', 'e-image' ),
		array( 'id' => 'ccc0001', 'elType' => 'widget', 'widgetType' => 'heading', 'settings' => array( 'title' => 'Old one' ), 'elements' => array() ),
	) ),
	element( 'aaa2222', 'e-div-block', array(), null, array( element( 'ddd1111', 'e-paragraph', array( 'paragraph' => words( 'Second box' ) ) ) ) ),
);
$id   = made( $tree );
$was  = data( $id );
$r    = call( 'read', array( 'id' => $id, 'content' => true ) );
$by   = array();
foreach ( $r['pieces'] ?? array() as $x ) {
	$by[ $x['at'] ] = $x;
}
ok( 'the words of each element', 'Hello <strong>you</strong>' === ( $by['aaa1111.bbb1111']['html'] ?? '' ) && 'Second box' === ( $by['aaa2222.ddd1111']['html'] ?? '' ), $r );
ok( 'where a button leads', 'https://example.com/a' === ( $by['aaa1111.bbb3333']['link'] ?? '' ), $by );
ok( 'a picture', isset( $by['aaa1111.bbb4444']['image'] ), $by );
ok( 'the tree', 2 === count( $r['blocks'] ) && 5 === count( $r['blocks'][0]['blocks'] ) && 'class:g-0000001' === ( $r['blocks'][0]['blocks'][1]['shared'] ?? '' ) && true === ( $r['blocks'][0]['blocks'][4]['old'] ?? 0 ), $r['blocks'] ?? $r );
ok( 'what looks it can take', in_array( 'padding-left', $r['properties'] ?? array(), true ), $r['properties'] ?? null );

// ---- words, link, picture, looks: they wait
$css = array( 'color' => 'var(--accent)', 'background-color' => 'rgb(250, 240, 230)', 'padding-left' => '10px', 'margin-top' => '-3px', 'border-width' => '2px', 'border-style' => 'solid', 'border-color' => '#445566', 'border-radius' => '4px 8px', 'font-size' => '21px', 'line-height' => '1.7', 'letter-spacing' => '1px', 'font-weight' => '700', 'text-transform' => 'uppercase', 'box-shadow' => '0px 2px 4px 0px rgba(0, 0, 0, 0.5), inset 0 1px red', 'opacity' => '0.9', 'text-align' => 'right', 'font-family' => 'var(--title-font)', 'transform' => 'translateY(-4px) rotate(3deg) scale(1.1)', 'filter' => 'blur(1px) brightness(80%)', 'width' => 'calc(100% - 20px)', 'order' => '2', 'flex-grow' => '1' );
$pieces = array(
	array( 'at' => 'aaa1111.bbb1111', 'html' => 'Bonjour <em>toi</em><script>x()</script>', 'style' => $css ),
	array( 'at' => 'aaa1111.bbb2222', 'style' => array( 'color' => '#010203' ), 'state' => ':hover' ),
	array( 'at' => 'aaa1111.bbb2222', 'style' => array( 'font-size' => '11px' ), 'size' => 'mobile' ),
	array( 'at' => 'aaa1111.bbb3333', 'html' => 'Now', 'link' => '/now?a=1&b=2' ),
	array( 'at' => 'aaa1111.bbb4444', 'image' => array( 'id' => $pic['id'] ) ),
	array( 'at' => 'aaa1111', 'style' => array( 'gap' => '12px', 'background-image' => 'linear-gradient(90deg, #ff0000, #0000ff 80%)', 'padding-top' => '44px' ) ),
);
page( $id );
$before = files();
$w      = change( $id, $pieces );
ok( 'it waits', isset( $w['waiting'] ), $w );
ok( 'the site is as it was', data( $id ) === $was );
$show = seen( add_query_arg( 'kalka_marks', 1, $w['preview'] ) );
ok( 'the preview has the words', false !== strpos( $show, 'Bonjour <em>toi</em>' ) && false === strpos( $show, 'x()' ), substr( $show, 0, 300 ) );
ok( 'and the looks', false !== strpos( $show, 'letter-spacing:1px' ) && false !== strpos( $show, 'id="kalka-elementor"' ), strstr( $show, 'id="kalka-elementor"' ) );
ok( 'each element says where it comes from', false !== strpos( $show, "data-kalka-from=\"$id@aaa1111.bbb1111\"" ), strstr( $show, 'Bonjour' ) );
ok( 'nothing of it is in the files all visitors get', files() === $before, array_keys( array_diff_assoc( files(), $before ) ) );
$public = dressed( $id );
ok( 'nor on the page', false === strpos( $public, 'Bonjour' ) && false === strpos( $public, 'letter-spacing:1px' ) && false === strpos( $public, 'kalka' ), strstr( $public, 'kalka' ) );

$p = publish( $w );
ok( 'it is published', isset( $p['live'] ) || isset( $p['undo'] ) || ! isset( $p['error'] ), $p );
$public = dressed( $id );
ok( 'the page has it', false !== strpos( $public, 'Bonjour <em>toi</em>' ) && false !== strpos( $public, '/now?a=1' ) && false !== strpos( $public, 'letter-spacing:1px' ) && false !== strpos( $public, 'shoe' ), substr( strstr( $public, 'data-elementor-type' ), 0, 3000 ) );
foreach ( array( 'var(--accent)', 'padding-inline-start:10px', 'linear-gradient(90deg', ':hover', 'line-height:1.7', 'opacity:90%', 'text-align:end', 'calc(100% - 20px)', 'blur(1px)', 'max-width:767px', 'padding-block-start:44px', 'padding-inline-end:20px' ) as $x ) {
	ok( "its style sheets have $x", false !== strpos( $public, $x ), strstr( $public, '.elementor .e-bbb1111' ) );
}
$now = data( $id );
ok( 'the old element is untouched', $now[0]['elements'][4] === $was[0]['elements'][4], $now[0]['elements'][4] );
ok( 'a link keeps what Elementor says of it', true === ( $now[0]['elements'][2]['settings']['link']['value']['isTargetBlank']['value'] ?? null ), $now[0]['elements'][2] );
$GLOBALS['shown'] = $id;

$u = undo( $w );
ok( 'undone', ! isset( $u['error'] ), $u );
ok( 'the page is just as it was', data( $id ) === $was, data( $id ) );
$public = dressed( $id );
ok( 'and what is seen of it too', false !== strpos( $public, 'Hello <strong>you</strong>' ) && false === strpos( $public, 'letter-spacing:1px' ) );

// ---- taking a look away
$w = change( $id, array( array( 'at' => 'aaa2222.ddd1111', 'style' => array( 'color' => '#ff0000' ) ) ) );
publish( $w );
ok( 'a look for an element without one', 1 === count( data( $id )[1]['elements'][0]['styles'] ), data( $id )[1] );
$w = change( $id, array( array( 'at' => 'aaa2222.ddd1111', 'style' => array( 'color' => '' ) ) ) );
publish( $w );
ok( 'and it goes', empty( data( $id )[1]['elements'][0]['styles'] ), data( $id )[1] );

// ---- what is refused, and says why
foreach ( array(
	'an old element' => array( array( 'at' => 'aaa1111.ccc0001', 'html' => 'X' ), 'old' ),
	'an unknown element' => array( array( 'at' => 'aaa1111.zzz', 'html' => 'X' ), null ),
	'a property without a setting' => array( array( 'at' => 'aaa1111', 'style' => array( 'clip-path' => 'circle(1px)' ) ), null ),
	'a value that is none' => array( array( 'at' => 'aaa1111', 'style' => array( 'text-align' => 'nowhere' ) ), 'value' ),
	'a link that is none' => array( array( 'at' => 'aaa1111.bbb3333', 'link' => 'javascript:x()' ), null ),
	'a picture on words' => array( array( 'at' => 'aaa1111.bbb1111', 'image' => array( 'id' => $pic['id'] ) ), null ),
	'a move into itself' => array( array( 'at' => 'aaa1111', 'move' => array( 'near' => 'aaa1111.bbb1111', 'side' => 'after' ) ), null ),
	'WordPress blocks' => array( array( 'at' => 'aaa1111', 'insert' => array( 'blocks' => '<!-- wp:paragraph --><p>x</p><!-- /wp:paragraph -->', 'side' => 'after' ) ), 'value' ),
) as $what => $x ) {
	$a = change( $id, array( $x[0] ) );
	if ( 'a link that is none' === $what ) {
		ok( 'no script in a link', false === strpos( json_encode( $a ), 'javascript:' ), $a );
		if ( isset( $a['waiting'] ) ) {
			call( 'discard', array( 'change' => $a['waiting']['change'] ) );
		}
		continue;
	}
	ok( "$what is refused", ! isset( $a['waiting'] ) && ( null === $x[1] || false !== strpos( json_encode( $a ), $x[1] ) ), $a );
	echo '  ', $what, ': ', json_encode( $a, JSON_UNESCAPED_SLASHES ), "\n";
}

// ---- where things are
$w = change( $id, array(
	array( 'at' => 'aaa1111.bbb3333', 'move' => array( 'near' => 'aaa2222.ddd1111', 'side' => 'before' ) ),
	array( 'at' => 'aaa1111.bbb1111', 'copy' => true ),
	array( 'at' => 'aaa1111.bbb4444', 'remove' => true ),
	array( 'at' => 'aaa2222', 'insert' => array( 'side' => 'after', 'design' => array( array( 'kind' => 'box', 'name' => 'Offer', 'style' => array( 'display' => 'flex', 'flex-direction' => 'column', 'gap' => '8px' ), 'inner' => array( array( 'kind' => 'words', 'level' => 2, 'html' => 'New title', 'style' => array( 'color' => '#00aa00' ) ), array( 'kind' => 'words', 'html' => 'New words' ), array( 'kind' => 'button', 'html' => 'Go', 'link' => '/go' ), array( 'kind' => 'picture', 'image' => $pic['id'] ) ) ) ) ) ),
	array( 'at' => 'aaa1111', 'insert' => array( 'side' => 'before', 'design' => array( array( 'kind' => 'words', 'level' => 3, 'html' => 'Alone' ) ) ) ),
) );
ok( 'what moves waits', isset( $w['waiting'] ), $w );
$show = seen( $w['preview'] );
ok( 'and is previewed', false !== strpos( $show, 'New title' ) && false !== strpos( $show, 'Alone' ) );
$p   = publish( $w );
$now = data( $id );
ok( 'all is where it was asked', 4 === count( $now ) && 'e-div-block' === $now[0]['elType'] && array( 'e-heading', 'e-heading', 'e-paragraph', 'heading' ) === array_column( $now[1]['elements'], 'widgetType' ) && 'bbb3333' === $now[2]['elements'][0]['id'] && 4 === count( $now[3]['elements'] ), $now );
$ids = array();
$css = array();
$all = static function ( $es ) use ( &$all, &$ids, &$css ) {
	foreach ( $es as $e ) {
		$ids[] = $e['id'];
		$css   = array_merge( $css, array_keys( $e['styles'] ?? array() ) );
		$all( $e['elements'] );
	}
};
$all( $now );
ok( 'no two have the same name', count( $ids ) === count( array_unique( $ids ) ) && count( $css ) === count( array_unique( $css ) ), array( $ids, $css ) );
$public = dressed( $id );
ok( 'visitors see it', false !== strpos( $public, 'New title' ) && false !== strpos( $public, '#00aa00' ) && 2 === substr_count( $public, 'Hello <strong>' ), strstr( $public, 'data-elementor-type' ) );
undo( $w );

// ---- a drawing: a picture behind the words, and cards in a grid that is another on a phone
$card = static function ( $name ) {
	return array( 'kind' => 'box', 'name' => $name, 'inner' => array( array( 'kind' => 'words', 'html' => "Card $name", 'style' => array( 'flex' => '1 1 0' ) ) ) );
};
$g    = change( $id, array(
	array( 'at' => 'aaa2222', 'insert' => array( 'side' => 'after', 'design' => array(
		array( 'kind' => 'box', 'name' => 'Hero', 'style' => array( 'position' => 'relative', 'z-index' => '1' ), 'inner' => array( array( 'kind' => 'picture', 'image' => $pic['id'], 'style' => array( 'position' => 'absolute', 'top' => '0px', 'left' => '0px', 'z-index' => '-1', 'object-fit' => 'cover', 'object-position' => 'center top' ) ) ) ),
		array( 'kind' => 'box', 'name' => 'Cards', 'style' => array( 'display' => 'grid', 'grid-template-columns' => 'repeat(3, minmax(0, 1fr))', 'gap' => '24px' ), 'looks' => array( array( 'size' => 'mobile', 'style' => array( 'grid-template-columns' => '1fr' ) ) ), 'inner' => array( $card( 'one' ), $card( 'two' ), $card( 'three' ) ) ),
	) ) ),
) );
ok( 'all a drawing says has its setting', isset( $g['waiting'] ) && empty( $g['left'] ), $g );
publish( $g );
$public = dressed( $id );
foreach ( array( 'position:absolute', 'inset-block-start:0px', 'z-index:-1', 'object-position:50% 0%', 'flex-wrap:wrap', 'width:calc((100% - 2 * 24px) * 0.33333 - 0.1px)', 'flex:0 0 auto', 'flex:1 1 0' ) as $x ) {
	ok( "a drawing has $x", false !== strpos( $public, $x ), strstr( $public, 'Card one' ) );
}
undo( $g );
ok( 'undone, the very same', data( $id ) === $was || $was[0] === data( $id )[0], data( $id ) );

// ---- someone changes the page in Elementor between the two
$w   = change( $id, array( array( 'at' => 'aaa1111.bbb1111', 'html' => 'Mine' ) ) );
$new = data( $id );
$new[0]['elements'][1]['settings']['paragraph'] = words( 'Written in Elementor' );
Plugin::$instance->documents->get( (int) $id, false )->save( array( 'elements' => $new ) );
$p = publish( $w );
ok( 'what someone wrote meanwhile stays', false !== strpos( json_encode( data( $id ) ), 'Written in Elementor' ), $p );
echo '  meanwhile: ', substr( json_encode( $p, JSON_UNESCAPED_SLASHES ), 0, 300 ), "\n";
call( 'discard', array( 'change' => $w['waiting']['change'] ) );

// ---- what the whole site shares
$s = call( 'read', array( 'id' => 'styles', 'content' => true ) );
$t = call( 'site' );
$c = array_values( array_filter( $t['colors'], static function ( $x ) {
	return 'accent' === $x['name'] && isset( $x['used'] );
} ) );
ok( 'the colors of Elementor are among those of the site', $c && '#aa0011' === $c[0]['color'] && 'var(--accent)' === $c[0]['used'], $t['colors'] );
$old = get_option( 'x', null );
$kit = Plugin::$instance->kits_manager->get_active_id();
$sha = static function () use ( $repo, $vars ) {
	fresh();
	return array( Elementor\Modules\GlobalClasses\Global_Classes_Repository::make()->all( true )->get(), array_map( static function ( $v ) {
		return $v['value'];
	}, $vars->get_variables_list() ) );
};
page( $id );
$then   = $sha();
$before = files();
$w      = call( 'change', array( 'id' => 'styles', 'version' => $s['version'], 'looks' => array( array( 'what' => 'class:g-0000001', 'style' => array( 'color' => '#123123', 'letter-spacing' => '9px' ) ) ), 'colors' => array( $c[0]['slug'] ?? '' => '#bb2233' ) ) );
ok( 'a class and a color wait', isset( $w['waiting'] ), $w );
$show = seen( add_query_arg( array(), str_replace( home_url( '/' ), get_permalink( (int) $id ), $w['preview'] ?? '' ) ) );
ok( 'and are previewed', false !== strpos( $show, 'letter-spacing:9px' ) && false !== strpos( $show, '#bb2233' ), array( $w['preview'] ?? null, strstr( $show, 'id="kalka-elementor"' ) ) );
$after = files();
ok( 'without a file', $after === $before, array_keys( array_diff_assoc( $after, $before ) + array_diff_key( $before, $after ) ) );
ok( 'and not public', $then === $sha() );
publish( $w );
$public = dressed( $id );
ok( 'then they are everywhere', false !== strpos( $public, 'letter-spacing:9px' ) && false !== strpos( $public, '#bb2233' ), strstr( $public, 'letter-spacing' ) );
undo( $w );
ok( 'and go back', $then === $sha(), $sha() );
ok( 'also in the files', false === strpos( dressed( $id ), 'letter-spacing:9px' ) );

// ---- words that come from a field, and from where Kalka cannot follow
$tag = static function ( $name ) {
	return t( 'dynamic', array( 'name' => $name, 'group' => 'site', 'settings' => array() ) );
};
$dyn = made( array( element( 'aaa3333', 'e-div-block', array(), null, array( element( 'eee1111', 'e-heading', array( 'title' => $tag( 'post-title' ) ) ), element( 'eee2222', 'e-heading', array( 'title' => $tag( 'trial-other' ) ) ) ) ) ) );
$r   = call( 'read', array( 'id' => $dyn, 'content' => true ) );
$in  = $r['blocks'][0]['blocks'] ?? array();
ok( 'words from a field say which', 'title' === ( $in[0]['shows'] ?? null ) && '' === ( $in[1]['shows'] ?? null ), $r );
$a = change( $dyn, array( array( 'at' => 'aaa3333.eee1111', 'html' => 'Over it' ) ) );
ok( 'and are not written over', 'bound' === ( $a['error'] ?? '' ), $a );
$w = change( $dyn, array( array( 'at' => 'aaa3333.eee1111', 'style' => array( 'color' => '#0a0b0c' ) ) ), array( 'fields' => array( 'title' => 'Another title' ) ) );
$show = seen( add_query_arg( 'kalka_marks', 1, $w['preview'] ?? '' ) );
ok( 'their looks and their field change', false !== strpos( $show, 'data-kalka-field="' . $dyn . '#title"' ) && preg_match( '~<h2[^>]*eee1111[^>]*>\s*Another title~', $show ), array( $w, strstr( $show, 'data-elementor-type' ) ) );
publish( $w );
ok( 'and are seen', (bool) preg_match( '~<h2[^>]*eee1111[^>]*>\s*Another title~', page( $dyn ) ), strstr( page( $dyn ), 'data-elementor-type' ) );

$w = change( $dyn, array( array( 'at' => 'aaa3333.eee1111', 'bind' => '' ) ), array( 'fields' => array( 'title' => 'A third title' ) ) );
$show = seen( $w['preview'] ?? '' );
ok( 'taken off its field, it keeps what one sees', (bool) preg_match( '~<h2[^>]*eee1111[^>]*>\s*A third title~', $show ), array( $w, strstr( $show, 'data-elementor-type' ) ) );
call( 'discard', array( 'change' => $w['waiting']['change'] ) );
$w = change( $dyn, array( array( 'at' => 'aaa3333.eee1111', 'bind' => '', 'html' => 'Its own' ) ) );
publish( $w );
ok( 'or takes words of its own', (bool) preg_match( '~<h2[^>]*eee1111[^>]*>\s*Its own~', page( $dyn ) ) && 'Another title' === get_post( $dyn )->post_title, strstr( page( $dyn ), 'data-elementor-type' ) );
undo( $w );
ok( 'and shows its field again', 'title' === ( call( 'read', array( 'id' => $dyn, 'content' => true ) )['blocks'][0]['blocks'][0]['shows'] ?? null ) );
$a = change( $dyn, array( array( 'at' => 'aaa3333.eee1111', 'bind' => 'excerpt' ) ) );
ok( 'another field is chosen in Elementor', 'place' === ( $a['error'] ?? '' ), $a );

// ---- a component: what a page says in its place is of the page
$open  = static function ( $key, $v ) {
	return t( 'overridable', array( 'override_key' => $key, 'origin_value' => $v ) );
};
$parts = new Elementor\Modules\Components\Components_Repository();
$inner = array( element( 'fff0000', 'e-div-block', array(), null, array( element( 'fff1111', 'e-heading', array( 'title' => $open( 'prop-1', words( 'By default' ) ) ) ), element( 'fff2222', 'e-paragraph', array( 'paragraph' => words( 'Same for all' ) ) ) ) ) );
$part  = $parts->create( 'Card', $inner, 'publish', 'u-' . wp_generate_password( 8, false ) );
$doc   = $parts->get( $part );
$doc->update_overridable_props( array( 'props' => array( 'prop-1' => array( 'overrideKey' => 'prop-1', 'elementId' => 'fff1111', 'elType' => 'widget', 'widgetType' => 'e-heading', 'propKey' => 'title', 'label' => 'Title', 'originValue' => words( 'By default' ), 'groupId' => 'g' ) ), 'groups' => array( 'items' => array( 'g' => array( 'id' => 'g', 'label' => 'Content', 'props' => array( 'prop-1' ) ) ), 'order' => array( 'g' ) ) ) );
fresh();
$shown = static function ( $id, $said ) use ( $part ) {
	return element( $id, 'e-component', array( 'component_instance' => t( 'component-instance', array( 'component_id' => t( 'number', $part ), 'overrides' => t( 'overrides', null === $said ? array() : array( t( 'override', array( 'override_key' => 'prop-1', 'override_value' => words( $said ), 'schema_source' => array( 'type' => 'component', 'id' => $part ) ) ) ) ) ) ) ) );
};
$with = made( array( element( 'aaa4444', 'e-div-block', array(), null, array( $shown( 'abc1111', 'Said here' ), $shown( 'abc2222', null ) ) ) ) );
$r    = call( 'read', array( 'id' => $with, 'content' => true ) );
$said = array_values( array_filter( $r['pieces'], static function ( $x ) {
	return 'Said here' === ( $x['html'] ?? '' );
} ) );
ok( 'what the page says in a component', 'aaa4444.abc1111|prop-1' === ( $said[0]['at'] ?? '' ), $r );
$then = data( $with );
$w    = change( $with, array( array( 'at' => 'aaa4444.abc1111|prop-1', 'html' => 'Said better' ) ) );
$show = seen( add_query_arg( 'kalka_marks', 1, $w['preview'] ?? '' ) );
ok( 'is changed', false !== strpos( $show, 'Said better' ) && false !== strpos( $show, 'By default' ), array( $w, strstr( $show, 'data-elementor-type' ) ) );
ok( 'and says it is of the page', false !== strpos( $show, "data-kalka-from=\"$with@aaa4444.abc1111|prop-1\"" ) && false !== strpos( $show, "data-kalka-from=\"$part@fff0000.fff2222\"" ), strstr( $show, 'data-elementor-type' ) );
publish( $w );
ok( 'here only', false !== strpos( page( $with ), 'Said better' ) && $inner[0]['elements'][0]['settings'] === data( (string) $part )[0]['elements'][0]['settings'], strstr( page( $with ), 'data-elementor-type' ) );
undo( $w );
ok( 'undone in the component too', data( $with ) === $then );
$a = change( (string) $part, array( array( 'at' => 'fff0000.fff2222', 'html' => 'For all' ) ) );
ok( 'the component itself, only where Elementor lets one', isset( $a['error'] ) && ! isset( $a['waiting'] ), $a );

// ---- someone with fewer rights
$u = username_exists( 'writer' );
$u = $u ? $u : wp_create_user( 'writer', 'writer', 'writer@example.com' );
( new WP_User( $u ) )->set_role( 'author' );
$c    = connect( signed_in( 'writer', 'writer' ) );
$weak = form( $c['at']['token_endpoint'], $c['form'] )[1]['access_token'] ?? '';
$a    = call( 'change', array( 'id' => $id, 'version' => call( 'read', array( 'id' => $id ) )['version'], 'pieces' => array( array( 'at' => 'aaa1111.bbb1111', 'html' => 'No' ) ) ), $weak );
ok( 'a page of someone else is refused', isset( $a['error'] ), $a );
$a = call( 'change', array( 'id' => 'styles', 'version' => $s['version'], 'looks' => array( array( 'what' => 'class:g-0000001', 'style' => array( 'color' => '#123123' ) ) ) ), $weak );
ok( 'and so are the classes of the site', isset( $a['error'] ), $a );

// ---- what waits, on the page of Kalka in WordPress
$w = change( $id, array( array( 'at' => 'aaa1111.bbb3333', 'link' => '/shown-there' ) ) );
$v = call( 'change', array( 'id' => 'styles', 'version' => call( 'read', array( 'id' => 'styles' ) )['version'], 'looks' => array( array( 'what' => 'class:g-0000001', 'style' => array( 'color' => '#123123' ) ) ) ) );
$j = signed_in( 'admin', 'admin' );
$a = http( admin_url( 'admin.php?page=kalka' ), array( CURLOPT_COOKIEJAR => $j, CURLOPT_COOKIEFILE => $j, CURLOPT_FOLLOWLOCATION => true ) )[2];
ok( 'a person sees what changes', false !== strpos( $a, 'shown-there' ) && false !== strpos( $a, '#123123' ) && false !== strpos( $a, 'card' ), substr( wp_strip_all_tags( $a ), -900 ) );
foreach ( array( $w, $v ) as $x ) {
	call( 'discard', array( 'change' => $x['waiting']['change'] ?? 0 ) );
}

// ---- for elementor.js: the first page with all of it, and one with the rest
$id = made( $tree );
publish( change( $id, $pieces ) );
publish( change( $id, array( array( 'at' => 'aaa1111', 'insert' => array( 'side' => 'after', 'design' => array( array( 'kind' => 'box', 'name' => 'Offer', 'style' => array( 'display' => 'flex' ), 'inner' => array( array( 'kind' => 'words', 'level' => 2, 'html' => 'New title' ), array( 'kind' => 'button', 'html' => 'Go', 'link' => '/go' ) ) ) ) ) ) ) ) );
unlink( $tags );
$log = "$site/debug.log";
$php = is_file( $log ) ? substr( file_get_contents( $log ), $logged ) : '';
ok( 'no complaint of PHP about Kalka', ! preg_match( '~^.*kalka/includes.*$~m', $php, $m ), $m[0] ?? '' );
echo "$count checks, $bad wrong\nPAGES $home $id $with\n";
exit( $bad ? 1 : 0 );
