<?php
/**
 * The document around a page. It is WordPress's own but for what the design gives the body, and
 * for the page being right in it.
 */

defined( 'ABSPATH' ) || exit;

// Blocks add their styles and scripts to the head, so they come first.
$kalka_html = kalka_page_html();
?><!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
	<meta charset="<?php bloginfo( 'charset' ); ?>">
	<?php wp_head(); ?>
</head>
<body <?php body_class(); ?><?php echo kalka_printed_attributes( kalka_attributes( 'body' ), array( 'class' ) ); ?>>
<?php wp_body_open(); ?>
<?php echo $kalka_html; ?>
<?php wp_footer(); ?>
</body>
</html>
