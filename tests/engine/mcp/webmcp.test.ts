import { afterEach, describe, expect, test } from 'bun:test'

import { registerWebMCPTools } from '@/app/automation/webmcp/registration'

import { FakeModelContext } from '#tests/helpers/webmcp'

type ResolveTarget = Parameters<typeof registerWebMCPTools>[1]
type Execute = ReturnType<ResolveTarget>['execute']

describe('editing tools registered with the browser', () => {
  let dispose: () => void = () => undefined
  afterEach(() => dispose())

  async function register(resolve: ResolveTarget, browser = new FakeModelContext()) {
    const registration = registerWebMCPTools(browser, resolve, 'edit')
    dispose = registration.dispose
    await registration.ready
    return browser
  }

  /** Registers the tools for a document that runs every call with `execute`. */
  const registerFor = (execute: Execute) => register(() => ({ execute }))

  test('are those a page may offer, and leave with the registration', async () => {
    const { tools } = await registerFor(async () => ({}))
    expect(tools.has('get_node')).toBe(true)
    const kept = ['eval', 'render', 'save_file', 'delete_node', 'create_variable', 'set_image_fill']
    expect(kept.filter((name) => tools.has(name))).toEqual([])

    dispose()
    expect(tools.size).toBe(0)
  })

  test('say whether they only read, and that what they return is not to be trusted', async () => {
    const { tools } = await registerFor(async () => ({}))
    expect(tools.get('get_node')?.annotations?.readOnlyHint).toBe(true)
    expect(tools.get('set_fill')?.annotations?.readOnlyHint).toBe(false)
    for (const { annotations, inputSchema } of tools.values()) {
      expect(annotations?.untrustedContentHint).toBe(true)
      expect(inputSchema).toMatchObject({ type: 'object' })
    }
  })

  test('check their arguments before they run', async () => {
    let ran = false
    const browser = await registerFor(async () => (ran = true))
    await expect(browser.caller('get_node')({})).rejects.toThrow()
    expect(ran).toBe(false)
  })

  test('run on the document that was open at the call, though another is opened since', async () => {
    let open = 'first'
    const browser = await register(() => {
      const document = open
      return { execute: () => Promise.resolve().then(() => ({ document })) }
    })
    const read = browser.caller('get_node')
    const early = read({ id: 'node' })
    open = 'second'
    expect(await early).toBe('{"document":"first"}')
    expect(await read({ id: 'node' })).toBe('{"document":"second"}')
  })

  test('refuse a cancelled call', async () => {
    const browser = await registerFor(async () => ({}))
    await expect(browser.caller('get_node')({ id: 'node' }, AbortSignal.abort())).rejects.toThrow()
  })

  describe('whose result is too large for the browser', () => {
    const LARGE = 'x'.repeat(300_000)

    test('fail when they read', async () => {
      const browser = await registerFor(async () => LARGE)
      const reading = browser.caller('get_node')({ id: 'node' })
      await expect(reading).rejects.toThrow('Result too large')
    })

    test('say that the edit was made when they write, so that it is not made twice', async () => {
      let written: unknown
      const browser = await registerFor(async (_tool, args) => {
        written = args.text
        return args
      })
      const result = await browser.caller('set_text')({ id: 'node', text: LARGE })
      expect(written).toBe(LARGE)
      expect(result).toBe(
        JSON.stringify({
          ok: true,
          resultOmitted: true,
          message: 'Edit committed. Result exceeds the size limit; inspect a smaller selection.'
        })
      )
    })
  })

  test('are all withdrawn when the browser refuses one', async () => {
    const browser = new FakeModelContext(2)
    const registering = register(() => ({ execute: async () => ({}) }), browser)
    await expect(registering).rejects.toThrow('Permission denied')
    expect(browser.tools.size).toBe(0)
  })
})

test('a browser without WebMCP is left alone', async () => {
  const registration = registerWebMCPTools(
    undefined,
    () => {
      throw new Error('No document should be asked for')
    },
    'edit'
  )
  await registration.ready
  registration.dispose()
})
