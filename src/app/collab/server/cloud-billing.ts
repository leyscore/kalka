import * as v from 'valibot'

/**
 * A Kalka Cloud workspace's plan and billing, read and changed from the app the Cloud serves.
 * The Cloud takes its own session cookie with the app's header, as when the app signs in; Stripe
 * Checkout and the billing portal open at addresses it returns.
 */

const CLOUD_WORKSPACE = /^(https?:\/\/[^/]+)\/w\/([a-z0-9]{16})\/?$/

/** The Cloud and workspace a server address names, or null for a self-hosted server. */
export function cloudWorkspaceOf(serverURL: string): { origin: string; id: string } | null {
  const match = CLOUD_WORKSPACE.exec(serverURL)
  return match?.[1] && match[2] ? { origin: match[1], id: match[2] } : null
}

/** Business was first called Team: a Cloud that still says so is read as Business. */
const LEGACY_BUSINESS = 'team'
/** What such a Cloud sends for unlimited history, when it sends a number. */
const LEGACY_UNLIMITED_HISTORY_DAYS = 36500
const planSchema = v.pipe(
  v.picklist(['free', 'pro', 'business', LEGACY_BUSINESS]),
  v.transform((plan) => (plan === LEGACY_BUSINESS ? 'business' : plan))
)
const intervalSchema = v.picklist(['month', 'year'])
export type CloudPlan = v.InferOutput<typeof planSchema>
export type CloudInterval = v.InferOutput<typeof intervalSchema>
export type PaidCloudPlan = Exclude<CloudPlan, 'free'>

/** Kalka AI on a Cloud that offers it: credits are US cents, shared by the workspace. */
const aiSchema = v.object({
  ready: v.boolean(),
  /** Credits the plan gives this month, for all the workspace's editors together. */
  monthly: v.number(),
  /** Credits taken from this month's allowance. */
  used: v.number(),
  /** Credits bought on top; they stay until spent. */
  extra: v.number(),
  /** What can still be spent now. */
  left: v.number(),
  /** OpenRouter ids of the models the workspace may ask. */
  models: v.array(v.string()),
  /** What draws images and SVGs, from a Cloud whose credits pay for them. */
  images: v.optional(
    v.object({
      /** OpenRouter ids too. */
      models: v.array(v.string()),
      /** What the Cloud takes for each dollar a drawing costs. */
      markup: v.number(),
      /** Whether it passes images on to start from: a Cloud that does not would drop them. */
      references: v.optional(v.boolean())
    })
  )
})
export type CloudAI = v.InferOutput<typeof aiSchema>

const workspaceSchema = v.object({
  id: v.string(),
  name: v.string(),
  role: v.string(),
  plan: planSchema,
  status: v.string(),
  usage: v.object({
    editors: v.number(),
    editorLimit: v.nullable(v.number()),
    documents: v.number(),
    storageBytes: v.number(),
    /** The version history's part of the storage, from a Cloud that counts it. */
    versionBytes: v.optional(v.number()),
    storageLimit: v.number(),
    limits: v.object({
      documents: v.nullable(v.number()),
      /** Days automatic versions stay; null keeps them all. */
      historyDays: v.pipe(
        v.nullable(v.number()),
        v.transform((days) =>
          days !== null && days >= LEGACY_UNLIMITED_HISTORY_DAYS ? null : days
        )
      ),
      /** Remote MCP tool calls the workspace may make in a week; null for no limit. */
      mcpWeeklyCalls: v.optional(v.nullable(v.number()), null)
    })
  }),
  /** Kalka AI, from a Cloud that offers it. */
  ai: v.optional(aiSchema),
  /** Why nothing in the workspace can change for now, after a plan ended. */
  readOnly: v.optional(v.nullable(v.string()), null),
  billing: v.optional(
    v.object({
      ready: v.boolean(),
      subscribed: v.boolean(),
      plan: v.nullable(v.string()),
      interval: v.nullable(v.string()),
      status: v.nullable(v.string()),
      quantity: v.nullable(v.number()),
      periodEnd: v.nullable(v.number()),
      cancelAtPeriodEnd: v.boolean(),
      graceUntil: v.nullable(v.number()),
      /** The plan of a subscription that ended, its limits in force until `graceUntil`. */
      lapsedPlan: v.optional(v.nullable(v.string()), null),
      compPlan: v.nullable(v.string()),
      compUntil: v.nullable(v.number())
    })
  )
})
export type CloudWorkspaceBilling = v.InferOutput<typeof workspaceSchema>

const priceSchema = v.object({ month: v.number(), year: v.number() })
const plansSchema = v.pipe(
  v.object({
    prices: v.object({
      pro: priceSchema,
      business: v.optional(priceSchema),
      [LEGACY_BUSINESS]: v.optional(priceSchema)
    }),
    /** Plans that can be bought now; a plan left out can. */
    available: v.optional(
      v.object({ pro: v.optional(v.boolean()), business: v.optional(v.boolean()) })
    ),
    tax: v.boolean(),
    /** AI credits each plan gives per editor every month, from a Cloud that offers AI. */
    aiCredits: v.optional(
      v.nullable(v.object({ pro: v.optional(v.number()), business: v.optional(v.number()) })),
      null
    )
  }),
  v.check((plans) => Boolean(plans.prices.business ?? plans.prices[LEGACY_BUSINESS])),
  v.transform((plans) => {
    const business = plans.prices.business ?? plans.prices[LEGACY_BUSINESS] ?? plans.prices.pro
    return {
      prices: { pro: plans.prices.pro, business },
      available: {
        pro: plans.available?.pro !== false,
        business: plans.available?.business !== false
      },
      /** The id this Cloud takes at checkout for Business. */
      businessId: plans.prices.business ? ('business' as const) : LEGACY_BUSINESS,
      tax: plans.tax,
      aiCredits: plans.aiCredits
    }
  })
)
export type CloudPrices = v.InferOutput<typeof plansSchema>

const usageSchema = v.object({
  mcp: v.object({
    resetsAt: v.number(),
    limit: v.nullable(v.number()),
    calls: v.number(),
    remaining: v.nullable(v.number())
  })
})
export type CloudUsage = v.InferOutput<typeof usageSchema>

const urlSchema = v.object({ url: v.string() })
const errorSchema = v.object({ error: v.string() })

async function cloudRequest<S extends v.GenericSchema>(
  url: string,
  schema: S,
  init: { method?: string; body?: unknown } = {}
): Promise<v.InferOutput<S>> {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Kalka-App': '1' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  })
  const text = await response.text()
  if (!response.ok) {
    const problem = v.safeParse(v.pipe(v.string(), v.parseJson(), errorSchema), text)
    throw new Error(problem.success ? problem.output.error : `HTTP ${response.status}`)
  }
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  if (!parsed.success) throw new Error('Kalka Cloud answered something unexpected.')
  return parsed.output
}

export const cloudBilling = {
  workspace: (origin: string, id: string) =>
    cloudRequest(`${origin}/api/cloud/workspaces/${id}`, workspaceSchema),
  prices: (origin: string) => cloudRequest(`${origin}/api/cloud/plans`, plansSchema),
  /** Remote MCP this week; a Cloud that does not count it yet answers 404. */
  usage: (origin: string, id: string) =>
    cloudRequest(`${origin}/api/cloud/workspaces/${id}/usage`, usageSchema),
  /** `businessId` is what this Cloud calls Business, from its price list. */
  checkout: (
    origin: string,
    id: string,
    plan: PaidCloudPlan,
    interval: CloudInterval,
    businessId: CloudPrices['businessId'] = 'business'
  ) =>
    cloudRequest(`${origin}/api/cloud/workspaces/${id}/checkout`, urlSchema, {
      method: 'POST',
      body: { plan: plan === 'business' ? businessId : plan, interval }
    }),
  /** Stripe Checkout for 1,000 AI credits, for those who manage the workspace. */
  aiCredits: (origin: string, id: string) =>
    cloudRequest(`${origin}/api/cloud/workspaces/${id}/ai/credits`, urlSchema, {
      method: 'POST',
      body: {}
    }),
  portal: (origin: string, id: string) =>
    cloudRequest(`${origin}/api/cloud/workspaces/${id}/portal`, urlSchema, {
      method: 'POST',
      body: {}
    })
}
