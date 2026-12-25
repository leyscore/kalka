<?php
/**
 * What this theme needs beyond its templates. What it knows of the design is in site.json.
 */

defined( 'ABSPATH' ) || exit;

/** The design: its name, its pages and what differs between them. */
function kalka_site() {
	static $site = null;
	if ( null === $site ) {
		$site = wp_json_file_decode( get_theme_file_path( 'site.json' ), array( 'associative' => true ) );
	}
	return $site;
}

/** Which page of the design a post was made from, or an empty string for any other. */
function kalka_page_key( $post_id = 0 ) {
	$post_id = $post_id ? $post_id : ( is_singular() ? get_queried_object_id() : 0 );
	$key     = $post_id ? (string) get_post_meta( $post_id, '_kalka_page', true ) : '';
	return isset( kalka_site()['pages'][ $key ] ) && kalka_made_page( $key ) === (int) $post_id ? $key : '';
}

/** The post made for a page of the design, or 0. */
function kalka_made_page( $key ) {
	$made = get_theme_mod( 'kalka_pages', array() );
	return isset( $made[ $key ] ) ? (int) $made[ $key ] : 0;
}

/** Prints the address of a file of the theme. */
function kalka_asset( $path ) {
	echo esc_url( get_theme_file_uri( 'assets/' . $path ) );
}

/** The address of a page of the design, wherever it is on this site. */
function kalka_page_url( $key ) {
	$id   = kalka_made_page( $key );
	$path = kalka_site()['home'] === $key ? '' : kalka_site()['pages'][ $key ]['slug'] . '/';
	if ( ! $id || 'publish' !== get_post_status( $id ) ) {
		$page = $path ? get_page_by_path( $path ) : null;
		$id   = $page ? $page->ID : 0;
	}
	return $id ? get_permalink( $id ) : home_url( '/' . $path );
}

/** Prints the address of a page of the design. */
function kalka_url( $key ) {
	echo esc_url( kalka_page_url( $key ) );
}

/**
 * Makes the pages of the design when the theme is activated. A page of the site that has the same
 * address stays as it is, and the one of the design waits as a draft.
 */
function kalka_make_pages() {
	$made = get_theme_mod( 'kalka_pages', array() );
	foreach ( kalka_site()['pages'] as $key => $page ) {
		if ( isset( $made[ $key ] ) && get_post( $made[ $key ] ) ) {
			continue;
		}
		$other = get_page_by_path( $page['slug'] );
		$id    = wp_insert_post(
			array(
				'post_type'    => 'page',
				'post_status'  => $other && ! get_post_meta( $other->ID, '_kalka_page', true ) ? 'draft' : 'publish',
				'post_title'   => wp_slash( $page['name'] ),
				'post_name'    => $page['slug'],
				'post_content' => '<!-- wp:pattern {"slug":"' . $page['pattern'] . '"} /-->',
				'meta_input'   => array( '_kalka_page' => $key ),
			)
		);
		if ( $id ) {
			$made[ $key ] = $id;
		}
	}
	set_theme_mod( 'kalka_pages', $made );

	// The home page of the design is that of the site, unless someone chose another.
	$home  = isset( $made[ kalka_site()['home'] ] ) ? $made[ kalka_site()['home'] ] : 0;
	$front = 'page' === get_option( 'show_on_front' ) ? (int) get_option( 'page_on_front' ) : 0;
	if ( $home && 'publish' === get_post_status( $home ) && ( ! $front || get_post_meta( $front, '_kalka_page', true ) ) ) {
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', $home );
	}
}
add_action( 'after_switch_theme', 'kalka_make_pages' );

/** The stylesheets of the design, by handle: those of all pages, then that of one. */
function kalka_sheets( $key ) {
	$sheets = array( 'fonts', 'site' );
	if ( $key ) {
		$sheets[] = 'page-' . $key;
	}
	return array_filter(
		$sheets,
		function ( $sheet ) {
			return file_exists( get_theme_file_path( "assets/css/$sheet.css" ) );
		}
	);
}

add_action(
	'after_setup_theme',
	function () {
		add_theme_support( 'editor-styles' );
		foreach ( array_merge( kalka_sheets( '' ), array( 'editor-site' ) ) as $sheet ) {
			add_editor_style( "assets/css/$sheet.css" );
		}
	}
);

// After the styles WordPress has of its own, for the design to win over them.
add_action(
	'wp_enqueue_scripts',
	function () {
		foreach ( kalka_sheets( kalka_page_key() ) as $sheet ) {
			$file = "assets/css/$sheet.css";
			wp_enqueue_style( "kalka-$sheet", get_theme_file_uri( $file ), array(), (string) filemtime( get_theme_file_path( $file ) ) );
		}
		// The boxes and lists of the design have a size of their own.
		wp_dequeue_style( 'wp-block-group' );
		wp_dequeue_style( 'wp-block-list' );
	},
	100
);

// What runs the tabs, menus and other controls of the design, when it has some.
add_action(
	'wp_enqueue_scripts',
	function () {
		$file = 'assets/js/controls.js';
		if ( file_exists( get_theme_file_path( $file ) ) ) {
			wp_enqueue_script_module( 'kalka-controls', get_theme_file_uri( $file ), array(), (string) filemtime( get_theme_file_path( $file ) ) );
		}
	}
);

// Before 7.0, WordPress underlines links in a way that wins over the base styles of a design.
add_filter(
	'wp_theme_json_data_default',
	function ( $theme_json ) {
		$data = $theme_json->get_data();
		unset( $data['styles']['elements']['link']['typography']['textDecoration'] );
		return new WP_Theme_JSON_Data( $data, 'default' );
	}
);

// In the editor, a page has the rules that are only its own too.
add_filter(
	'block_editor_settings_all',
	function ( $settings, $context ) {
		$key = empty( $context->post ) ? '' : kalka_page_key( $context->post->ID );
		foreach ( array( 'page', 'editor-page' ) as $sheet ) {
			$file = "assets/css/$sheet-$key.css";
			if ( $key && file_exists( get_theme_file_path( $file ) ) ) {
				$settings['styles'][] = array(
					'css'            => file_get_contents( get_theme_file_path( $file ) ),
					'baseURL'        => get_theme_file_uri( $file ),
					'__unstableType' => 'theme',
					'isGlobalStyles' => false,
				);
			}
		}
		return $settings;
	},
	10,
	2
);

// The blocks for what those of WordPress cannot draw: see blocks.js.
add_action(
	'enqueue_block_editor_assets',
	function () {
		wp_enqueue_script(
			'kalka-blocks',
			get_theme_file_uri( 'blocks.js' ),
			array( 'wp-block-editor', 'wp-blocks', 'wp-components', 'wp-element' ),
			(string) filemtime( get_theme_file_path( 'blocks.js' ) ),
			true
		);
	}
);

add_action(
	'init',
	function () {
		register_block_pattern_category( kalka_site()['id'], array( 'label' => kalka_site()['name'] ) );
	},
	9
);

// What the pages had in their head, such as their description.
add_action(
	'wp_head',
	function () {
		foreach ( array( 'site', kalka_page_key() ) as $part ) {
			$file = get_theme_file_path( "head/$part.php" );
			if ( $part && file_exists( $file ) ) {
				include $file;
			}
		}
	},
	5
);

// A page has the title of the design until someone renames it. SEO plugins have the last word.
add_filter(
	'pre_get_document_title',
	function ( $title ) {
		$key = kalka_page_key();
		if ( $title || ! $key ) {
			return $title;
		}
		$page = kalka_site()['pages'][ $key ];
		return get_post_field( 'post_title', get_queried_object_id(), 'raw' ) === $page['name'] ? esc_html( $page['title'] ) : $title;
	}
);

/** What the design gives `<html>` or `<body>`: that of the page shown, or of the home page. */
function kalka_attributes( $tag ) {
	$pages      = kalka_site()['pages'];
	$key        = kalka_page_key();
	$attributes = $pages[ $key ? $key : kalka_site()['home'] ][ $tag ];
	if ( ! $key ) {
		unset( $attributes['lang'], $attributes['dir'] );
	}
	return $attributes;
}

/** Attributes as HTML, those WordPress writes itself left out. */
function kalka_printed_attributes( $attributes, $except = array() ) {
	$html = '';
	foreach ( array_diff_key( $attributes, array_flip( $except ) ) as $name => $value ) {
		$value = str_replace( '%kalka-assets%/', get_theme_file_uri( 'assets/' ), $value );
		$html .= sprintf( ' %s="%s"', $name, esc_attr( $value ) );
	}
	return $html;
}

add_filter(
	'language_attributes',
	function ( $output ) {
		if ( is_admin() ) {
			return $output;
		}
		$attributes = kalka_attributes( 'html' );
		$own        = ltrim( kalka_printed_attributes( $attributes ) );
		return isset( $attributes['lang'] ) ? $own : trim( "$output $own" );
	}
);

// WordPress calls the body `home` or `page`, which would take the rules a design has for its own.
add_filter(
	'body_class',
	function ( $classes ) {
		$own     = kalka_attributes( 'body' );
		$classes = array_diff( $classes, kalka_site()['classes'] );
		return array_merge( $classes, isset( $own['class'] ) ? preg_split( '/\s+/', $own['class'], -1, PREG_SPLIT_NO_EMPTY ) : array() );
	}
);

// Text is shown as it was written, without other quotes or pictures in it.
add_filter( 'run_wptexturize', '__return_false' );
add_filter( 'option_use_smilies', '__return_false' );

/** Takes off the element WordPress puts around a part, which the design does not have. */
function kalka_without_wrapper( $html, $block ) {
	$classes = isset( $block['attrs']['className'] ) ? $block['attrs']['className'] : '';
	if ( false === strpos( $classes, 'kalka-bare' ) ) {
		return $html;
	}
	$start = strpos( $html, '>' );
	$end   = strrpos( $html, '</' );
	return false === $start || false === $end ? $html : substr( $html, $start + 1, $end - $start - 1 );
}
add_filter( 'render_block_core/template-part', 'kalka_without_wrapper', 10, 2 );
add_filter( 'render_block_core/post-content', 'kalka_without_wrapper', 10, 2 );

/** What an attribute says on a page, with the address of the page it leads to, if any. */
function kalka_look_value( $value ) {
	return preg_replace_callback(
		'/%kalka-page:([\w-]+)%/',
		function ( $found ) {
			return kalka_page_url( $found[1] );
		},
		$value
	);
}

/** Gives elements the look they have on this page, such as the link to the page itself. */
function kalka_with_looks( $html ) {
	$key  = kalka_page_key();
	$tags = new WP_HTML_Tag_Processor( $html );
	while ( $tags->next_tag() ) {
		$look = $tags->get_attribute( 'data-kalka-look' );
		if ( null === $look ) {
			continue;
		}
		$tags->remove_attribute( 'data-kalka-look' );
		$looks = isset( kalka_site()['looks'][ (int) $look ] ) ? kalka_site()['looks'][ (int) $look ] : array();
		foreach ( $looks as $name => $values ) {
			if ( ! $key || ! array_key_exists( $key, $values ) ) {
				continue;
			}
			if ( null === $values[ $key ] ) {
				$tags->remove_attribute( $name );
			} else {
				$tags->set_attribute( $name, kalka_look_value( $values[ $key ] ) );
			}
		}
	}
	return $tags->get_updated_html();
}

/** The page as the design has it, right in the body. */
function kalka_page_html() {
	$html = get_the_block_template_html();
	$open = '<div class="wp-site-blocks">';
	$at   = strpos( $html, $open );
	$end  = strrpos( $html, '</div>' );
	if ( false !== $at && false !== $end ) {
		$start = $at + strlen( $open );
		$html  = substr( $html, 0, $at ) . substr( $html, $start, $end - $start );
	}
	return kalka_with_looks( $html );
}

add_filter(
	'template_include',
	function ( $template ) {
		return 'template-canvas.php' === basename( $template ) ? get_theme_file_path( 'canvas.php' ) : $template;
	},
	100
);
