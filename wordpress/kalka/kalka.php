<?php
/**
 * Plugin Name:       Kalka
 * Description:       Connects your site to Kalka: your pages, texts and products in your designs. What you change there waits here until you publish it, and can be undone.
 * Version:           0.1.1
 * Requires at least: 6.5
 * Requires PHP:      7.4
 * Author:            Kalka
 * License:           MPL-2.0
 * License URI:       https://mozilla.org/MPL/2.0/
 * Text Domain:       kalka
 * Domain Path:       /languages
 *
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
 * distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

defined( 'ABSPATH' ) || exit;

define( 'KALKA_VERSION', '0.1.1' );
define( 'KALKA_FILE', __FILE__ );
define( 'KALKA_API', 'kalka/v1' );

require __DIR__ . '/includes/keys.php';
require __DIR__ . '/includes/sign-in.php';
require __DIR__ . '/includes/style.php';
require __DIR__ . '/includes/blocks.php';
require __DIR__ . '/includes/content.php';
require __DIR__ . '/includes/own.php';
require __DIR__ . '/includes/variants.php';
require __DIR__ . '/includes/elementor.php';
require __DIR__ . '/includes/changes.php';
require __DIR__ . '/includes/preview.php';
require __DIR__ . '/includes/tools.php';
require __DIR__ . '/includes/mcp.php';
require __DIR__ . '/includes/admin.php';

register_activation_hook( __FILE__, 'Kalka\\Changes\\make_table' );

add_action( 'init', static function () {
	// One file for all who speak a language: that of France serves Canada too.
	$all  = array( 'de' => 'de_DE', 'es' => 'es_ES', 'fr' => 'fr_FR', 'it' => 'it_IT', 'ja' => 'ja', 'pl' => 'pl_PL', 'ru' => 'ru_RU', 'zh' => 'zh_CN' );
	$load = static function () use ( $all ) {
		$locale = determine_locale();
		$file   = $all[ strtok( $locale, '_' ) ] ?? '';
		if ( '' !== $file ) {
			// WordPress takes the .l10n.php beside this name.
			load_textdomain( 'kalka', __DIR__ . "/languages/kalka-$file.mo", $locale );
		}
	};
	$load();
	add_action( 'change_locale', $load );
}, 0 );
