<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { useCollaborationMessages, useI18n } from '@kalka/vue'

import { serverAccount } from '@/app/collab/server/account'
import {
  cloudBilling,
  cloudWorkspaceOf,
  type CloudInterval,
  type CloudPlan,
  type CloudPrices,
  type CloudUsage,
  type CloudWorkspaceBilling,
  type PaidCloudPlan
} from '@/app/collab/server/cloud-billing'
import { openExternalLink } from '@/app/shell/ui'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import TeamPage from '@/components/team/TeamPage.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { IS_BROWSER } from '@/constants'
import { teamPlan } from '@/theme/team'

/**
 * A Kalka Cloud workspace's plan: what it is and uses, the paid plans to choose from while it is
 * free, and Stripe's billing portal once it pays. Opened outside the Cloud's own address, as in
 * the desktop app, billing opens on the Cloud in the browser.
 */
const messages = useCollaborationMessages()
const { locale } = useI18n()
const ui = teamPlan()
const workspace = ref<CloudWorkspaceBilling | null>(null)
const prices = ref<CloudPrices | null>(null)
const week = ref<CloudUsage | null>(null)
const interval = ref<CloudInterval>('year')
const error = ref('')
const busy = ref<string | null>(null)

const cloud = computed(() => {
  const url = serverAccount.value?.url
  return url ? cloudWorkspaceOf(url) : null
})
/** The Cloud's session cookie reaches it only from the address it serves the app at. */
const servedHere = computed(
  () => IS_BROWSER && cloud.value !== null && cloud.value.origin === window.location.origin
)
const billing = computed(() => workspace.value?.billing)
const plan = computed<CloudPlan>(() => workspace.value?.plan ?? 'free')
/** Kalka AI, once this Cloud offers it. */
const ai = computed(() => (workspace.value?.ai?.ready ? workspace.value.ai : null))
/** Only the owner and administrators buy for the workspace. */
const manages = computed(() => ['owner', 'admin'].includes(workspace.value?.role ?? ''))

onMounted(async () => {
  const place = cloud.value
  if (!place || !servedHere.value) return
  try {
    ;[workspace.value, prices.value] = await Promise.all([
      cloudBilling.workspace(place.origin, place.id),
      cloudBilling.prices(place.origin)
    ])
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    return
  }
  // A Cloud that does not count remote MCP yet has no such address: the line is left out.
  week.value = await cloudBilling.usage(place.origin, place.id).catch(() => null)
})

function planName(value: CloudPlan | string | null | undefined): string {
  if (value === 'pro') return messages.value.planPro
  if (value === 'business' || value === 'team') return messages.value.planBusiness
  return messages.value.planFree
}

function date(time: number): string {
  return new Date(time).toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
}

function money(cents: number): string {
  return new Intl.NumberFormat(locale.value, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2
  }).format(cents / 100)
}

function count(value: number): string {
  return value.toLocaleString(locale.value, { maximumFractionDigits: 0 })
}

function bytes(value: number): string {
  const gigabytes = value / 1024 ** 3
  return gigabytes >= 1
    ? `${gigabytes.toLocaleString(locale.value, { maximumFractionDigits: 1 })} GB`
    : `${Math.round(value / 1024 ** 2).toLocaleString(locale.value)} MB`
}

function price(paid: PaidCloudPlan): string {
  return money(prices.value?.prices[paid][interval.value] ?? 0)
}

/** What each paid plan brings, listed as on kalka.design's pricing. */
const features = computed<Record<PaidCloudPlan, string[]>>(() => ({
  pro: [
    messages.value.featureUnlimitedFiles,
    messages.value.featureWorkspaces,
    messages.value.featureStorage,
    messages.value.featureHistory,
    messages.value.featureRemoteMcp,
    ...aiFeature('pro')
  ],
  business: [
    messages.value.featureEverythingPro,
    messages.value.featureSso,
    messages.value.featureScim,
    messages.value.featureAuditLog,
    messages.value.featureBackups,
    ...aiFeature('business')
  ]
}))

/** The plan's monthly AI credits, once the Cloud offers AI. */
function aiFeature(paid: PaidCloudPlan): string[] {
  const credits = prices.value?.aiCredits?.[paid]
  return credits ? [messages.value.featureAICredits({ count: count(credits) })] : []
}

const status = computed(() => {
  const current = billing.value
  if (!current) return ''
  if (current.compPlan && current.compUntil) {
    return messages.value.planOffered({
      plan: planName(current.compPlan),
      date: date(current.compUntil)
    })
  }
  if (current.lapsedPlan && current.graceUntil) {
    return messages.value.planEnded({
      plan: planName(current.lapsedPlan),
      date: date(current.graceUntil)
    })
  }
  if (current.status === 'past_due') return messages.value.planPastDue
  if (current.periodEnd && current.cancelAtPeriodEnd) {
    return messages.value.planEnding({ date: date(current.periodEnd) })
  }
  if (current.periodEnd) return messages.value.planRenews({ date: date(current.periodEnd) })
  return messages.value.planActive
})

const usage = computed(() => {
  const value = workspace.value?.usage
  if (!value) return []
  const mcp = week.value?.mcp
  const calls = mcp
    ? [
        {
          label: messages.value.usageRemoteMcp,
          text:
            mcp.limit === null
              ? `${mcp.calls}, ${messages.value.unlimited.toLowerCase()}`
              : `${mcp.calls} / ${mcp.limit}`,
          share: mcp.limit ? mcp.calls / mcp.limit : null
        }
      ]
    : []
  // Editors count only where the plan limits them.
  const editors =
    value.editorLimit === null
      ? []
      : [
          {
            label: messages.value.usageEditors,
            text: `${value.editors} / ${value.editorLimit}`,
            share: value.editors / value.editorLimit
          }
        ]
  return [
    ...editors,
    {
      label: messages.value.usageFiles,
      text:
        value.limits.documents === null
          ? `${value.documents}`
          : `${value.documents} / ${value.limits.documents}`,
      share: value.limits.documents ? value.documents / value.limits.documents : null
    },
    {
      label: messages.value.usageStorage,
      text: `${bytes(value.storageBytes)} / ${bytes(value.storageLimit)}`,
      share: value.storageLimit ? value.storageBytes / value.storageLimit : null
    },
    ...calls
  ]
})

/** This month's AI credits: the plan's allowance as a meter, or what is left without one. */
const aiMeter = computed(() => {
  const credits = ai.value
  if (!credits) return null
  return credits.monthly > 0
    ? {
        text: `${count(credits.used)} / ${count(credits.monthly)}`,
        share: credits.used / credits.monthly
      }
    : { text: messages.value.aiCreditsLeft({ count: count(credits.left) }), share: null }
})

/** Stripe's pages replace the app in this tab, and bring the person back to this page. */
async function go(action: string, request: () => Promise<{ url: string }>): Promise<void> {
  busy.value = action
  error.value = ''
  try {
    window.location.assign((await request()).url)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    busy.value = null
  }
}

function choose(paid: PaidCloudPlan): void {
  const place = cloud.value
  if (place)
    void go(paid, () =>
      cloudBilling.checkout(place.origin, place.id, paid, interval.value, prices.value?.businessId)
    )
}

function buyCredits(): void {
  const place = cloud.value
  if (place) void go('ai', () => cloudBilling.aiCredits(place.origin, place.id))
}

function manage(): void {
  const place = cloud.value
  if (place) void go('portal', () => cloudBilling.portal(place.origin, place.id))
}

function openOnCloud(): void {
  const place = cloud.value
  if (place) void openExternalLink(`${place.origin}/billing/${place.id}`)
}
</script>

<template>
  <TeamPage
    :heading="messages.teamPlan"
    :description="messages.planDescription"
    data-test-id="team-plan"
  >
    <AppAlert v-if="error" tone="error" :heading="error" />

    <SettingsGroup v-if="!servedHere">
      <SettingsRow :label="messages.billingElsewhere">
        <AppButton variant="outline" @click="openOnCloud">
          <template #leading><icon-hugeicons-link-square-02 class="size-3.5" /></template>
          {{ messages.openBilling }}
        </AppButton>
      </SettingsRow>
    </SettingsGroup>

    <template v-else-if="workspace">
      <section :class="ui.current()" data-test-id="team-plan-current">
        <div :class="ui.currentHead()">
          <span :class="ui.planName()">{{ planName(plan) }}</span>
          <span
            v-if="status"
            :class="
              ui.status({ warning: billing?.status === 'past_due' || Boolean(billing?.lapsedPlan) })
            "
          >
            {{ status }}
          </span>
          <span class="flex-1" />
          <AppButton
            v-if="billing?.subscribed || billing?.compPlan"
            variant="outline"
            :loading="busy === 'portal'"
            data-test-id="team-plan-manage"
            @click="manage"
          >
            {{ messages.manageBilling }}
          </AppButton>
        </div>
        <p v-if="billing?.subscribed" :class="ui.hint()">{{ messages.manageBillingHint }}</p>
        <p v-else-if="plan === 'free'" :class="ui.hint()">{{ messages.freeFeatures }}</p>
        <AppAlert v-if="workspace.readOnly" tone="warning" :heading="workspace.readOnly" />
        <div :class="ui.usage()">
          <div v-for="item in usage" :key="item.label" :class="ui.meter()">
            <span :class="ui.meterLabel()">{{ item.label }}</span>
            <span :class="ui.meterValue()">{{ item.text }}</span>
            <span v-if="item.share !== null" :class="ui.track()">
              <span :class="ui.fill()" :style="{ width: `${Math.min(1, item.share) * 100}%` }" />
            </span>
          </div>
        </div>
        <div v-if="ai && aiMeter" :class="ui.credits()" data-test-id="team-plan-ai">
          <div :class="ui.meter()" class="min-w-40">
            <span :class="ui.meterLabel()">{{ messages.usageAICredits }}</span>
            <span :class="ui.meterValue()">{{ aiMeter.text }}</span>
            <span v-if="aiMeter.share !== null" :class="ui.track()">
              <span :class="ui.fill()" :style="{ width: `${Math.min(1, aiMeter.share) * 100}%` }" />
            </span>
          </div>
          <p :class="ui.hint()" class="min-w-0 flex-1 basis-64">
            {{ ai.monthly > 0 ? messages.aiCreditsHint : messages.aiCreditsFree }}
            <template v-if="ai.extra > 0">
              {{ messages.aiCreditsBought({ count: count(ai.extra) }) }}
            </template>
          </p>
          <AppButton
            v-if="manages"
            variant="outline"
            :disabled="billing ? !billing.ready : false"
            :loading="busy === 'ai'"
            data-test-id="team-plan-buy-ai"
            @click="buyCredits"
          >
            {{ messages.buyAICredits }}
          </AppButton>
        </div>
      </section>

      <section v-if="!billing?.subscribed" class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl
            v-model="interval"
            required
            :label="messages.teamPlan"
            :options="[
              { value: 'month', label: messages.billingMonthly },
              { value: 'year', label: messages.billingYearly }
            ]"
          />
          <span v-if="prices?.tax" class="text-xs text-muted">{{ messages.taxNote }}</span>
        </div>
        <p v-if="billing && !billing.ready" class="m-0 text-xs text-muted">
          {{ messages.billingNotReady }}
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <article
            v-for="paid in ['pro', 'business'] as const"
            :key="paid"
            :class="ui.offer({ featured: paid === 'pro', current: plan === paid })"
            :data-plan="paid"
          >
            <span v-if="paid === 'pro'" :class="ui.badge()">{{ messages.planPopular }}</span>
            <span :class="ui.offerName()">{{ planName(paid) }}</span>
            <div :class="ui.priceRow()">
              <span :class="ui.amount()">{{ price(paid) }}</span>
              <span :class="ui.unit()">
                {{ interval === 'year' ? messages.perEditorYear : messages.perEditorMonth }}
              </span>
            </div>
            <span :class="ui.billed()">
              {{ interval === 'year' ? messages.billedYearly : messages.billedMonthly }}
            </span>
            <ul :class="ui.features()">
              <li v-for="feature in features[paid]" :key="feature" :class="ui.feature()">
                <icon-hugeicons-tick-02 :class="ui.check()" />
                {{ feature }}
              </li>
            </ul>
            <AppButton
              :color="paid === 'pro' ? 'primary' : undefined"
              :variant="paid === 'pro' ? 'solid' : 'soft'"
              size="lg"
              class="mt-auto w-full"
              :disabled="(billing ? !billing.ready : false) || prices?.available[paid] === false"
              :loading="busy === paid"
              :data-test-id="`team-plan-choose-${paid}`"
              @click="choose(paid)"
            >
              {{
                prices?.available[paid] === false
                  ? messages.comingSoon
                  : messages.choosePlan({ plan: planName(paid) })
              }}
            </AppButton>
          </article>
        </div>
      </section>
    </template>
  </TeamPage>
</template>
