#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# site.sh <WordPress folder> <new folder> <port> [plugin folders…]: makes a site to try the plugin on, with the
# database `kalka_<port>` of the MariaDB of this computer (user and password `wp`), then serves it.
set -e
from=$1 to=$2 port=$3
shift 3
plugin=$(cd "$(dirname "$0")/../kalka" && pwd)
rm -rf "$to"
cp -r "$from" "$to"
mkdir -p "$to/wp-content/plugins"
for p in "$plugin" "$@"; do ln -sfn "$p" "$to/wp-content/plugins/$(basename "$p")"; done
mariadb -uwp -pwp -e "drop database if exists kalka_$port; create database kalka_$port character set utf8mb4"
cat > "$to/wp-config.php" <<PHP
<?php
define( 'DB_NAME', 'kalka_$port' ); define( 'DB_USER', 'wp' ); define( 'DB_PASSWORD', 'wp' ); define( 'DB_HOST', 'localhost:/run/mysqld/mysqld.sock' ); define( 'DB_CHARSET', 'utf8mb4' ); define( 'DB_COLLATE', '' );
foreach ( array( 'AUTH_KEY', 'SECURE_AUTH_KEY', 'LOGGED_IN_KEY', 'NONCE_KEY', 'AUTH_SALT', 'SECURE_AUTH_SALT', 'LOGGED_IN_SALT', 'NONCE_SALT' ) as \$k ) define( \$k, 'only for tests ' . \$k );
\$table_prefix = 'wp_';
define( 'WP_DEBUG', true ); define( 'WP_DEBUG_LOG', '$to/debug.log' ); define( 'WP_DEBUG_DISPLAY', false );
define( 'DISABLE_WP_CRON', true ); define( 'WP_HTTP_BLOCK_EXTERNAL', true ); define( 'AUTOMATIC_UPDATER_DISABLED', true );
define( 'WP_HOME', 'http://127.0.0.1:$port' ); define( 'WP_SITEURL', 'http://127.0.0.1:$port' );
defined( 'ABSPATH' ) || define( 'ABSPATH', __DIR__ . '/' );
require_once ABSPATH . 'wp-settings.php';
PHP
cat > "$to/router.php" <<'PHP'
<?php
$p = urldecode( parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH ) );
if ( '/' !== $p && is_file( __DIR__ . $p ) ) return false;
if ( preg_match( '~^(/.+?\.php)/~', $p, $m ) && is_file( __DIR__ . $m[1] ) ) $in = $m[1]; elseif ( '/' !== $p && is_file( __DIR__ . rtrim( $p, '/' ) . '/index.php' ) ) $in = rtrim( $p, '/' ) . '/index.php'; else $in = '/index.php';
$_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = $in;
$_SERVER['SCRIPT_FILENAME'] = __DIR__ . $in;
chdir( dirname( __DIR__ . $in ) );
require __DIR__ . $in;
PHP
cat > "$to/make.php" <<'PHP'
<?php
define( 'WP_INSTALLING', true );
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require __DIR__ . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/upgrade.php';
wp_install( 'Shoes', 'admin', 'admin@example.com', true, '', 'admin' );
update_option( 'woocommerce_coming_soon', 'yes' );
update_option( 'woocommerce_store_pages_only', 'yes' );
update_option( 'permalink_structure', '/%postname%/' );
PHP
cat > "$to/turn-on.php" <<'PHP'
<?php
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require __DIR__ . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
foreach ( array_keys( get_plugins() ) as $p ) {
	if ( preg_match( '~^(woocommerce|elementor|advanced-custom-fields|polylang|kalka)/~', $p ) ) {
		$e = activate_plugin( $p );
		if ( is_wp_error( $e ) ) echo $e->get_error_message(), "\n";
	}
}
flush_rewrite_rules();
echo get_bloginfo( 'version' ), ', ', wp_get_theme()->get( 'Name' ), ', ', implode( ' ', get_option( 'active_plugins' ) ), "\n";
PHP
php "$to/make.php" >/dev/null
php "$to/turn-on.php"
PHP_CLI_SERVER_WORKERS=6 nohup php -d upload_max_filesize=64M -d post_max_size=64M -S "127.0.0.1:$port" -t "$to" "$to/router.php" >"$to/server.log" 2>&1 &
