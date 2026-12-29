// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pages a store needs that no one drew: products, collections, the cart, the search. They are plain, in the
//! fonts and colours of the design.
use crate::File;
use crate::site::{Site, file};

const CSS: &str = "/* The pages of the store that were not drawn. */
.store {
  max-width: 1200px;
  margin: 0 auto;
  padding: 48px 24px;
  display: grid;
  gap: 24px;
}
.store h1 {
  font-size: 32px;
  line-height: 1.2;
}
.store-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 24px;
}
.store-item,
.store-form {
  display: grid;
  gap: 8px;
  align-content: start;
}
.store img {
  width: 100%;
  height: auto;
}
.store-product {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 32px;
}
.store input,
.store select {
  border: 1px solid;
  padding: 10px 12px;
}
.store button {
  border: 1px solid;
  padding: 12px 20px;
  text-align: center;
  cursor: pointer;
}
.store button:disabled {
  opacity: 0.5;
  cursor: default;
}
.store-line {
  display: grid;
  grid-template-columns: 80px 1fr auto;
  gap: 16px;
  align-items: center;
}
";
const ITEM: &str = "{% doc %}
  @param {product} product
{% enddoc %}
<a class=\"store-item\" href=\"{{ product.url }}\">
  {%- if product.featured_image -%}
    {{ product.featured_image | image_url: width: 600 | image_tag: loading: 'lazy' }}
  {%- endif -%}
  <span>{{ product.title | escape }}</span>
  <span>{{ product.price | money }}</span>
</a>
";
const PAGES: &[(&str, &str)] = &[
    ("product", "<div class=\"store\">
  <div class=\"store-product\">
    <div class=\"store-item\">
      {%- for media in product.media -%}
        {{ media | media_tag }}
      {%- endfor -%}
    </div>
    <div class=\"store-form\">
      <h1>{{ product.title | escape }}</h1>
      <p>{{ product.selected_or_first_available_variant.price | money }}</p>
      {%- form 'product', product, class: 'store-form' -%}
        {%- if product.has_only_default_variant -%}
          <input type=\"hidden\" name=\"id\" value=\"{{ product.selected_or_first_available_variant.id }}\">
        {%- else -%}
          <label for=\"variant\">{{ 'product.choice' | t }}</label>
          <select id=\"variant\" name=\"id\">
            {%- for variant in product.variants -%}
              <option value=\"{{ variant.id }}\"{% if variant == product.selected_or_first_available_variant %} selected{% endif %}{% unless variant.available %} disabled{% endunless %}>{{ variant.title | escape }}, {{ variant.price | money }}</option>
            {%- endfor -%}
          </select>
        {%- endif -%}
        <label for=\"quantity\">{{ 'product.quantity' | t }}</label>
        <input id=\"quantity\" type=\"number\" name=\"quantity\" min=\"1\" value=\"1\">
        <button type=\"submit\"{% unless product.available %} disabled{% endunless %}>
          {%- if product.available -%}{{ 'product.add' | t }}{%- else -%}{{ 'product.sold_out' | t }}{%- endif -%}
        </button>
        {{ form | payment_button }}
      {%- endform -%}
      <div>{{ product.description }}</div>
    </div>
  </div>
</div>
"),
    ("collection", "<div class=\"store\">
  <h1>{{ collection.title | escape }}</h1>
  <div>{{ collection.description }}</div>
  {%- paginate collection.products by 24 -%}
    <div class=\"store-grid\">
      {%- for product in collection.products -%}
        {% render 'store-item', product: product %}
      {%- else -%}
        <p>{{ 'collection.empty' | t }}</p>
      {%- endfor -%}
    </div>
    {{ paginate | default_pagination }}
  {%- endpaginate -%}
</div>
"),
    ("list-collections", "<div class=\"store\">
  <h1>{{ page_title | escape }}</h1>
  <div class=\"store-grid\">
    {%- for collection in collections -%}
      <a class=\"store-item\" href=\"{{ collection.url }}\">
        {%- if collection.featured_image -%}
          {{ collection.featured_image | image_url: width: 600 | image_tag: loading: 'lazy' }}
        {%- endif -%}
        <span>{{ collection.title | escape }}</span>
      </a>
    {%- endfor -%}
  </div>
</div>
"),
    ("cart", "<div class=\"store\">
  <h1>{{ 'cart.title' | t }}</h1>
  {%- if cart.item_count > 0 -%}
    <form class=\"store-form\" action=\"{{ routes.cart_url }}\" method=\"post\">
      {%- for item in cart.items -%}
        <div class=\"store-line\">
          {%- if item.image -%}
            {{ item.image | image_url: width: 160 | image_tag: loading: 'lazy' }}
          {%- else -%}
            <span></span>
          {%- endif -%}
          <div class=\"store-form\">
            <a href=\"{{ item.url }}\">{{ item.title | escape }}</a>
            <input type=\"number\" name=\"updates[]\" min=\"0\" value=\"{{ item.quantity }}\" aria-label=\"{{ 'product.quantity' | t }}\">
            <a href=\"{{ item.url_to_remove }}\">{{ 'cart.remove' | t }}</a>
          </div>
          <span>{{ item.final_line_price | money }}</span>
        </div>
      {%- endfor -%}
      <p>{{ 'cart.total' | t }} {{ cart.total_price | money_with_currency }}</p>
      <button type=\"submit\" name=\"update\">{{ 'cart.update' | t }}</button>
      <button type=\"submit\" name=\"checkout\">{{ 'cart.checkout' | t }}</button>
    </form>
  {%- else -%}
    <p>{{ 'cart.empty' | t }}</p>
    <a href=\"{{ routes.all_products_collection_url }}\">{{ 'cart.continue' | t }}</a>
  {%- endif -%}
</div>
"),
    ("search", "<div class=\"store\">
  <h1>{{ 'search.title' | t }}</h1>
  <form class=\"store-form\" action=\"{{ routes.search_url }}\" role=\"search\">
    <input type=\"search\" name=\"q\" value=\"{{ search.terms | escape }}\" aria-label=\"{{ 'search.title' | t }}\">
    <button type=\"submit\">{{ 'search.title' | t }}</button>
  </form>
  {%- if search.performed -%}
    {%- paginate search.results by 24 -%}
      <div class=\"store-grid\">
        {%- for item in search.results -%}
          {%- if item.object_type == 'product' -%}
            {% render 'store-item', product: item %}
          {%- else -%}
            <a class=\"store-item\" href=\"{{ item.url }}\">{{ item.title | escape }}</a>
          {%- endif -%}
        {%- else -%}
          <p>{{ 'search.empty' | t }}</p>
        {%- endfor -%}
      </div>
      {{ paginate | default_pagination }}
    {%- endpaginate -%}
  {%- endif -%}
</div>
"),
    ("page", "<div class=\"store\">
  <h1>{{ page.title | escape }}</h1>
  <div>{{ page.content }}</div>
</div>
"),
    ("blog", "<div class=\"store\">
  <h1>{{ blog.title | escape }}</h1>
  {%- paginate blog.articles by 12 -%}
    <div class=\"store-grid\">
      {%- for article in blog.articles -%}
        <a class=\"store-item\" href=\"{{ article.url }}\">
          {%- if article.image -%}
            {{ article.image | image_url: width: 600 | image_tag: loading: 'lazy' }}
          {%- endif -%}
          <span>{{ article.title | escape }}</span>
        </a>
      {%- endfor -%}
    </div>
    {{ paginate | default_pagination }}
  {%- endpaginate -%}
</div>
"),
    ("article", "<article class=\"store\">
  <h1>{{ article.title | escape }}</h1>
  {{ article.published_at | time_tag: format: 'date' }}
  <div>{{ article.content }}</div>
</article>
"),
    ("404", "<div class=\"store\">
  <h1>{{ 'not_found.title' | t }}</h1>
  <a href=\"{{ routes.root_url }}\">{{ 'not_found.home' | t }}</a>
</div>
"),
];
const WORDS: &str = r#"{
  "product": { "choice": "Option", "quantity": "Quantity", "add": "Add to cart", "sold_out": "Sold out" },
  "collection": { "empty": "There are no products here yet." },
  "cart": {
    "title": "Cart",
    "remove": "Remove",
    "total": "Total:",
    "update": "Update",
    "checkout": "Check out",
    "empty": "Your cart is empty.",
    "continue": "See all products"
  },
  "search": { "title": "Search", "empty": "Nothing found." },
  "not_found": { "title": "There is no page here", "home": "Go to the home page" }
}
"#;
/// The same for a store in French.
const FRENCH: &str = r#"{
  "product": { "choice": "Option", "quantity": "Quantité", "add": "Ajouter au panier", "sold_out": "Épuisé" },
  "collection": { "empty": "Il n’y a pas encore de produits ici." },
  "cart": {
    "title": "Panier",
    "remove": "Retirer",
    "total": "Total :",
    "update": "Mettre à jour",
    "checkout": "Payer",
    "empty": "Votre panier est vide.",
    "continue": "Voir tous les produits"
  },
  "search": { "title": "Rechercher", "empty": "Rien trouvé." },
  "not_found": { "title": "Il n’y a pas de page ici", "home": "Aller à l’accueil" }
}
"#;

pub(super) fn files(s: &Site) -> Vec<File> {
    let mut out: Vec<File> = PAGES.iter().filter(|p| p.0 != "404" || !s.pages.iter().any(|p| p.route == "404")).map(|(name, text)| file(format!("templates/{name}.liquid"), *text)).collect();
    out.push(file("snippets/store-item.liquid", ITEM));
    out.push(file("assets/store.css", CSS));
    out.push(file("locales/en.default.json", WORDS));
    out.push(file("locales/fr.json", FRENCH));
    out
}
