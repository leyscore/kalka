import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { dateOfDay } from '@/app/usage/days'

/** Numbers and dates as the person's language writes them. */
export function useUsageFormat() {
  const { locale } = useI18n()
  const formats = computed(() => ({
    tokens: new Intl.NumberFormat(locale.value, {
      notation: 'compact',
      maximumSignificantDigits: 3
    }),
    count: new Intl.NumberFormat(locale.value),
    share: new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 0 }),
    cost: new Intl.NumberFormat(locale.value, {
      style: 'currency',
      currency: 'USD',
      currencyDisplay: 'narrowSymbol'
    }),
    day: new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'long' })
  }))
  return {
    tokens: (count: number) => formats.value.tokens.format(count),
    count: (count: number) => formats.value.count.format(count),
    share: (part: number) => formats.value.share.format(part),
    cost: (dollars: number) => formats.value.cost.format(dollars),
    day: (day: string) => formats.value.day.format(dateOfDay(day))
  }
}
