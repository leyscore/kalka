/**
 * The Design JSX sandbox: a page of its own (`public/sandbox/design-jsx.html`), loaded in an
 * opaque-origin iframe with its own content policy. A `srcdoc` document would inherit the
 * editor's policy, which forbids inline scripts and `eval` in the desktop app. The page runs each
 * program in a worker made from `SANDBOX_WORKER_SOURCE`, which the editor sends with the run.
 */
export const SANDBOX_PATH = '/sandbox/design-jsx.html'

/**
 * The worker: builds elements and helper calls as plain data, and refuses output past the limits
 * before it is copied out. `validateDesignJSXOutput` checks the copy again in the app. A closure
 * keeps its parts out of the program's reach.
 */
export const SANDBOX_WORKER_SOURCE = String.raw`(() => {
  'use strict'
  const refuse = (problem) => { throw new Error(problem) }

  /** What a program calls for each JSX element. */
  function createElement(type, attributes, ...content) {
    const { __source: source, __self, ...props } = attributes ?? {}
    const children = content.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false)
    if (typeof type === 'function') return type({ ...props, children })
    // A fragment is its children.
    if (type === '') return children
    const element = { type, props, children }
    if (typeof source?.lineNumber === 'number') element.source = [String(source.fileName), source.lineNumber]
    return element
  }

  /** A helper leaves a note of its call; the app makes it. */
  const helperCall = (name) => (...args) => ({ __kalkaHelper: name, args })
  const defineVars = (vars) =>
    Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, helperCall('designVar')(value)]))

  /** Elements by name. A dotted one, such as Button.Root, is a member of its namespace. */
  function namespaces(elements) {
    const tags = {}
    for (const [name, type] of Object.entries(elements)) {
      const [space, member] = name.split('.')
      if (member === undefined) tags[space] = type
      else (tags[space] ??= {})[member] = type
    }
    return tags
  }

  function checkOutput(output, limits) {
    const encoder = new TextEncoder()
    let bytes = 0
    let elements = 0
    const spend = (size) => {
      bytes += size
      if (bytes > limits.outputBytes) refuse('Design JSX output is too large.')
    }
    const visit = (value, depth) => {
      if (depth > limits.depth) refuse('Design JSX output is too deeply nested.')
      if (value === null || typeof value === 'boolean') return spend(String(value).length)
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) refuse('Design JSX output contains an invalid number.')
        return spend(8)
      }
      if (typeof value === 'string') {
        if (value.length > limits.stringLength) refuse('Design JSX output contains a string that is too long.')
        return spend(encoder.encode(value).byteLength)
      }
      if (typeof value !== 'object') refuse('Design JSX output contains an unsupported value.')
      if (Array.isArray(value)) {
        spend(2 + Math.max(0, value.length - 1))
        if (value.length > limits.arrayLength) refuse('Design JSX output contains an array that is too long.')
        for (const item of value) visit(item, depth + 1)
        return
      }
      const keys = Object.keys(value)
      spend(2 + Math.max(0, keys.length - 1))
      if (keys.length > limits.objectKeys) refuse('Design JSX output contains too many object properties.')
      if ('type' in value && 'props' in value && 'children' in value) elements += 1
      if (elements > limits.elements) refuse('Design JSX output has too many elements.')
      for (const key of keys) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) refuse('Design JSX output contains a blocked property.')
        spend(key.length)
        visit(value[key], depth + 1)
      }
    }
    visit(output, 0)
  }

  self.onmessage = ({ data: { id, code, elements, helpers, limits } }) => {
    self.fetch = self.importScripts = () => refuse('Network access is unavailable in Design JSX.')
    self.XMLHttpRequest = self.WebSocket = self.EventSource = undefined
    try {
      const scope = {
        __h: createElement,
        __fragment: '',
        ...namespaces(elements),
        ...Object.fromEntries(helpers.map((name) => [name, helperCall(name)])),
        defineVars
      }
      const value = new Function(...Object.keys(scope), code)(...Object.values(scope))
      checkOutput(value, limits)
      self.postMessage({ id, ok: true, value })
    } catch (error) {
      self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }
})()
`
