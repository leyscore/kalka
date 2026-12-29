<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

/**
 * What an app or an agent can ask of the site. The same list serves Kalka's own address and, where WordPress has them,
 * its abilities: so any agent that knows WordPress finds them too.
 */

namespace Kalka\Tools;

use Kalka\Changes;
use Kalka\Content;
use Kalka\Elementor;
use Kalka\Keys;
use Kalka\Preview;
use Kalka\Variants;

defined( 'ABSPATH' ) || exit;

function obj( $properties, $required = array() ) {
	$s = array( 'type' => 'object', 'properties' => $properties ? $properties : new \stdClass(), 'additionalProperties' => false );
	return $required ? $s + array( 'required' => $required ) : $s;
}
function str( $about, $more = array() ) {
	return array( 'type' => 'string', 'description' => $about ) + $more;
}
function num( $about ) {
	return array( 'type' => 'integer', 'description' => $about );
}
function yes( $about ) {
	return array( 'type' => 'boolean', 'description' => $about );
}

/** @return array name => title, about, takes, reads (changes nothing), harms (moves the public site), run */
function all() {
	$id     = str( 'What `list` calls it: a number, or for a template a word such as `wp_template:theme//home`. `styles` is how the whole site looks.' );
	$style  = array( 'type' => 'object', 'description' => 'CSS properties and their values, such as {"padding-top": "24px"}. An empty value gives back what the site has. A color of the site is `var(--wp--preset--color--<slug>)`.', 'additionalProperties' => array( 'type' => 'string' ) );
	$size   = str( 'Only on this size of screen; all of them without it.', array( 'enum' => array( 'tablet', 'mobile' ) ) );
	$state  = str( 'Only in this state.', array( 'enum' => array( ':hover', ':focus', ':active' ) ) );
	$side   = str( 'On which side of it.', array( 'enum' => array( 'before', 'after' ) ) );
	$change = num( 'The number of the change.' );
	$over   = yes( 'Even if the page was changed on the site since: that is then lost.' );
	return array(
		'site'    => array(
			'title' => 'About the site',
			'about' => 'What this WordPress site is: its name, language, shop, colors, fonts, the types of content it has and what you may do. Start here.',
			'takes' => obj( array() ),
			'reads' => true,
			'run'   => static function () {
				return Content\site();
			},
		),
		'list'    => array(
			'title' => 'List content',
			'about' => 'Lists the contents of one type: pages, articles, products with their prices, menus, templates. 50 at a time.',
			'takes' => obj( array(
				'type'   => str( 'A type given by `site`, such as `page`, `post`, `product`, `wp_template`; or what a field takes its values `from`, such as `terms:category`.' ),
				'search' => str( 'Only those that hold these words.' ),
				'page'   => num( 'From 1.' ),
			), array( 'type' ) ),
			'reads' => true,
			'run'   => static function ( $a ) {
				return Content\listed( $a['type'], trim( $a['search'] ?? '' ), (int) ( $a['page'] ?? 1 ) );
			},
		),
		'read'    => array(
			'title' => 'Read one content',
			'about' => 'One content, with what already waits for it: its fields (title, price, picture…) and the pieces of its page (each text and picture, with its place `at`). Keep `version`: `change` asks for it.',
			'takes' => obj( array(
				'id'      => $id,
				'content' => yes( 'Also give the whole page as WordPress keeps it, and the tree of its blocks.' ),
			), array( 'id' ) ),
			'reads' => true,
			'run'   => static function ( $a ) {
				$t = target( $a['id'] );
				return is_wp_error( $t ) ? $t : Content\read( $t, ! empty( $a['content'] ) );
			},
		),
		'change'  => array(
			'title' => 'Prepare a change',
			'about' => 'Prepares a change to one content. Visitors see nothing of it until it is published; `preview` shows it. Change texts and pictures by their piece, which keeps the look of the page. Several calls for the same content add up.',
			'takes' => obj( array(
				'id'      => $id,
				'version' => str( 'The `version` that `read` or your last `change` gave. Needed with `pieces`.' ),
				'fields'  => array(
					'type'                 => 'object',
					'description'          => 'New values by the name of their field, as `read` gives them. A picture is its number in the library, a price a number in words such as "19.90" (empty for none), terms, linked contents and galleries the list of their numbers. One that is `fixed` stays as it is. `content` replaces the whole page.',
					'additionalProperties' => true,
				),
				'pieces'  => array(
					'type'        => 'array',
					'description' => 'What changes in the page, block by block: words, picture, link, look, or the block itself moved, copied, added to, removed. All the places are those you read, even after a move.',
					'items'       => obj( array(
						'at'     => str( 'The place, as `read` gives it.' ),
						'html'   => str( 'The new text; bold, italics and links are kept.' ),
						'link'   => str( 'Where a button or an entry of a menu leads.' ),
						'bind'   => str( 'Makes this block show a field that `binds`, by its name; empty to keep its present words as its own.' ),
						'image'  => obj( array( 'id' => num( 'A picture of the library.' ), 'alt' => str( 'What it shows, for who does not see it.' ) ) ),
						'style'  => $style,
						'size'   => $size,
						'state'  => $state,
						'move'   => obj( array( 'near' => str( 'The place of another block.' ), 'side' => $side ), array( 'near', 'side' ) ),
						'insert' => obj( array(
							'blocks' => str( 'WordPress blocks to put next to this one, in a page made of blocks.' ),
							'design' => array(
								'type'        => 'array',
								'description' => 'What to put next to this one, in a page made with Elementor. Each has a `kind`: `box` (`inner` what it holds, `name`), `words` (`html`, `level` 1 to 6 for a title), `button` (`html`, `link`), `picture` (`image`, its number in the library); and a `style`.',
								'items'       => array( 'type' => 'object' ),
							),
							'side'   => $side,
						), array( 'side' ) ),
						'repeat' => obj( array( 'count' => num( 'How many entries a list shows.' ), 'by' => str( 'What orders them: `date`, `title`, and for products `price`, `popularity`…' ), 'down' => yes( 'From the last to the first.' ) ) ),
						'copy'   => yes( 'Puts the same block after this one.' ),
						'remove' => yes( 'Takes this block away.' ),
					), array( 'at' ) ),
				),
				'looks'   => array(
					'type'        => 'array',
					'description' => 'Only with the id `styles`: how all of a kind look on the whole site.',
					'items'       => obj( array( 'what' => str( 'A block such as `core/button`, or `body`, `link`, `button`, `heading`, `h1` to `h6`; in Elementor, the `shared` that `read` gives for an element.' ), 'style' => $style, 'size' => $size, 'state' => $state ), array( 'what', 'style' ) ),
				),
				'colors'  => array(
					'type'                 => 'object',
					'description'          => 'Only with the id `styles`: new values for the colors of the site, by their `slug`.',
					'additionalProperties' => array( 'type' => 'string' ),
				),
			), array( 'id' ) ),
			'run'   => static function ( $a ) {
				$t = target( $a['id'] );
				if ( is_wp_error( $t ) ) {
					return $t;
				}
				$c = Changes\prepare( $t, (array) ( $a['fields'] ?? array() ), (array) ( $a['pieces'] ?? array() ), isset( $a['version'] ) ? (string) $a['version'] : null, (array) ( $a['looks'] ?? array() ), (array) ( $a['colors'] ?? array() ) );
				if ( is_wp_error( $c ) ) {
					return $c;
				}
				$at = Content\address( $t );
				return array(
					'waiting' => $c ? Changes\told( $c ) : null,
					'left'    => array_keys( Elementor\Left::$out ),
					'version' => Content\version( Changes\after( $t, Content\values( $t ) ) ),
					'preview' => Preview\link( $at ?: home_url( '/' ) ),
				);
			},
		),
		'create'  => array(
			'title' => 'Create a page, an article or a variant',
			'about' => 'Makes a new content as a draft, and prepares its publication. With `of` and `options`, it is one more variant of a product, at the price of the first until `change` gives it its own. The page is made of WordPress blocks: `<!-- wp:paragraph --><p>…</p><!-- /wp:paragraph -->`.',
			'takes' => obj( array(
				'type'    => str( 'A type that `site` says one can create.' ),
				'title'   => str( 'Its title.' ),
				'content' => str( 'Its page, in blocks.' ),
				'of'      => str( 'For a variant: the `id` of its product.' ),
				'options' => array(
					'type'                 => 'object',
					'description'          => 'For a variant: a value for each of the `options` of its product, such as { "Size": "42" }. A new one is added to them.',
					'additionalProperties' => array( 'type' => 'string' ),
				),
			) ),
			'run'   => static function ( $a ) {
				if ( isset( $a['of'] ) ) {
					$t = target( $a['of'] );
					$t = is_wp_error( $t ) ? $t : Variants\make( $t, (array) ( $a['options'] ?? array() ) );
					$c = is_wp_error( $t ) ? $t : Changes\prepare( $t, array( 'status' => 'publish' ), array(), null );
					return is_wp_error( $c ) ? $c : array( 'id' => $t->ref, 'waiting' => Changes\told( $c ), 'preview' => Preview\link( Content\address( target( $a['of'] ) ) ) );
				}
				if ( ! isset( $a['type'], $a['title'] ) ) {
					return Content\no( 'value', 'Say which `type`, and its `title`.' );
				}
				// `page+elementor`: made with that builder.
				list( $name, $maker ) = array_pad( explode( '+', (string) $a['type'], 2 ), 2, '' );
				if ( Content\is_hidden( $name ) ) {
					return Content\not_shown();
				}
				$type = Content\types()[ $name ] ?? null;
				if ( ! $type || '' !== $maker && ! in_array( $maker, array_column( Content\makers(), 'maker' ), true ) || ! current_user_can( $type->cap->create_posts ) ) {
					return Content\no( 'rights', 'You may not create this type of content here.' );
				}
				$id = wp_insert_post( wp_slash( array( 'post_type' => $type->name, 'post_status' => 'draft', 'post_title' => $a['title'], 'post_content' => $a['content'] ?? '' ) ), true );
				if ( is_wp_error( $id ) ) {
					return $id;
				}
				$done = 'elementor' === $maker ? Elementor\begun( $id ) : true;
				if ( 'blank' === $maker ) {
					Content\blank( $id );
				}
				if ( is_wp_error( $done ) ) {
					wp_delete_post( $id, true );
					return $done;
				}
				$t = target( $id );
				$c = is_wp_error( $t ) ? $t : Changes\prepare( $t, array( 'status' => 'publish' ), array(), null );
				if ( ! is_wp_error( $c ) ) {
					update_post_meta( $id, Changes\BORN, Content\version( Content\values( $t ) ) );
				}
				return is_wp_error( $c ) ? $c : array( 'id' => (string) $id, 'waiting' => Changes\told( $c ), 'preview' => Preview\link( add_query_arg( 'page' === $type->name ? 'page_id' : 'p', $id, home_url( '/' ) ) ) );
			},
		),
		'changes' => array(
			'title' => 'List the changes',
			'about' => 'The changes that wait, or those that were published and can be undone.',
			'takes' => obj( array( 'state' => str( 'Those that wait unless you say otherwise.', array( 'enum' => array( 'waiting', 'live' ) ) ) ) ),
			'reads' => true,
			'run'   => static function ( $a ) {
				$all = array_filter( Changes\listed( $a['state'] ?? 'waiting' ), static function ( $c ) {
					return ! is_wp_error( target( $c->target ) );
				} );
				return array( 'changes' => array_map( 'Kalka\\Changes\\told', array_values( $all ) ) );
			},
		),
		'preview' => array(
			'title' => 'Preview',
			'about' => 'A link, good for a day, that shows the real site with everything that waits. Who has it sees it.',
			'takes' => obj( array(
				'id'    => str( 'The content to open; the home page without it.' ),
				'marks' => yes( 'Each block says where it comes from, in `data-kalka-from` and `data-kalka-field`.' ),
			) ),
			'reads' => true,
			'run'   => static function ( $a ) {
				$at = home_url( '/' );
				if ( ! empty( $a['id'] ) ) {
					$t = target( $a['id'] );
					if ( is_wp_error( $t ) ) {
						return $t;
					}
					$at = Content\address( $t ) ?: $at;
				}
				return array( 'url' => Preview\link( $at, ! empty( $a['marks'] ) ) );
			},
		),
		'publish' => array(
			'title' => 'Publish a change',
			'about' => 'Puts a change that waits on the public site. Only when the person asked for it.',
			'takes' => obj( array( 'change' => $change, 'over' => $over ), array( 'change' ) ),
			'harms' => true,
			'run'   => static function ( $a ) {
				return on_change( $a, static function ( $c ) use ( $a ) {
					return Changes\publish( $c, ! empty( $a['over'] ) );
				} );
			},
		),
		'undo'    => array(
			'title' => 'Undo a published change',
			'about' => 'Puts back what was on the public site before a change was published.',
			'takes' => obj( array( 'change' => $change, 'over' => $over ), array( 'change' ) ),
			'harms' => true,
			'run'   => static function ( $a ) {
				return on_change( $a, static function ( $c ) use ( $a ) {
					return Changes\undo( $c, ! empty( $a['over'] ) );
				} );
			},
		),
		'discard' => array(
			'title' => 'Discard a change',
			'about' => 'Forgets a change that waits. The site stays as it is.',
			'takes' => obj( array( 'change' => $change ), array( 'change' ) ),
			'run'   => static function ( $a ) {
				return on_change( $a, static function ( $c ) {
					return Changes\drop( $c ) ? Changes\one( $c->id ) : Content\no( 'state', 'This change does not wait any more.' );
				} );
			},
		),
		'media'   => array(
			'title' => 'List pictures',
			'about' => 'The pictures of the library of the site, the last ones first. 50 at a time.',
			'takes' => obj( array( 'search' => str( 'Only those that hold these words.' ), 'page' => num( 'From 1.' ) ) ),
			'reads' => true,
			'run'   => static function ( $a ) {
				if ( ! current_user_can( 'upload_files' ) ) {
					return Content\no( 'rights', 'You may not see the library of this site.' );
				}
				$q = new \WP_Query( array( 'post_type' => 'attachment', 'post_status' => 'inherit', 'post_mime_type' => 'image', 's' => $a['search'] ?? '', 'paged' => max( 1, (int) ( $a['page'] ?? 1 ) ), 'posts_per_page' => 50 ) );
				return array(
					'items' => array_map( static function ( $p ) {
						$m = wp_get_attachment_metadata( $p->ID );
						return Content\of_picture( $p->ID ) + array( 'title' => $p->post_title, 'width' => (int) ( $m['width'] ?? 0 ), 'height' => (int) ( $m['height'] ?? 0 ) );
					}, $q->posts ),
					'pages' => (int) $q->max_num_pages,
				);
			},
		),
		'upload'  => array(
			'title' => 'Add a picture',
			'about' => 'Adds a picture to the library of the site, to use in a change.',
			'takes' => obj( array(
				'name' => str( 'The name of the file, with its ending.' ),
				'data' => str( 'The file in base64.' ),
				'alt'  => str( 'What it shows, for who does not see it.' ),
			), array( 'name', 'data' ) ),
			'run'   => __NAMESPACE__ . '\\upload',
		),
	);
}
/** What an app asks for, unless the site keeps it out of the apps. */
function target( $ref ) {
	$t = Content\target( $ref );
	return ! is_wp_error( $t ) && Content\is_hidden( $t->type ) ? Content\not_shown() : $t;
}
function on_change( $a, $f ) {
	$c = Changes\one( (int) $a['change'] );
	if ( ! $c ) {
		return Content\no( 'gone', 'There is no such change.' );
	}
	$t = target( $c->target );
	if ( is_wp_error( $t ) ) {
		return $t;
	}
	$done = $f( $c );
	return is_wp_error( $done ) ? $done : Changes\told( $done );
}
function upload( $a ) {
	if ( ! current_user_can( 'upload_files' ) ) {
		return Content\no( 'rights', 'You may not add files to this site.' );
	}
	$bytes = base64_decode( $a['data'], true );
	$name  = sanitize_file_name( $a['name'] );
	if ( ! $bytes || ! preg_match( '/\.(png|jpe?g|gif|webp|avif)$/i', $name ) ) {
		return Content\no( 'value', 'Send a PNG, JPEG, GIF, WebP or AVIF picture.' );
	}
	if ( strlen( $bytes ) > wp_max_upload_size() ) {
		return Content\no( 'value', 'This picture is too heavy for the site: ' . size_format( wp_max_upload_size() ) . ' at most.' );
	}
	// The same picture sent twice is there once.
	$print = hash( 'sha256', $bytes );
	$there = get_posts( array( 'post_type' => 'attachment', 'post_status' => 'inherit', 'meta_key' => '_kalka_print', 'meta_value' => $print, 'fields' => 'ids', 'numberposts' => 1 ) ); // phpcs:ignore WordPress.DB
	if ( $there ) {
		// It has no words yet for those who do not see it: these are better than none.
		if ( ! empty( $a['alt'] ) && '' === (string) get_post_meta( $there[0], '_wp_attachment_image_alt', true ) && current_user_can( 'edit_post', $there[0] ) ) {
			update_post_meta( $there[0], '_wp_attachment_image_alt', wp_slash( sanitize_text_field( $a['alt'] ) ) );
		}
		return Content\of_picture( $there[0] );
	}
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/image.php';
	require_once ABSPATH . 'wp-admin/includes/media.php';
	$file = wp_tempnam( $name );
	file_put_contents( $file, $bytes ); // phpcs:ignore WordPress.WP.AlternativeFunctions -- a file of the server's own, for a moment.
	// WordPress looks at what is in the file, whatever its name says.
	$id = media_handle_sideload( array( 'name' => $name, 'tmp_name' => $file ), 0 );
	if ( is_wp_error( $id ) ) {
		wp_delete_file( $file );
		return $id;
	}
	update_post_meta( $id, '_kalka_print', $print );
	if ( ! empty( $a['alt'] ) ) {
		update_post_meta( $id, '_wp_attachment_image_alt', wp_slash( sanitize_text_field( $a['alt'] ) ) );
	}
	return Content\of_picture( $id );
}

/** Runs a tool with what it was given, once that is what it takes. */
function run( $name, $given ) {
	$tool = all()[ $name ] ?? null;
	if ( ! $tool ) {
		return Content\no( 'tool', "There is no tool called $name." );
	}
	$takes = json_decode( wp_json_encode( $tool['takes'] ), true );
	$good  = rest_validate_value_from_schema( $given, $takes, 'arguments' );
	if ( is_wp_error( $good ) ) {
		return $good;
	}
	return $tool['run']( $given );
}
function may() {
	return current_user_can( 'edit_posts' );
}

function abilities() {
	if ( ! function_exists( 'wp_register_ability' ) ) {
		return;
	}
	foreach ( all() as $name => $tool ) {
		wp_register_ability( "kalka/$name", array(
			'label'               => $tool['title'],
			'description'         => $tool['about'],
			'category'            => 'kalka',
			'input_schema'        => json_decode( wp_json_encode( $tool['takes'] ), true ) + array( 'default' => array() ),
			'output_schema'       => array( 'type' => 'object' ),
			'permission_callback' => __NAMESPACE__ . '\\may',
			'execute_callback'    => static function ( $given = array() ) use ( $name ) {
				return run( $name, (array) $given );
			},
			'meta'                => array(
				'show_in_rest' => true,
				'mcp'          => array( 'public' => true ),
				'annotations'  => array( 'readonly' => ! empty( $tool['reads'] ), 'destructive' => ! empty( $tool['harms'] ), 'idempotent' => ! empty( $tool['reads'] ) ),
			),
		) );
	}
}
add_action( 'wp_abilities_api_categories_init', static function () {
	if ( function_exists( 'wp_register_ability_category' ) ) {
		wp_register_ability_category( 'kalka', array( 'label' => 'Kalka', 'description' => 'Reads and changes the pages, texts and products of the site. Changes wait until they are published.' ) );
	}
} );
add_action( 'wp_abilities_api_init', __NAMESPACE__ . '\\abilities' );
