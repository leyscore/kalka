// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What every WordPress theme from here has the same: the pages made when it is turned on, and the blocks that keep a
//! layer as it was drawn, for people to change its words, links and pictures in WordPress's editor.

pub(super) const FUNCTIONS: &str = r##"<?php
/**
 * What this theme does beyond its templates. What it knows of the design is in design.json.
 */

defined( 'ABSPATH' ) || exit;

/** The design: its pages, the box they share. */
function kalka_design() {
	static $design = null;
	if ( null === $design ) {
		$design = wp_json_file_decode( get_theme_file_path( 'design.json' ), array( 'associative' => true ) );
	}
	return $design;
}

/** The post a page of the design became, or null. One in the trash counts: someone put it there. */
function kalka_post( $route ) {
	$found = get_posts(
		array(
			'post_type'      => 'page',
			'post_status'    => array( 'publish', 'draft', 'pending', 'private', 'future', 'trash' ),
			'meta_key'       => '_kalka_page',
			'meta_value'     => kalka_design()['id'] . '/' . $route,
			'posts_per_page' => 1,
		)
	);
	return $found ? $found[0] : null;
}

/** The page of the design a post was made from, or null. */
function kalka_page( $post_id = 0 ) {
	$post_id = $post_id ? $post_id : ( is_singular() ? get_queried_object_id() : 0 );
	$is      = is_404() ? kalka_design()['id'] . '/404' : ( $post_id ? get_post_meta( $post_id, '_kalka_page', true ) : '' );
	foreach ( kalka_design()['pages'] as $page ) {
		if ( kalka_design()['id'] . '/' . $page['route'] === $is ) {
			return $page;
		}
	}
	return null;
}

/** The address of a page of the design, wherever it is on this site. */
function kalka_link( $route ) {
	$post = kalka_post( $route );
	if ( ( ! $post || 'publish' !== $post->post_status ) && '' !== $route ) {
		$post = get_page_by_path( $route );
	}
	return $post && 'publish' === $post->post_status ? get_permalink( $post ) : home_url( '' === $route ? '/' : "/$route/" );
}

/**
 * Makes the pages of the design. What the site has stays as it is: when a page has the address of one of the design
 * already, that of the design waits as a draft.
 */
function kalka_make_pages() {
	$id   = kalka_design()['id'];
	$home = 0;
	foreach ( kalka_design()['pages'] as $page ) {
		$route = $page['route'];
		if ( '404' === $route || kalka_post( $route ) ) {
			continue;
		}
		$slug = '' === $route ? 'home' : $route;
		$made = wp_insert_post(
			array(
				'post_type'    => 'page',
				'post_status'  => get_page_by_path( $slug ) ? 'draft' : 'publish',
				'post_title'   => wp_slash( $page['name'] ),
				'post_name'    => $slug,
				'post_excerpt' => wp_slash( $page['description'] ),
				'post_content' => '<!-- wp:pattern {"slug":"' . $id . '/page-' . $slug . '"} /-->',
				'meta_input'   => array( '_kalka_page' => "$id/$route" ),
			)
		);
		if ( '' === $route && $made && ! is_wp_error( $made ) ) {
			$home = $made;
		}
	}
	// The first page of the design is that of the site, unless the site has one.
	if ( $home && 'publish' === get_post_status( $home ) && 'page' !== get_option( 'show_on_front' ) ) {
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', $home );
	}
	update_option( "kalka_pages_$id", array_column( kalka_design()['pages'], 'route' ), false );
}
add_action( 'after_switch_theme', 'kalka_make_pages' );

// A newer export of the design, put in place of this one, may have more pages.
add_action(
	'admin_init',
	function () {
		$known = get_option( 'kalka_pages_' . kalka_design()['id'] );
		if ( is_array( $known ) && array_diff( array_column( kalka_design()['pages'], 'route' ), $known ) ) {
			kalka_make_pages();
		}
	}
);

/** The box pages share, with what is in it. */
function kalka_box( $attributes, $content ) {
	$box  = kalka_design()['box'];
	$page = kalka_page();
	$own  = $page ? $page : kalka_design()['pages'][0];
	$html = '<' . $box['tag'];
	foreach ( $box['attributes'] as $name => $value ) {
		$html .= sprintf( ' %s="%s"', $name, esc_attr( 'class' === $name ? $own['class'] : $value ) );
	}
	return "$html>$content</{$box['tag']}>";
}

add_action(
	'init',
	function () {
		register_block_type( 'kalka/box', array( 'api_version' => 3, 'render_callback' => 'kalka_box' ) );
		register_block_pattern_category( kalka_design()['id'], array( 'label' => kalka_design()['name'] ) );
	},
	9
);

/** Blocks without the spaces between them, which are only there to read them, and would show. */
function kalka_tight( $block ) {
	if ( 0 === strpos( (string) $block['blockName'], 'kalka/' ) && $block['innerBlocks'] ) {
		$last = count( $block['innerContent'] ) - 1;
		foreach ( $block['innerContent'] as $n => $part ) {
			if ( is_string( $part ) ) {
				$block['innerContent'][ $n ] = 0 === $n ? rtrim( $part ) : ( $last === $n ? ltrim( $part ) : trim( $part ) );
			}
		}
	}
	$block['innerBlocks'] = array_map( 'kalka_tight', $block['innerBlocks'] );
	return $block;
}
add_filter(
	'render_block_data',
	function ( $block, $source, $parent ) {
		return $parent ? $block : kalka_tight( $block );
	},
	10,
	3
);

/** What a block has in it, without the box WordPress puts around, which was not drawn. */
function kalka_bare( $html, $block ) {
	$class = isset( $block['attrs']['className'] ) ? $block['attrs']['className'] : '';
	$from  = strpos( $html, '>' );
	$to    = strrpos( $html, '</' );
	return 'kalka-bare' === $class && false !== $from && false !== $to ? trim( substr( $html, $from + 1, $to - $from - 1 ) ) : $html;
}
add_filter( 'render_block_core/template-part', 'kalka_bare', 10, 2 );
add_filter( 'render_block_core/post-content', 'kalka_bare', 10, 2 );

/** The sheets of the design. */
function kalka_sheets() {
	return array_filter(
		array( 'assets/fonts.css', 'assets/site.css' ),
		function ( $sheet ) {
			return file_exists( get_theme_file_path( $sheet ) );
		}
	);
}
add_action(
	'after_setup_theme',
	function () {
		add_theme_support( 'editor-styles' );
		add_editor_style( array_merge( kalka_sheets(), array( 'assets/editor.css' ) ) );
	}
);
// After WordPress's own, for the design to win over them.
add_action(
	'wp_enqueue_scripts',
	function () {
		foreach ( kalka_sheets() as $sheet ) {
			wp_enqueue_style( 'kalka-' . basename( $sheet, '.css' ), get_theme_file_uri( $sheet ), array(), (string) filemtime( get_theme_file_path( $sheet ) ) );
		}
		if ( file_exists( get_theme_file_path( 'assets/controls.js' ) ) ) {
			wp_enqueue_script( 'kalka-controls', get_theme_file_uri( 'assets/controls.js' ), array(), (string) filemtime( get_theme_file_path( 'assets/controls.js' ) ), array( 'strategy' => 'defer' ) );
		}
	},
	100
);
// Links have a line under them only where the design says so.
add_filter(
	'wp_theme_json_data_default',
	function ( $json ) {
		$data = $json->get_data();
		unset( $data['styles']['elements']['link']['typography']['textDecoration'] );
		return new WP_Theme_JSON_Data( $data, 'default' );
	}
);
add_action(
	'wp_head',
	function () {
		if ( file_exists( get_theme_file_path( 'assets/head.html' ) ) ) {
			readfile( get_theme_file_path( 'assets/head.html' ) );
		}
	},
	5
);
// What search results and shared links say of a page is its excerpt, changed beside it in the editor.
add_action(
	'init',
	function () {
		add_post_type_support( 'page', 'excerpt' );
	}
);
/** Whether a plugin made for this says it already. */
function kalka_has_seo() {
	return defined( 'WPSEO_VERSION' ) || defined( 'RANK_MATH_VERSION' ) || defined( 'AIOSEO_VERSION' ) || defined( 'SEOPRESS_VERSION' ) || defined( 'THE_SEO_FRAMEWORK_VERSION' );
}
// The title of the design, until the page is given another name.
add_filter(
	'pre_get_document_title',
	function ( $title ) {
		$page = kalka_page();
		return ! $title && $page && $page['title'] && ( is_404() || get_the_title( get_queried_object_id() ) === $page['name'] ) ? esc_html( $page['title'] ) : $title;
	},
	5
);
add_action(
	'wp_head',
	function () {
		$icon = kalka_design()['icon'];
		if ( $icon && ! has_site_icon() ) {
			printf( '<link rel="icon" href="%1$s" type="image/png">' . "\n" . '<link rel="apple-touch-icon" href="%1$s">' . "\n", esc_url( get_theme_file_uri( "assets/$icon" ) ) );
		}
		$page = is_404() ? null : kalka_page();
		if ( ! $page || ! kalka_design()['cards'] || kalka_has_seo() ) {
			return;
		}
		$post  = get_queried_object_id();
		$about = has_excerpt( $post ) ? wp_strip_all_tags( get_post_field( 'post_excerpt', $post ) ) : $page['description'];
		$image = get_the_post_thumbnail_url( $post, 'full' );
		$image = $image ? $image : ( $page['image'] ? get_theme_file_uri( 'assets/' . $page['image'] ) : '' );
		$said  = array(
			array( 'name', 'description', $about ),
			array( 'property', 'og:type', 'website' ),
			array( 'property', 'og:title', html_entity_decode( wp_get_document_title(), ENT_QUOTES, 'UTF-8' ) ),
			array( 'property', 'og:description', $about ),
			array( 'property', 'og:site_name', html_entity_decode( get_bloginfo( 'name' ), ENT_QUOTES, 'UTF-8' ) ),
			array( 'property', 'og:url', get_permalink( $post ) ),
			array( 'property', 'og:image', $image ),
			array( 'name', 'twitter:card', $image ? 'summary_large_image' : 'summary' ),
		);
		foreach ( $said as $meta ) {
			if ( $meta[2] ) {
				printf( '<meta %s="%s" content="%s">' . "\n", esc_attr( $meta[0] ), esc_attr( $meta[1] ), esc_attr( $meta[2] ) );
			}
		}
	},
	5
);
// WordPress calls the body names, such as `page`, that the design may have given a layer.
add_filter(
	'body_class',
	function ( $classes ) {
		return array_diff( $classes, kalka_design()['classes'] );
	}
);
// Words stay as they were written: no other quotes, no pictures in place of smileys.
add_filter( 'run_wptexturize', '__return_false' );
add_filter( 'option_use_smilies', '__return_false' );

// A form drawn has nowhere to send to yet: give it an `action`, or put a form of a plugin in its place.
add_action(
	'wp_footer',
	function () {
		if ( kalka_design()['forms'] ) {
			echo "<script>addEventListener( 'submit', ( e ) => e.target.hasAttribute( 'action' ) || e.preventDefault() )</script>\n";
		}
	}
);

add_action(
	'enqueue_block_editor_assets',
	function () {
		wp_enqueue_script( 'kalka-blocks', get_theme_file_uri( 'blocks.js' ), array( 'wp-block-editor', 'wp-blocks', 'wp-components', 'wp-element' ), (string) filemtime( get_theme_file_path( 'blocks.js' ) ), true );
		wp_add_inline_script( 'kalka-blocks', 'window.kalkaBox = ' . wp_json_encode( array( kalka_design()['box'], kalka_design()['pages'][0]['class'] ) ), 'before' );
	}
);
// The editor shows a page without the box around it: its content is laid out as in that box.
add_filter(
	'block_editor_settings_all',
	function ( $settings, $context ) {
		$page = empty( $context->post ) ? null : kalka_page( $context->post->ID );
		if ( $page && $page['ground'] ) {
			$settings['styles'][] = array(
				'css'            => '.is-root-container{' . $page['ground'] . '}',
				'baseURL'        => get_theme_file_uri( 'assets/site.css' ),
				'__unstableType' => 'theme',
				'isGlobalStyles' => false,
			);
		}
		return $settings;
	},
	10,
	2
);
"##;

pub(super) const BLOCKS: &str = r##"/**
 * Blocks that keep a layer as it was drawn, where those of WordPress would change it. They are saved as the plain HTML
 * they stand for, so it stays on the site if the theme goes.
 */
;(({ blocks, blockEditor, components, element }) => {
  const { createElement: h, Fragment, RawHTML, useCallback } = element
  const { BlockControls, InnerBlocks, InspectorControls, MediaReplaceFlow, RichText, useBlockProps, useInnerBlocksProps } = blockEditor
  const { PanelBody, TextControl, TextareaControl } = components

  /** Attributes that say yes by being there. */
  const FLAGS = ['checked', 'disabled', 'hidden', 'inert', 'itemscope', 'open', 'popover', 'reversed']
  /** What must not work while a page is edited. */
  const still = (name) => /^(on.*|href|action|autofocus|autoplay|contenteditable|draggable|hidden|id|tabindex)$/.test(name)
  const escaped = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

  /** An element written as HTML: what opens it, its attributes, what is in it. */
  function read(html) {
    const [open, tag, rest] = /^\s*<([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/i.exec(html) || ['', 'span', '']
    // Under another name, for a cell of a table to be read out of one.
    const box = document.createElement('template')
    box.innerHTML = `<x-any${rest.replace(/\/$/, '')}></x-any>`
    const attributes = Object.fromEntries([...(box.content.firstChild?.attributes ?? [])].map((a) => [a.name, a.value]))
    const end = html.lastIndexOf('</')
    return { open, tag: tag.toLowerCase(), attributes, inside: end < open.length ? '' : html.slice(open.length, end) }
  }
  function written({ tag, attributes, inside }, isVoid) {
    const said = Object.entries(attributes).map(([name, value]) => (value === '' && FLAGS.includes(name) ? ` ${name}` : ` ${name}="${escaped(value)}"`))
    return `<${tag}${said.join('')}>${isVoid ? '' : `${inside}</${tag}>`}`
  }

  /** What an element of the editor needs to look as it does on the page. */
  function useLook(attributes) {
    const { class: className = '', ...others } = attributes
    const said = JSON.stringify(others)
    const ref = useCallback(
      (node) => {
        if (node) for (const [name, value] of Object.entries(JSON.parse(said))) if (!still(name)) node.setAttribute(name, value)
      },
      [said]
    )
    return useBlockProps({ className, ref })
  }

  /** The settings every one of them has. */
  function Settings({ tag, attributes, onChange, children }) {
    const field = (name, label) =>
      h(TextControl, {
        key: name,
        label,
        value: attributes[name] ?? '',
        onChange: (value) => {
          const { [name]: _, ...others } = attributes
          onChange(value ? { ...attributes, [name]: value } : others)
        },
        __nextHasNoMarginBottom: true,
        __next40pxDefaultSize: true
      })
    return h(
      InspectorControls,
      null,
      h(
        PanelBody,
        { title: 'Settings' },
        tag === 'a' && field('href', 'Link'),
        tag === 'img' && field('alt', 'Description of the picture'),
        children,
        field('class', 'CSS classes')
      )
    )
  }

  const register = (name, title, icon, more) =>
    blocks.registerBlockType(`kalka/${name}`, {
      apiVersion: 3,
      title,
      icon,
      category: 'design',
      supports: { className: false, customClassName: false, html: false, inserter: false },
      ...more
    })
  /** A block that is its own HTML, whole. */
  const whole = {
    attributes: { html: { type: 'string', source: 'raw', default: '' } },
    save: ({ attributes }) => h(RawHTML, null, attributes.html)
  }
  const label = ({ html }) => (html || '').replace(/<[^>]*>/g, '').trim() || undefined

  register('box', 'Page', 'admin-page', {
    edit() {
      const [box, className] = window.kalkaBox
      const inner = useInnerBlocksProps(useBlockProps({ className }))
      return h(box.tag, inner)
    },
    save: () => h(InnerBlocks.Content)
  })

  register('element', 'Element', 'screenoptions', {
    attributes: { tag: { type: 'string', default: 'div' }, attributes: { type: 'object', default: {} } },
    edit({ attributes: { tag, attributes }, setAttributes }) {
      const inner = useInnerBlocksProps(useLook(attributes), { renderAppender: false })
      return h(Fragment, null, h(Settings, { tag, attributes, onChange: (attributes) => setAttributes({ attributes }) }), h(tag, inner))
    },
    save({ attributes: { tag, attributes } }) {
      const said = Object.entries(attributes).map(([name, value]) => [name, FLAGS.includes(name) && value === '' ? true : value])
      return h(tag, Object.fromEntries(said), h(InnerBlocks.Content))
    }
  })

  register('text', 'Text', 'editor-textcolor', {
    ...whole,
    __experimentalLabel: label,
    edit({ attributes: { html }, setAttributes }) {
      const it = read(html)
      const change = (more) => setAttributes({ html: written({ ...it, ...more }) })
      const words = h(RichText, { ...useLook(it.attributes), tagName: it.tag, value: it.inside, preserveWhiteSpace: true, onChange: (inside) => change({ inside }) })
      return h(Fragment, null, h(Settings, { ...it, onChange: (attributes) => change({ attributes }) }), words)
    }
  })

  // Words beside other layers, in no element of their own.
  register('words', 'Words', 'editor-textcolor', {
    ...whole,
    __experimentalLabel: label,
    edit: ({ attributes: { html }, setAttributes }) =>
      h(RichText, { ...useBlockProps(), tagName: 'span', value: html, preserveWhiteSpace: true, onChange: (html) => setAttributes({ html }) })
  })

  register('image', 'Image', 'format-image', {
    ...whole,
    edit({ attributes: { html }, setAttributes }) {
      const it = read(html)
      const change = (attributes) => setAttributes({ html: written({ ...it, attributes }, true) })
      const choose = (media) => {
        const { srcset, sizes, ...others } = it.attributes
        change({ ...others, src: media.url, alt: media.alt || it.attributes.alt || '' })
      }
      return h(
        Fragment,
        null,
        h(BlockControls, null, h(MediaReplaceFlow, { mediaURL: it.attributes.src, allowedTypes: ['image'], accept: 'image/*', onSelect: choose, onSelectURL: (url) => choose({ url }) })),
        h(Settings, { ...it, onChange: change }),
        h('img', useLook(it.attributes))
      )
    }
  })

  // Drawings, fields and players, as they are.
  register('markup', 'Markup', 'html', {
    ...whole,
    edit: ({ attributes: { html }, setAttributes }) =>
      h(
        Fragment,
        null,
        h(InspectorControls, null, h(PanelBody, { title: 'HTML' }, h(TextareaControl, { value: html, rows: 12, onChange: (html) => setAttributes({ html }), __nextHasNoMarginBottom: true }))),
        h('div', { ...useBlockProps({ style: { display: 'contents' } }), dangerouslySetInnerHTML: { __html: html } })
      )
  })
})(window.wp)
"##;
