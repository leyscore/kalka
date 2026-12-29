<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// The site keeps everything that was published; what waited and who was connected go with the plugin.
defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

function kalka_forget_site() {
	global $wpdb;
	$wpdb->query( "DROP TABLE IF EXISTS {$wpdb->prefix}kalka_changes" ); // phpcs:ignore WordPress.DB
	delete_option( 'kalka_table' );
	delete_option( 'kalka_hidden' );
}
if ( is_multisite() ) {
	foreach ( get_sites( array( 'fields' => 'ids', 'number' => 0 ) ) as $kalka_site ) {
		switch_to_blog( $kalka_site );
		kalka_forget_site();
		restore_current_blog();
	}
} else {
	kalka_forget_site();
}
delete_metadata( 'user', 0, 'kalka_keys', '', true );
