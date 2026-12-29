<?php
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// A site that adds fields of all kinds to its pages: fields.php and key.php put this file in it.

add_action( 'init', function () {
	register_post_meta( 'page', 'motto', array( 'type' => 'string', 'single' => true, 'show_in_rest' => true ) );
	register_post_type( 'secret', array( 'public' => false, 'capability_type' => 'secret' ) );
} );
add_action( 'acf/include_fields', function () {
	$f = function ( $key, $type, $more = array() ) {
		return array( 'key' => "field_$key", 'name' => $key, 'label' => ucfirst( $key ), 'type' => $type ) + $more;
	};
	acf_add_local_field_group( array( 'key' => 'group_all', 'title' => 'All', 'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'page' ) ) ), 'fields' => array(
		$f( 'line', 'text', array( 'maxlength' => 20, 'allow_in_bindings' => 1 ) ),
		$f( 'body', 'wysiwyg' ),
		$f( 'size', 'number', array( 'min' => 2, 'max' => 9 ) ),
		$f( 'cover', 'image', array( 'return_format' => 'url', 'allow_in_bindings' => 1 ) ),
		$f( 'kind', 'select', array( 'choices' => array( 'a' => 'Alpha', 'b' => 'Beta' ), 'allow_null' => 1 ) ),
		$f( 'kinds', 'checkbox', array( 'choices' => array( 'a' => 'Alpha', 'b' => 'Beta', '3' => 'Three' ) ) ),
		$f( 'day', 'date_picker', array( 'return_format' => 'd/m/Y', 'allow_in_bindings' => 1 ) ),
		$f( 'when', 'date_time_picker' ),
		$f( 'paint', 'color_picker' ),
		$f( 'more', 'link', array( 'return_format' => 'array' ) ),
		$f( 'near', 'relationship', array( 'post_type' => array( 'post' ), 'max' => 2 ) ),
		$f( 'best', 'post_object', array( 'post_type' => array( 'post' ), 'required' => 1 ) ),
		$f( 'fixed', 'text', array( 'readonly' => 1 ) ),
		$f( 'word', 'password' ),
		$f( 'place', 'file' ),
		$f( 'who', 'user' ),
		$f( 'tab', 'tab' ),
		$f( 'card', 'group', array( 'sub_fields' => array( $f( 'top', 'text' ), $f( 'low', 'text' ), $f( 'face', 'image' ) ) ) ),
	) ) );
} );
