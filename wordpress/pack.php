<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// php wordpress/pack.php [where.zip]: puts the words of words.txt in the plugin, says those that lack, and makes the
// zip one installs.

const LANGUAGES = array( 'de_DE', 'es_ES', 'fr_FR', 'it_IT', 'ja', 'pl_PL', 'ru_RU', 'zh_CN' );
$in    = __DIR__ . '/kalka';
$words = array();
foreach ( file( __DIR__ . '/words.txt', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES ) as $line ) {
	if ( '#' === $line[0] ) {
		continue;
	}
	$all = explode( ' | ', $line );
	preg_match_all( '/%(\d\$)?s/', $all[0], $holes );
	sort( $holes[0] );
	foreach ( $all as $one ) {
		preg_match_all( '/%(\d\$)?s/', $one, $h );
		sort( $h[0] );
		if ( count( LANGUAGES ) + 1 !== count( $all ) || $h[0] !== $holes[0] || isset( $words[ $all[0] ] ) ) {
			exit( "This line of words.txt is wrong: $line\n" );
		}
	}
	$words[ array_shift( $all ) ] = $all;
}
$files = array();
foreach ( new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $in, FilesystemIterator::SKIP_DOTS ) ) as $f ) {
	$files[] = substr( $f->getPathname(), strlen( $in ) + 1 );
}
$used = array( 1 => '' );
foreach ( $files as $f ) {
	if ( preg_match( '/\.php$/', $f ) && 0 !== strpos( $f, 'languages/' ) ) {
		preg_match_all( "/__\( '((?:[^'\\\\]|\\\\.)*)', 'kalka' \)/", file_get_contents( "$in/$f" ), $m );
		foreach ( $m[1] as $w ) {
			$used[ stripslashes( $w ) ] = true;
		}
	}
}
preg_match( '/Description:\s+(.+)/', file_get_contents( "$in/kalka.php" ), $m );
$used[ $m[1] ] = true;
unset( $used[1] );
foreach ( array( 'Not in words.txt' => array_diff_key( $used, $words ), 'Not in the plugin any more' => array_diff_key( $words, $used ) ) as $what => $those ) {
	if ( $those ) {
		exit( "$what: " . implode( "\n", array_keys( $those ) ) . "\n" );
	}
}
foreach ( LANGUAGES as $i => $name ) {
	$mine = array_map( static function ( $all ) use ( $i ) {
		return $all[ $i ];
	}, $words );
	file_put_contents( "$in/languages/kalka-$name.l10n.php", "<?php\n// Made by wordpress/pack.php from words.txt.\nreturn " . var_export( array( 'domain' => 'kalka', 'language' => $name, 'messages' => $mine ), true ) . ";\n" );
}
if ( isset( $argv[1] ) ) {
	copy( dirname( __DIR__ ) . '/LICENSE', "$in/LICENSE" ) || exit( "No licence to put in.\n" );
	$to = $argv[1];
	@unlink( $to );
	$z = new ZipArchive();
	$z->open( $to, ZipArchive::CREATE );
	foreach ( new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $in, FilesystemIterator::SKIP_DOTS ) ) as $f ) {
		$z->addFile( $f->getPathname(), 'kalka/' . substr( $f->getPathname(), strlen( $in ) + 1 ) );
	}
	$z->close();
	unlink( "$in/LICENSE" );
	echo $to, ': ', filesize( $to ), " bytes\n";
}
