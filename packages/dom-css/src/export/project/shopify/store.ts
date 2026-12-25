import type { ExportHTMLFile } from '#dom-css/export/bundle'
import dedent from 'dedent'

/**
 * What a store needs beside the pages of a design. These are plain on purpose: they take the
 * type and the colors of the design from its own stylesheet.
 */

const PRODUCT = dedent`
  <div class="store">
    <div class="store-product">
      <div class="store-stack">
        {% for image in product.images %}
          {{ image | image_url: width: 1200 | image_tag: loading: 'lazy' }}
        {% endfor %}
      </div>
      <div class="store-stack">
        <h1>{{ product.title | escape }}</h1>
        {% assign variant = product.selected_or_first_available_variant %}
        <p>{{ variant.price | money }}</p>
        {% form 'product', product, class: 'store-stack' %}
          {% if product.has_only_default_variant %}
            <input type="hidden" name="id" value="{{ variant.id }}">
          {% else %}
            <label for="variant">{{ 'product.option' | t }}</label>
            <select id="variant" name="id">
              {% for option in product.variants %}
                <option value="{{ option.id }}"{% if option.id == variant.id %} selected{% endif %}{% unless option.available %} disabled{% endunless %}>{{ option.title | escape }}, {{ option.price | money }}</option>
              {% endfor %}
            </select>
          {% endif %}
          <label for="quantity">{{ 'product.quantity' | t }}</label>
          <input id="quantity" type="number" name="quantity" value="1" min="1">
          <button type="submit"{% unless variant.available %} disabled{% endunless %}>
            {% if variant.available %}{{ 'product.add' | t }}{% else %}{{ 'product.sold_out' | t }}{% endif %}
          </button>
          {{ form | payment_button }}
        {% endform %}
        <div>{{ product.description }}</div>
      </div>
    </div>
  </div>
`

const COLLECTION = dedent`
  <div class="store">
    <h1>{{ collection.title | escape }}</h1>
    <div>{{ collection.description }}</div>
    {% paginate collection.products by 24 %}
      <div class="store-grid">
        {% for product in collection.products %}
          {% render 'store-product-card', product: product %}
        {% else %}
          <p>{{ 'collection.empty' | t }}</p>
        {% endfor %}
      </div>
      {{ paginate | default_pagination }}
    {% endpaginate %}
  </div>
`

const PRODUCT_CARD = dedent`
  {% doc %}
    @param {product} product
  {% enddoc %}
  <a class="store-stack" href="{{ product.url }}">
    {% if product.featured_image %}
      {{ product.featured_image | image_url: width: 600 | image_tag: loading: 'lazy' }}
    {% endif %}
    <span>{{ product.title | escape }}</span>
    <span>{{ product.price | money }}</span>
  </a>
`

const COLLECTIONS = dedent`
  <div class="store">
    <h1>{{ page_title | escape }}</h1>
    <div class="store-grid">
      {% for collection in collections %}
        <a class="store-stack" href="{{ collection.url }}">
          {% if collection.featured_image %}
            {{ collection.featured_image | image_url: width: 600 | image_tag: loading: 'lazy' }}
          {% endif %}
          <span>{{ collection.title | escape }}</span>
        </a>
      {% endfor %}
    </div>
  </div>
`

const CART = dedent`
  <div class="store">
    <h1>{{ 'cart.title' | t }}</h1>
    {% if cart.item_count > 0 %}
      <form class="store-stack" action="{{ routes.cart_url }}" method="post">
        {% for item in cart.items %}
          <div class="store-line">
            {% if item.image %}
              {{ item.image | image_url: width: 200 | image_tag: width: 100, height: nil }}
            {% endif %}
            <a href="{{ item.url }}">{{ item.title | escape }}</a>
            <input type="number" name="updates[]" value="{{ item.quantity }}" min="0" aria-label="{{ 'product.quantity' | t }}">
            <a href="{{ item.url_to_remove }}">{{ 'cart.remove' | t }}</a>
            <span>{{ item.final_line_price | money }}</span>
          </div>
        {% endfor %}
        <p>{{ 'cart.total' | t }} {{ cart.total_price | money_with_currency }}</p>
        <p>
          <button type="submit" name="update">{{ 'cart.update' | t }}</button>
          <button type="submit" name="checkout">{{ 'cart.checkout' | t }}</button>
        </p>
      </form>
    {% else %}
      <p>{{ 'cart.empty' | t }}</p>
      <p><a href="{{ routes.all_products_collection_url }}">{{ 'cart.continue' | t }}</a></p>
    {% endif %}
  </div>
`

const PAGE = dedent`
  <div class="store">
    <h1>{{ page.title | escape }}</h1>
    <div>{{ page.content }}</div>
  </div>
`

const BLOG = dedent`
  <div class="store">
    <h1>{{ blog.title | escape }}</h1>
    {% paginate blog.articles by 12 %}
      <div class="store-grid">
        {% for article in blog.articles %}
          <a class="store-stack" href="{{ article.url }}">
            {% if article.image %}
              {{ article.image | image_url: width: 600 | image_tag: loading: 'lazy' }}
            {% endif %}
            <span>{{ article.title | escape }}</span>
            {{ article.published_at | time_tag: format: 'date' }}
          </a>
        {% endfor %}
      </div>
      {{ paginate | default_pagination }}
    {% endpaginate %}
  </div>
`

const ARTICLE = dedent`
  <article class="store">
    <h1>{{ article.title | escape }}</h1>
    <p>{{ article.published_at | time_tag: format: 'date' }}</p>
    {% if article.image %}
      {{ article.image | image_url: width: 1600 | image_tag }}
    {% endif %}
    <div>{{ article.content }}</div>
  </article>
`

const SEARCH = dedent`
  <div class="store">
    <h1>{{ 'search.title' | t }}</h1>
    <form action="{{ routes.search_url }}" method="get" role="search">
      <input type="search" name="q" value="{{ search.terms | escape }}" aria-label="{{ 'search.title' | t }}">
      <button type="submit">{{ 'search.title' | t }}</button>
    </form>
    {% if search.performed %}
      {% paginate search.results by 24 %}
        <div class="store-grid">
          {% for item in search.results %}
            {% if item.object_type == 'product' %}
              {% render 'store-product-card', product: item %}
            {% else %}
              <a href="{{ item.url }}">{{ item.title | escape }}</a>
            {% endif %}
          {% else %}
            <p>{{ 'search.empty' | t }}</p>
          {% endfor %}
        </div>
        {{ paginate | default_pagination }}
      {% endpaginate %}
    {% endif %}
  </div>
`

const NOT_FOUND = dedent`
  <div class="store">
    <h1>{{ 'not_found.title' | t }}</h1>
    <p><a href="{{ routes.root_url }}">{{ 'not_found.home' | t }}</a></p>
  </div>
`

const CSS = dedent`
  .store {
    box-sizing: border-box;
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: 64px 24px;
  }

  .store img {
    max-width: 100%;
    height: auto;
  }

  .store-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 32px 24px;
    margin: 32px 0;
  }

  .store-product {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 48px;
  }

  .store-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .store-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
  }
`

const WORDS = {
  product: { option: 'Option', quantity: 'Quantity', add: 'Add to cart', sold_out: 'Sold out' },
  collection: { empty: 'No products yet.' },
  cart: {
    title: 'Cart',
    remove: 'Remove',
    total: 'Total',
    update: 'Update',
    checkout: 'Check out',
    empty: 'Your cart is empty.',
    continue: 'Continue shopping'
  },
  search: { title: 'Search', empty: 'Nothing found.' },
  not_found: { title: 'Page not found', home: 'Back to the home page' }
}

const FILES: Record<string, string> = {
  'templates/404.liquid': NOT_FOUND,
  'templates/article.liquid': ARTICLE,
  'templates/blog.liquid': BLOG,
  'templates/cart.liquid': CART,
  'templates/collection.liquid': COLLECTION,
  'templates/list-collections.liquid': COLLECTIONS,
  'templates/page.liquid': PAGE,
  'templates/product.liquid': PRODUCT,
  'templates/search.liquid': SEARCH,
  'snippets/store-product-card.liquid': PRODUCT_CARD,
  'assets/store.css': CSS,
  'locales/en.default.json': JSON.stringify(WORDS, null, 2)
}

export const STORE_FILES: ExportHTMLFile[] = Object.entries(FILES).map(([path, content]) => ({
  path,
  content: `${content}\n`
}))
