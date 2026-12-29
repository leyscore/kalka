<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Pages made with Elementor 4, for the trials.

use Elementor\Plugin;

function t( $type, $v ) {
	return array( '$$type' => $type, 'value' => $v );
}
function words( $v ) {
	return t( 'html-v3', array( 'content' => t( 'string', $v ), 'children' => array() ) );
}
function element( $id, $kind, $settings = array(), $props = null, $in = array() ) {
	$box = in_array( $kind, array( 'e-flexbox', 'e-div-block' ), true );
	$e   = array( 'id' => $id, 'elType' => $box ? $kind : 'widget' ) + ( $box ? array() : array( 'widgetType' => $kind ) ) + array( 'settings' => $settings, 'elements' => $in, 'styles' => array(), 'interactions' => array(), 'version' => '0.0' );
	if ( null !== $props ) {
		$s                               = "e-$id-0000001";
		$e['settings']['classes']        = t( 'classes', array_merge( $settings['classes']['value'] ?? array(), array( $s ) ) );
		$e['styles'][ $s ]               = array( 'id' => $s, 'type' => 'class', 'label' => 'local', 'variants' => array( array( 'meta' => array( 'breakpoint' => 'desktop', 'state' => null ), 'props' => $props, 'custom_css' => null ) ) );
	}
	return $e;
}
function made( $elements, $type = 'page' ) {
	$id = wp_insert_post( array( 'post_type' => $type, 'post_status' => 'publish', 'post_title' => 'Made with Elementor' ) );
	$d  = Plugin::$instance->documents->get( $id );
	$d->set_is_built_with_elementor( true );
	$d->save( array( 'elements' => $elements ) );
	return (string) $id;
}
