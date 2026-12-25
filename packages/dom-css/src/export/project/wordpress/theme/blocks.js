/**
 * Blocks for the parts of the design that those of WordPress cannot draw as they are: a link that
 * looks like a button, a box with styles of its own, an image without a frame around it. Each is
 * saved as plain HTML, so what they hold stays on the site if the theme goes.
 */
;(function ({ blocks, blockEditor, components, element }) {
  const { createElement: el, Fragment, RawHTML } = element
  const {
    BlockControls,
    InspectorControls,
    MediaReplaceFlow,
    RichText,
    useBlockProps,
    useInnerBlocksProps
  } = blockEditor
  const { PanelBody, TextareaControl, TextControl } = components

  const NAMES = {
    class: 'className',
    for: 'htmlFor',
    tabindex: 'tabIndex',
    datetime: 'dateTime',
    srcset: 'srcSet'
  }

  /** A style attribute as React takes one. */
  function styleOf(css) {
    const declarations = css.match(/(?:[^;"'(]|"[^"]*"|'[^']*'|\((?:[^()]|\([^()]*\))*\))+/g) || []
    const style = {}
    for (const declaration of declarations) {
      const at = declaration.indexOf(':')
      const name = declaration.slice(0, at).trim()
      if (at === -1 || !name) continue
      const key = name.startsWith('--')
        ? name
        : name.replace(/^-ms-/, 'ms-').replace(/-(\w)/g, (_, letter) => letter.toUpperCase())
      style[key] = declaration
        .slice(at + 1)
        .replace(/!\s*important\s*$/i, '')
        .trim()
    }
    return style
  }

  /** Attributes the editor leaves out, where nothing leads away or runs, and all is there to edit. */
  const UNSHOWN = new Set(['href', 'action', 'value', 'hidden', 'popovertarget'])

  function shown(attributes) {
    const props = {}
    for (const [name, value] of Object.entries(attributes)) {
      if (UNSHOWN.has(name) || name.startsWith('on')) continue
      if (name === 'style') props.style = styleOf(value)
      else props[NAMES[name] || name] = value
    }
    return props
  }

  const without = (attributes, name) =>
    Object.fromEntries(Object.entries(attributes).filter(([key]) => key !== name))

  /** Fields for the attributes that people change most. */
  function Settings({ attributes: { tag, attributes }, setAttributes, children }) {
    const field = (name, label) =>
      el(TextControl, {
        key: name,
        label,
        value: attributes[name] || '',
        onChange: (value) =>
          setAttributes({
            attributes: value ? { ...attributes, [name]: value } : without(attributes, name)
          }),
        __nextHasNoMarginBottom: true,
        __next40pxDefaultSize: true
      })
    return el(
      InspectorControls,
      null,
      el(
        PanelBody,
        { title: 'Settings' },
        children,
        tag === 'a' && field('href', 'Link'),
        field('class', 'CSS classes')
      )
    )
  }

  const common = {
    apiVersion: 3,
    category: 'design',
    supports: { className: false, customClassName: false, html: false, inserter: false }
  }
  const markup = {
    tag: { type: 'string', default: 'div' },
    attributes: { type: 'object', default: {} }
  }
  const plain = (html) => html.replace(/<[^>]*>/g, '').trim()

  blocks.registerBlockType('kalka/box', {
    ...common,
    title: 'Box',
    icon: 'screenoptions',
    attributes: markup,
    edit(props) {
      const { tag, attributes } = props.attributes
      const inner = useInnerBlocksProps(useBlockProps(shown(attributes)), { renderAppender: false })
      return el(Fragment, null, el(Settings, props), el(tag, inner))
    },
    save: ({ attributes: { tag, attributes } }) =>
      el(tag, useInnerBlocksProps.save({ ...attributes }))
  })

  blocks.registerBlockType('kalka/text', {
    ...common,
    title: 'Text',
    icon: 'editor-textcolor',
    attributes: {
      ...markup,
      content: { type: 'string', source: 'html', selector: '*', role: 'content' }
    },
    __experimentalLabel: ({ content }) => plain(content || ''),
    edit(props) {
      const { tag, attributes, content } = props.attributes
      const text = el(RichText, {
        ...useBlockProps(shown(attributes)),
        tagName: tag,
        value: content,
        preserveWhiteSpace: true,
        onChange: (value) => props.setAttributes({ content: value })
      })
      return el(Fragment, null, el(Settings, props), text)
    },
    save: ({ attributes: { tag, attributes, content } }) =>
      el(tag, attributes, el(RawHTML, null, content))
  })

  // Words beside other elements, with no element of their own.
  blocks.registerBlockType('kalka/words', {
    ...common,
    title: 'Words',
    icon: 'editor-textcolor',
    attributes: { content: { type: 'string', source: 'html', role: 'content' } },
    __experimentalLabel: ({ content }) => plain(content || ''),
    edit: ({ attributes: { content }, setAttributes }) =>
      el(RichText, {
        ...useBlockProps(),
        tagName: 'span',
        value: content,
        preserveWhiteSpace: true,
        onChange: (value) => setAttributes({ content: value })
      }),
    save: ({ attributes: { content } }) => el(RawHTML, null, content)
  })

  blocks.registerBlockType('kalka/image', {
    ...common,
    title: 'Image',
    icon: 'format-image',
    attributes: { attributes: { ...markup.attributes, role: 'content' } },
    edit(props) {
      const { attributes } = props.attributes
      const change = (own) => props.setAttributes({ attributes: { ...attributes, ...own } })
      return el(
        Fragment,
        null,
        el(
          BlockControls,
          { group: 'other' },
          el(MediaReplaceFlow, {
            mediaURL: attributes.src,
            allowedTypes: ['image'],
            accept: 'image/*',
            onSelect: ({ url, alt }) => change({ src: url, alt: alt || attributes.alt || '' })
          })
        ),
        el(
          Settings,
          props,
          el(TextareaControl, {
            label: 'Alternative text',
            value: attributes.alt || '',
            onChange: (alt) => change({ alt }),
            __nextHasNoMarginBottom: true
          })
        ),
        el('img', useBlockProps(shown(attributes)))
      )
    },
    save: ({ attributes: { attributes } }) => el('img', attributes)
  })
})(window.wp)
