import type { Config } from 'server/config'
import type { EventRecord, EventValue } from 'server/events'
import { locale, t } from './i18n/index.ts'

/** The decimals a number shows at: those of the unit it was recorded in, while that unit is still kept. */
export const unitDecimals = (config: Pick<Config, 'units'> | undefined, unit: string): number | undefined => config?.units[unit]?.decimals

/** A number with its unit, in the reader's digits. */
export function amountText(value: number, unit: string, decimals?: number): string {
  const number = new Intl.NumberFormat(locale.value, {
    minimumFractionDigits: decimals ?? 0,
    maximumFractionDigits: decimals ?? 3,
  }).format(value)
  return t('value.amount', { value: number, unit })
}

/** What a record carries, as phrases: its own number first, then each tag with the number on it. */
export function recordParts(record: Pick<EventRecord, 'root' | 'tags' | 'values'>, config: Pick<Config, 'units'> | undefined): string[] {
  const amount = (v: EventValue) => amountText(v.value, v.unit, unitDecimals(config, v.unit))
  const own = record.values.find((v) => v.tag === null)
  const tags = record.tags
    .filter((tag) => tag !== record.root)
    .map((tag) => {
      const carried = record.values.find((v) => v.tag === tag)
      return carried ? t('value.withTag', { tag, amount: amount(carried) }) : tag
    })
  return own ? [amount(own), ...tags] : tags
}
