import { locale } from '@kalka/vue'

/** What a service bills, in US dollars. The cheapest things cost less than a cent. */
export function formatPrice(dollars: number): string {
  return new Intl.NumberFormat(locale.get(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: 3
  }).format(dollars)
}
