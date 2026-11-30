import { afterEach, expect, test } from 'bun:test'

import { cloudBilling, cloudWorkspaceOf } from '@/app/collab/server/cloud-billing'

const original = globalThis.fetch
const calls: { url: string; init?: RequestInit }[] = []
const bodies: string[] = []

afterEach(() => {
  globalThis.fetch = original
  calls.length = 0
  bodies.length = 0
})

test('a Cloud workspace is named by its address; a self-hosted server is not one', () => {
  expect(cloudWorkspaceOf('https://app.kalka.design/w/abcdefgh12345678')).toEqual({
    origin: 'https://app.kalka.design',
    id: 'abcdefgh12345678'
  })
  expect(cloudWorkspaceOf('https://kalka.pixelers.fr')).toBeNull()
})

test('checkout goes with the session cookie and the app header', async () => {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/c/pay' }))
  }) as typeof fetch
  const result = await cloudBilling.checkout(
    'https://app.kalka.design',
    'abcdefgh12345678',
    'pro',
    'year'
  )
  expect(result.url).toContain('checkout.stripe.com')
  expect(calls[0]?.init?.credentials).toBe('same-origin')
  expect(new Headers(calls[0]?.init?.headers).get('X-Kalka-App')).toBe('1')
  expect(String(calls[0]?.init?.body)).toBe(JSON.stringify({ plan: 'pro', interval: 'year' }))
})

function answer(body: unknown): void {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    bodies.push(typeof init?.body === 'string' ? init.body : '')
    return new Response(JSON.stringify(body))
  }) as typeof fetch
}

const usage = {
  editors: 2,
  editorLimit: null,
  documents: 1,
  storageBytes: 10,
  storageLimit: 100
}

test('the price list names Business, and says when it cannot be bought yet', async () => {
  answer({
    prices: {
      pro: { month: 1500, year: 15000 },
      business: { month: 2500, year: 25000 },
      team: { month: 2500, year: 25000 }
    },
    available: { pro: true, business: false },
    tax: false
  })
  const plans = await cloudBilling.prices('https://app.kalka.design')
  expect(plans.prices).toEqual({
    pro: { month: 1500, year: 15000 },
    business: { month: 2500, year: 25000 }
  })
  expect(plans.available).toEqual({ pro: true, business: false })
  expect(plans.businessId).toBe('business')
})

test('an older Cloud that still says Team is read as Business, and asked for Team', async () => {
  answer({
    prices: { pro: { month: 1000, year: 10000 }, team: { month: 1500, year: 15000 } },
    tax: true
  })
  const plans = await cloudBilling.prices('https://app.kalka.design')
  expect(plans.prices.business).toEqual({ month: 1500, year: 15000 })
  expect(plans.available).toEqual({ pro: true, business: true })
  expect(plans.businessId).toBe('team')

  answer({ url: 'https://checkout.stripe.com/c/pay' })
  await cloudBilling.checkout(
    'https://app.kalka.design',
    'abcdefgh12345678',
    'business',
    'month',
    plans.businessId
  )
  expect(bodies.at(-1)).toBe(JSON.stringify({ plan: 'team', interval: 'month' }))
  await cloudBilling.checkout('https://app.kalka.design', 'abcdefgh12345678', 'business', 'month')
  expect(bodies.at(-1)).toBe(JSON.stringify({ plan: 'business', interval: 'month' }))
})

test('a workspace reads unlimited history, whether told as nothing or as a hundred years', async () => {
  const workspace = { id: 'abcdefgh12345678', name: 'Acme', role: 'owner', status: 'active' }
  answer({
    ...workspace,
    plan: 'business',
    readOnly: null,
    usage: {
      ...usage,
      versionBytes: 4,
      limits: { documents: null, historyDays: null, mcpWeeklyCalls: null }
    }
  })
  const current = await cloudBilling.workspace('https://app.kalka.design', workspace.id)
  expect(current.plan).toBe('business')
  expect(current.usage.limits).toEqual({ documents: null, historyDays: null, mcpWeeklyCalls: null })

  answer({
    ...workspace,
    plan: 'team',
    usage: { ...usage, limits: { documents: null, historyDays: 36500 } }
  })
  const older = await cloudBilling.workspace('https://app.kalka.design', workspace.id)
  expect(older.plan).toBe('business')
  expect(older.usage.limits.historyDays).toBeNull()
  expect(older.readOnly).toBeNull()

  answer({
    ...workspace,
    plan: 'free',
    readOnly: 'This one is read-only until it is upgraded.',
    usage: { ...usage, limits: { documents: 3, historyDays: 30, mcpWeeklyCalls: 500 } }
  })
  const free = await cloudBilling.workspace('https://app.kalka.design', workspace.id)
  expect(free.usage.limits).toEqual({ documents: 3, historyDays: 30, mcpWeeklyCalls: 500 })
  expect(free.readOnly).toContain('read-only')
})

test('remote MCP usage for the week is the workspace total against its limit', async () => {
  answer({ mcp: { resetsAt: 1796601600000, limit: 500, calls: 420, remaining: 80, members: [] } })
  const week = await cloudBilling.usage('https://app.kalka.design', 'abcdefgh12345678')
  expect(week.mcp).toEqual({ resetsAt: 1796601600000, limit: 500, calls: 420, remaining: 80 })
  expect(calls.at(-1)?.url).toBe(
    'https://app.kalka.design/api/cloud/workspaces/abcdefgh12345678/usage'
  )
})
