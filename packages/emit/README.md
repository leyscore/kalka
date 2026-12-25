# @kalka/emit

The code Kalka exports is written here. An exporter makes a tree of ESTree nodes, for JavaScript, TypeScript or JSX, and [esrap](https://github.com/sveltejs/esrap) prints it, so no code is put together from strings.

```ts
import { jsx } from '@kalka/emit'

const card = jsx.element(
  'Card',
  [jsx.attribute('label', jsx.stringValue('Salt & pepper'))],
  [jsx.text('Hello')],
  0,
  true
)
jsx.printJSX(card) // <Card label={"Salt & pepper"}>Hello</Card>
```

`jsx.stringValue` and `jsx.text` write a value as plain JSX when JSX would read the same value back, and as a string in braces otherwise, as here for `&`. `jsx.printModule` prints a whole file. `Switch.Root` gives a tag with a dot, and `jsx.spread` passes an object on as attributes.

`es` reads a piece of TypeScript, puts nodes where it says `$name`, and prints it:

```ts
import { es } from '@kalka/emit'

const file = es.fill(es.parseModule("export const label = '$label'"), {
  $label: es.string('Pay now')
})
es.printModule(file) // export const label = 'Pay now';
```

`vue` writes templates and single-file components. Text is escaped as HTML, and a `{` in it too, or Vue would take `{{` for code:

```ts
import { es, vue } from '@kalka/emit'

const toggle = vue.element('SwitchRoot', [
  vue.model(es.identifier('sound')),
  vue.attribute('class', 'toggle')
])
vue.printTemplate(toggle) // <SwitchRoot v-model="sound" class="toggle" />
```

`liquid` writes Shopify's `.liquid` files. Words are never read as Liquid, and what its tags cannot quote has to be captured first (`isQuotable`):

```ts
import { liquid } from '@kalka/emit'

const title = liquid.output(liquid.variable('title'), { name: 'escape' })
liquid.printFile({ template: [liquid.element('b', [], [title])] }) // <b>{{ title | escape }}</b>
```

`astro` writes `.astro` files: a script between `---` fences and a template, where words are never read as code:

```ts
import { astro, es } from '@kalka/emit'

astro.printComponent({
  script: es.parseModule('const { label } = Astro.props'),
  template: [astro.element('b', [], [astro.expression(es.identifier('label'))])]
})
```
