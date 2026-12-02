import { FREE_EXPORT_POLICY } from '../../shared/pricing.mjs'

// These values interpret historical accounts and paid-order notifications.
// The public export policy is independent of the legacy ledger.
export const FREE_GENERATIONS_PER_MONTH = 3
const legacyPacks = new Map([
  ['MS-CREDITS-10', 10],
  ['MS-CREDITS-30', 30],
  ['MS-CREDITS-100', 100],
])

export function getCreditPackBySku(sku) {
  const credits = legacyPacks.get(sku)
  return credits ? { sku, credits } : null
}

export function serializePricing() {
  return FREE_EXPORT_POLICY
}
