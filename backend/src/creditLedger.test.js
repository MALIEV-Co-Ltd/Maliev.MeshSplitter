import { beforeEach, describe, expect, it } from 'vitest'
import { CreditLedger, InsufficientCreditsError } from './creditLedger.js'
import { MemoryCreditStore } from './stores/memoryCreditStore.js'

describe('CreditLedger', () => {
  let ledger

  beforeEach(() => {
    ledger = new CreditLedger({
      store: new MemoryCreditStore(),
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })
  })

  it('grants ten monthly exports and restores the allowance next month', async () => {
    let now = new Date('2026-11-30T23:00:00Z')
    const customer = new CreditLedger({ store: new MemoryCreditStore(), now: () => now })
    for (let index = 1; index <= 10; index++) {
      const tx = await customer.consumeExport('maker', { idempotencyKey: `export-${index}` })
      expect(tx.source).toBe('free_monthly')
      expect(tx.account.freeRemaining).toBe(10 - index)
    }
    await expect(customer.consumeExport('maker', { idempotencyKey: 'eleventh' })).rejects.toBeInstanceOf(InsufficientCreditsError)
    now = new Date('2026-12-01T00:00:00Z')
    const tx = await customer.consumeExport('maker', { idempotencyKey: 'new-month' })
    expect(tx.account.freeRemaining).toBe(9)
  })

  it('honours a raised free limit for staff accounts', async () => {
    for (let i = 1; i <= 12; i += 1) {
      const tx = await ledger.consumeExport('staff-1', { idempotencyKey: `staff-gen-${i}`, freeLimit: 100 })
      expect(tx.source).toBe('free_monthly')
    }

    await expect(ledger.getAccount('staff-1', { freeLimit: 100 })).resolves.toMatchObject({
      freeUsed: 12,
      freeLimit: 100,
      freeRemaining: 88,
    })
  })

  it('extends an existing account mid-month before using its purchased credits', async () => {
    await ledger.addCredits('maker', 2, { source: 'purchase', idempotencyKey: 'pack' })
    for (let n = 1; n <= 3; n++) {
      await ledger.consumeExport('maker', { idempotencyKey: `old-${n}`, freeLimit: 3 })
    }
    await expect(ledger.getAccount('maker')).resolves.toMatchObject({ freeRemaining: 7, paidCredits: 2 })
    for (let n = 4; n <= 10; n++) {
      const tx = await ledger.consumeExport('maker', { idempotencyKey: `new-${n}` })
      expect(tx.source).toBe('free_monthly')
    }
    const overage = await ledger.consumeExport('maker', { idempotencyKey: 'eleventh' })
    expect(overage.source).toBe('paid_credit')
    expect(overage.account).toMatchObject({ paidCredits: 1, freeRemaining: 0 })
  })

  it('is idempotent for repeated export requests', async () => {
    const first = await ledger.consumeExport('customer-1', { idempotencyKey: 'same-request' })
    const second = await ledger.consumeExport('customer-1', { idempotencyKey: 'same-request' })

    expect(second).toEqual(first)
    await expect(ledger.getAccount('customer-1')).resolves.toMatchObject({
      freeUsed: 1,
      freeRemaining: 9,
    })
  })

  it('charges each account once for the same sample and keeps completion receipts private', async () => {
    const idempotencyKey = 'folded-column::standard-cut'
    for (const customerId of ['maker-a', 'maker-b']) {
      const tx = await ledger.consumeExport(customerId, { idempotencyKey })
      expect(tx).toMatchObject({ idempotencyKey, customerId, account: { freeUsed: 1 } })
      expect(await ledger.consumeExport(customerId, { idempotencyKey })).toEqual(tx)
      const completion = {
        idempotencyKey: `export-complete:${idempotencyKey}`,
        authorization: { exportId: idempotencyKey, fingerprint: customerId + '-fingerprint' },
      }
      const receipt = await ledger.recordExportCompletion(customerId, completion)
      expect(receipt).toMatchObject({ customerId, exportId: idempotencyKey, fingerprint: completion.authorization.fingerprint })
      expect(await ledger.recordExportCompletion(customerId, completion)).toEqual(receipt)
      expect((await ledger.getAccount(customerId)).freeUsed).toBe(1)
    }
  })

  it('honours owned legacy export and completion receipts without transferring them', async () => {
    const idempotencyKey = 'same-model'
    const exportReceipt = { idempotencyKey, customerId: 'original', type: 'export', source: 'paid_credit' }
    const completeReceipt = {
      idempotencyKey: 'export-complete:same-model', type: 'export_complete', customerId: 'original',
      exportId: idempotencyKey, fingerprint: 'original-fingerprint',
    }
    await ledger.store.saveTransaction(exportReceipt)
    await ledger.store.saveTransaction(completeReceipt)
    const completion = (fingerprint) => ({
      idempotencyKey: completeReceipt.idempotencyKey, authorization: { exportId: idempotencyKey, fingerprint },
    })
    const next = await ledger.consumeExport('new-customer', { idempotencyKey })
    expect(next).toMatchObject({ customerId: 'new-customer', source: 'free_monthly', account: { freeUsed: 1 } })
    expect(await ledger.recordExportCompletion('new-customer', completion('new-fingerprint')))
      .toMatchObject({ customerId: 'new-customer', fingerprint: 'new-fingerprint' })
    expect(await ledger.consumeExport('original', { idempotencyKey })).toEqual(exportReceipt)
    expect(await ledger.recordExportCompletion('original', completion('new-authorization'))).toEqual(completeReceipt)
    expect((await ledger.getAccount('original')).freeUsed).toBe(0)
  })

  it('keeps orders, exports and completions distinct when their identifiers overlap', async () => {
    const customerId = 'maker'
    const orderId = 'shopify-order:9001'
    const grant = await ledger.addCredits(customerId, 10, { idempotencyKey: orderId, source: 'shopify_order_paid' })
    const exported = await ledger.consumeExport(customerId, { idempotencyKey: orderId })
    expect(exported).toMatchObject({ type: 'export', idempotencyKey: orderId, account: { freeUsed: 1, paidCredits: 10 } })
    expect(await ledger.store.getTransaction(orderId)).toEqual(grant)
    const completeKey = `export-complete:${orderId}`
    await ledger.recordExportCompletion(customerId, {
      idempotencyKey: completeKey, authorization: { exportId: orderId, fingerprint: 'first' },
    })
    const second = await ledger.consumeExport(customerId, { idempotencyKey: completeKey })
    expect(second).toMatchObject({ type: 'export', idempotencyKey: completeKey, account: { freeUsed: 2 } })
  })

  it('credits a paid order once even when a legacy export has the same ID', async () => {
    const idempotencyKey = 'shopify-order:9002'
    const oldExport = { idempotencyKey, type: 'export', customerId: 'another-maker', source: 'free_monthly' }
    await ledger.store.saveTransaction(oldExport)
    const grant = { idempotencyKey, source: 'shopify_order_paid' }
    const tx = await ledger.addCredits('buyer', 30, grant)
    expect(tx).toMatchObject({ idempotencyKey, type: 'credit_grant', customerId: 'buyer', creditsAdded: 30 })
    expect(await ledger.addCredits('buyer', 30, grant)).toEqual(tx)
    expect((await ledger.getAccount('buyer')).paidCredits).toBe(30)
    expect(await ledger.consumeExport('another-maker', { idempotencyKey })).toEqual(oldExport)
  })

  it('authorizes one of two simultaneous cuts competing for the last paid credit', async () => {
    const customerId = 'busy-maker'
    await ledger.consumeExport(customerId, { idempotencyKey: 'monthly', freeLimit: 1 })
    await ledger.addCredits(customerId, 1, { idempotencyKey: 'last-credit', source: 'shopify_order_paid' })
    const results = await Promise.allSettled(['cut-a', 'cut-b'].map(idempotencyKey =>
      ledger.consumeExport(customerId, { idempotencyKey, freeLimit: 1 })))
    const charged = results.filter(result => result.status === 'fulfilled')
    expect(charged).toHaveLength(1)
    expect(charged[0].value.source).toBe('paid_credit')
    expect(results.find(result => result.status === 'rejected').reason).toBeInstanceOf(InsufficientCreditsError)
    expect((await ledger.getAccount(customerId)).paidCredits).toBe(0)
    expect(await ledger.consumeExport(customerId, { idempotencyKey: charged[0].value.idempotencyKey, freeLimit: 1 })).toEqual(charged[0].value)
  })

  it('retains all distinct paid orders while collapsing concurrent retries', async () => {
    const customer = 'busy-buyer'
    await Promise.all(['order-a', 'order-a', 'order-b', 'order-b'].map(idempotencyKey =>
      ledger.addCredits(customer, 10, { idempotencyKey, source: 'shopify_order_paid' })))
    expect((await ledger.getAccount(customer)).paidCredits).toBe(20)
  })

  it('does not spend an export when its receipt cannot be saved', async () => {
    class InterruptedStore extends MemoryCreditStore {
      async saveTransaction(...args) {
        if (!this.interrupted) {
          this.interrupted = true
          throw new Error('interrupted')
        }
        return super.saveTransaction(...args)
      }
    }
    const service = new CreditLedger({ store: new InterruptedStore() })
    const request = { idempotencyKey: 'retry-after-interruption' }
    await expect(service.consumeExport('maker', request)).rejects.toThrow('interrupted')
    expect((await service.getAccount('maker')).freeUsed).toBe(0)
    expect((await service.consumeExport('maker', request)).account.freeUsed).toBe(1)
  })

  it('resets a customer account credits back to defaults', async () => {
    await ledger.consumeExport('customer-1', { idempotencyKey: 'consume-1' })
    await ledger.addCredits('customer-1', 5, { source: 'manual-test', idempotencyKey: 'add-1' })

    const reset = await ledger.resetCustomerAccount('customer-1')
    expect(reset).toMatchObject({
      customerId: 'customer-1',
      freeUsed: 0,
      freeRemaining: 10,
      paidCredits: 0,
    })
  })

  it('throws when resetting all accounts is unsupported by a legacy store', async () => {
    const unsupportedLedger = new CreditLedger({
      store: {
        getTransaction: async () => null,
        getAccount: async () => ({ customerId: 'legacy', period: '2026-06', freeUsed: 1, paidCredits: 2 }),
        saveAccount: async () => {},
      },
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })

    await expect(unsupportedLedger.resetAllAccounts()).rejects.toThrow('Reset all accounts is not supported by this store')
  })
})
