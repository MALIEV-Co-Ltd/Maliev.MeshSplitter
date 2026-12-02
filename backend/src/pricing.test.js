import { describe, expect, it } from 'vitest'
import { getCreditPackBySku, serializePricing } from './pricing.js'

describe('pricing', () => {
  it('publishes free, unlimited exports and no active packs', () => {
    expect(serializePricing()).toEqual({
      unlimitedExports: true, requiresLogin: false, exportCost: 0,
      freeGenerationsPerMonth: null, creditPacks: [],
    })
  })

  it('recognizes previously sold Shopify packs for delayed paid-order notifications', () => {
    for (const credits of [10, 30, 100]) {
      expect(getCreditPackBySku('MS-CREDITS-' + credits)).toEqual({ sku: 'MS-CREDITS-' + credits, credits })
    }
    expect(getCreditPackBySku('unknown')).toBeNull()
  })
})
