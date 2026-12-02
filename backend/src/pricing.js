import { CREDIT_PACKS, FREE_GENERATIONS_PER_MONTH } from '../../shared/pricing.mjs'

export { CREDIT_PACKS, FREE_GENERATIONS_PER_MONTH }

export function getCreditPackBySku(sku) {
  if (!sku) return null
  return CREDIT_PACKS.find(pack => pack.sku === sku) || null
}

export function serializePricing() {
  return {
    freeGenerationsPerMonth: FREE_GENERATIONS_PER_MONTH,
    creditPacks: CREDIT_PACKS,
  }
}
