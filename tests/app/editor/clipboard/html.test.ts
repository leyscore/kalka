import { expect, test } from 'bun:test'

import { isDesignClipboardHTML } from '@/app/editor/clipboard/html'

test.each([
  '<!--(kalka)AA(/kalka)-->',
  '<b>x</b><!--(figma)AA(/figma)-->',
  '<i data-buffer="&lt;!--(figma)AA(/figma)--&gt;">'
])('has layers: %s', (html) => expect(isDesignClipboardHTML(html)).toBe(true))

test.each([
  '',
  '<p>(figma)AA(/figma)</p>',
  '<!--(kalka)cut short',
  '(/kalka)--><!--(kalka)',
  '<!--(kalka)AA(/figma)-->'
])('has none: %s', (html) => expect(isDesignClipboardHTML(html)).toBe(false))
