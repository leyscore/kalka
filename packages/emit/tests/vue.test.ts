import { describe, expect, test } from 'bun:test'

import { es, vue } from '#emit/index'
import { createSSRApp } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

/** The HTML Vue itself makes of a printed template. */
function html(root: vue.VueNode, data: Record<string, unknown> = {}): Promise<string> {
  return renderToString(createSSRApp({ template: vue.printTemplate(root), data: () => data }))
}

const escaped = (value: string) =>
  value.replace(/[&<>]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign] ?? sign)

const name = vue.interpolation(es.identifier('name'))

describe('text in a template', () => {
  test.each(['{{ secret }}', 'if (a) { b }', '<i>no</i>', 'R&amp;D', 'R&D'])(
    'reads %p as it was written',
    async (value) => {
      const label = vue.element('label', [], [vue.text(value)])
      expect(await html(label, { secret: 'leaked' })).toBe(`<label>${escaped(value)}</label>`)
    }
  )

  test('stays apart from the expressions beside it', async () => {
    const label = vue.element('label', [], [vue.text('For {name}: '), name])
    expect(vue.printTemplate(label)).toBe('<label>For &#123;name}: {{ name }}</label>')
    expect(await html(label, { name: '<b>Lea</b>' })).toBe(
      '<label>For {name}: &lt;b&gt;Lea&lt;/b&gt;</label>'
    )
  })

  test('gets no space from the elements around it', async () => {
    const bold = vue.element('b', [], [vue.text('now')])
    const root = vue.element(
      'div',
      [],
      [vue.element('p', [], [vue.text('Go '), bold, vue.text('!')])]
    )
    expect(vue.printTemplate(root)).toBe('<div>\n  <p>Go <b>now</b>!</p>\n</div>')
    expect(await html(root)).toBe('<div><p>Go <b>now</b>!</p></div>')
  })

  test('refuses an expression that would end its own braces', () => {
    const ending = vue.interpolation(es.string('a }} b'))
    expect(() => vue.printTemplate(vue.element('p', [], [ending]))).toThrow('}}')
  })
})

describe('attributes in a template', () => {
  test('hold what they were given, quotes and entities included', async () => {
    const field = vue.element('i', [vue.attribute('title', '"R&amp;D"')])
    expect(await html(field)).toBe('<i title="&quot;R&amp;amp;D&quot;"></i>')
  })

  test('are bound to expressions, strings with quotes among them', async () => {
    const field = vue.element('i', [
      vue.bound('data-size', es.identifier('size')),
      vue.bound('title', es.string('the "big" one'))
    ])
    expect(vue.printTemplate(field)).toBe(
      '<i :data-size="size" :title="\'the &quot;big&quot; one\'" />'
    )
    expect(await html(field, { size: 4 })).toBe(
      '<i data-size="4" title="the &quot;big&quot; one"></i>'
    )
  })

  test('are the directives Vue has for models and conditions', () => {
    const picker = vue.element('Picker', [
      vue.model(es.identifier('color')),
      vue.model(es.identifier('shown'), 'open'),
      vue.renderIf(es.parseExpression('shown || color === "red" && ready'))
    ])
    const condition = 'shown || color === &quot;red&quot; &amp;&amp; ready'
    expect(vue.printTemplate(picker)).toBe(
      `<Picker v-model="color" v-model:open="shown" v-if="${condition}" />`
    )
  })
})

describe('a component file', () => {
  const script = es.parseModule("import { Tab } from './tab'")

  test('has its script, then its template indented, then its style', () => {
    const template = vue.element('Tab', [], [vue.element('i', [], [vue.text('One')])])
    expect(vue.printComponent({ script, template, style: 'i { color: red; }' }))
      .toBe(`<script setup lang="ts">
import { Tab } from './tab';
</script>

<template>
  <Tab>
    <i>One</i>
  </Tab>
</template>

<style scoped>
i { color: red; }
</style>
`)
    const { descriptor } = parse(vue.printComponent({ script, template }))
    expect(descriptor.styles).toBeEmpty()
  })

  test('is not cut short by a closing tag in a string or a style', () => {
    const quoting = es.fill(es.parseModule('const tags = $tags'), {
      $tags: es.string('</script></Style>')
    })
    const style = 'i::before { content: "</style>"; }'
    const file = vue.printComponent({ script: quoting, template: vue.element('i'), style })
    const { descriptor, errors } = parse(file)
    expect(errors).toBeEmpty()
    expect(descriptor.scriptSetup?.content).toContain(String.raw`<\/script><\/Style>`)
    expect(descriptor.template?.content.trim()).toBe('<i />')
    expect(descriptor.styles.map(({ content }) => content.trim())).toEqual([
      style.replace('</', String.raw`<\/`)
    ])
  })
})
