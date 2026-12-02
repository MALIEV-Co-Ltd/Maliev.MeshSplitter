import { readonly, ref } from 'vue'

import { CREDIT_PACKS, FREE_GENERATIONS_PER_MONTH } from '../../../shared/pricing.mjs'

const DEFAULT_ACCOUNT = {
  freeRemaining: FREE_GENERATIONS_PER_MONTH,
  freeLimit: FREE_GENERATIONS_PER_MONTH,
  paidCredits: 0,
  availableGenerations: FREE_GENERATIONS_PER_MONTH,
}
const DEFAULT_PRICING = { freeGenerationsPerMonth: FREE_GENERATIONS_PER_MONTH, creditPacks: CREDIT_PACKS }

export function useCredits(options = {}) {
  const apiBaseUrl = options.apiBaseUrl ?? import.meta.env.VITE_MESH_API_BASE_URL ?? ''
  const enforcement = options.enforcement ?? import.meta.env.VITE_CREDITS_ENFORCEMENT ?? 'demo'
  const account = ref({ ...DEFAULT_ACCOUNT })
  const pricing = ref({ ...DEFAULT_PRICING })
  const loading = ref(Boolean(apiBaseUrl))
  const error = ref(null)
  const hasAccountData = ref(false)

  async function refresh() {
    if (!apiBaseUrl) return
    loading.value = true
    error.value = null
    try {
      const [accountResponse, pricingResponse] = await Promise.all([
        request(`${apiBaseUrl}/account`, { cache: 'no-store' }),
        request(`${apiBaseUrl}/pricing`),
      ])
      pricing.value = pricingResponse
      applyAccountResponse(accountResponse)
    } catch (e) {
      error.value = e.message
      if (enforcement === 'required') throw e
    } finally {
      loading.value = false
    }
  }

  async function refreshPricing() {
    if (!apiBaseUrl) return
    loading.value = true
    error.value = null
    try {
      pricing.value = await request(`${apiBaseUrl}/pricing`)
    } catch (e) {
      error.value = e.message
      if (enforcement === 'required') throw e
    } finally {
      loading.value = false
    }
  }

  async function refreshPublic() {
    if (!apiBaseUrl) return
    loading.value = true
    error.value = null
    try {
      pricing.value = await request(`${apiBaseUrl}/pricing`)
      try {
        const accountResponse = await request(`${apiBaseUrl}/account`)
        applyAccountResponse(accountResponse)
      } catch {
        hasAccountData.value = false
      }
    } catch (e) {
      error.value = e.message
      if (enforcement === 'required') throw e
    } finally {
      loading.value = false
    }
  }

  async function consumeExport({ idempotencyKey, metadata = {} }) {
    if (!apiBaseUrl) {
      if (enforcement === 'required') {
        throw new Error('Credit authorization is unavailable')
      }
      return { source: 'demo_export', account: account.value }
    }

    loading.value = true
    error.value = null
    try {
      const response = await request(`${apiBaseUrl}/exports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotencyKey, metadata }),
      })
      account.value = response.account
      hasAccountData.value = true
      return {
        ...response.transaction,
        authorization: response.authorization,
      }
    } catch (e) {
      if (e.status === 402) {
        if (e.account) applyAccountResponse({ account: e.account })
        throw e
      }
      error.value = e.message || 'Credit authorization is unavailable'
      throw new Error(error.value === 'Failed to fetch' ? 'Credit authorization is unavailable' : error.value)
    } finally {
      loading.value = false
    }
  }

  async function consumeGeneration({ idempotencyKey, metadata = {} }) {
    return consumeExport({ idempotencyKey, metadata })
  }

  async function completeExport({ authorizationToken, metadata = {} }) {
    if (!apiBaseUrl) return { ok: true, demo: true }

    try {
      return await request(`${apiBaseUrl}/exports/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authorizationToken, metadata }),
      })
    } catch (e) {
      error.value = e.message || 'Export completion could not be verified'
      throw e
    }
  }

  return {
    account: readonly(account),
    pricing: readonly(pricing),
    loading: readonly(loading),
    error: readonly(error),
    hasAccountData: readonly(hasAccountData),
    refresh,
    refreshPricing,
    refreshPublic,
    consumeExport,
    consumeGeneration,
    completeExport,
  }

  function applyAccountResponse(response) {
    if (response?.account) {
      account.value = response.account
      hasAccountData.value = true
      return
    }

    const freeLimit = Number(pricing.value.freeGenerationsPerMonth ?? DEFAULT_ACCOUNT.freeLimit)
    account.value = {
      ...DEFAULT_ACCOUNT,
      freeLimit,
      freeRemaining: freeLimit,
      availableGenerations: freeLimit,
    }
    hasAccountData.value = false
  }
}

async function request(url, options) {
  try {
    const response = await fetch(url, options)
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(body.error || `Request failed with ${response.status}`)
      error.status = response.status
      error.account = body.account
      throw error
    }
    return body
  } catch (e) {
    if (e instanceof TypeError || e.message === 'network down') {
      throw new Error('Credit authorization is unavailable')
    }
    throw e
  }
}
