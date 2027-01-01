=== Kalka ===
Contributors: kalka
Tags: design, visual editor, website builder, woocommerce, mcp
Requires at least: 6.5
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.1.1
License: MPL-2.0
License URI: https://mozilla.org/MPL/2.0/

Edit your pages, texts and products from Kalka, the design app. Your changes wait on your site until you publish them, and can be undone.

== Description ==

This plugin connects your site to [Kalka](https://kalka.design), an open source design app for Mac, Windows and Linux. You open a page of your site in Kalka, change it by hand or with an AI agent, and send it back.

**What you can change**

* Pages, articles and the templates of a block theme: their texts, pictures, links, order and looks.
* WooCommerce products: names, prices, stock, pictures and variants.
* Pages made with Elementor 4, in its atomic format.
* Fields made with Advanced Custom Fields, and contents translated with Polylang.

**What keeps you safe**

* A change waits. Your visitors see nothing of it until you publish it, from Kalka or from the Kalka page of WordPress.
* A private link shows your real site with what waits. It works for a day.
* What was published can be undone. What someone else changed meanwhile is never replaced without asking.
* An app signs in on a page of your own site, with your account and its rights. It never sees your password, and you can disconnect it at any time.
* An administrator chooses which types of content show in Kalka.

**Good to know**

Looks that WordPress has no setting for, such as another size of text on phones, are kept in the page and printed by this plugin: they need it to stay active.

== Installation ==

1. In WordPress, open Plugins, Add New, look for Kalka, install it and activate it.
2. In Kalka, connect a WordPress site and give the address of yours.
3. Your browser opens a page of your site. Sign in if it asks you to, then accept.

== Frequently Asked Questions ==

= Does the plugin send anything out of my site? =

No. It contacts no server, collects no statistics and loads nothing from elsewhere. It only answers the apps that you connect, and they read and prepare what your own account may read and change.

What an app then does with what it reads depends on that app. For Kalka, see [its site](https://kalka.design).

= Do I need Kalka? =

Kalka is what it is made for. The plugin speaks MCP, an open protocol, so other apps that speak it and can sign in with OAuth can connect too. From WordPress 6.9 on, its tools are also in the Abilities API.

= Who can connect an app? =

Whoever may write articles on your site. The app has the rights of that account and no more: someone who cannot publish in WordPress cannot publish from Kalka either.

= What happens when I remove the plugin? =

What you published stays. What was waiting, the history of the changes and the connected apps are deleted.

= Does it work with my page builder? =

It works with the blocks of WordPress, the classic editor and Elementor 4. The older format of Elementor is shown but not changed.

= Does it need HTTPS? =

Your site should have it, as for any page where you sign in.

== Screenshots ==

1. What was changed in Kalka waits here until you publish it.
2. See what changes, word for word, before it is online.
3. Choose which types of content show in Kalka.
4. An app signs in on your own site, with your account.

== Changelog ==

= 0.1.1 =
* A field can be shown in a list of contents placed on a page.

= 0.1.0 =
* First version.

== Credits ==

The fonts Geist and Bricolage Grotesque are under the SIL Open Font License 1.1. Their licences are beside them, in `assets`.
