export class MemoryCreditStore {
  constructor() {
    this.accounts = new Map()
    this.transactions = new Map()
    this.scopedTransactions = new Map()
    this.orders = new Set()
    this.pending = Promise.resolve()
  }

  withTransaction(_customerId, operation) {
    const result = this.pending.then(async () => {
      const writes = []
      const value = await operation(writes)
      for (const write of writes) write()
      return value
    })
    this.pending = result.catch(() => {})
    return result
  }

  async getAccount(customerId, period, writes) {
    const existing = this.accounts.get(customerId)
    if (existing?.period === period) return { ...existing }
    return this.saveAccount({
      customerId, period, freeUsed: 0, paidCredits: existing?.paidCredits ?? 0,
      updatedAt: new Date().toISOString(),
    }, writes)
  }

  async saveAccount(account, writes) {
    const saved = { ...account }
    const write = () => this.accounts.set(saved.customerId, saved)
    if (writes) writes.push(write)
    else write()
    return { ...saved }
  }

  async getTransaction(idempotencyKey, storageKey) {
    const transaction = storageKey ? this.scopedTransactions.get(storageKey) : this.transactions.get(idempotencyKey)
    return transaction ? { ...transaction } : null
  }

  async saveTransaction(transaction, storageKey, writes) {
    const records = storageKey ? this.scopedTransactions : this.transactions
    const write = () => records.set(storageKey ?? transaction.idempotencyKey, { ...transaction })
    if (writes) writes.push(write)
    else write()
    return { ...transaction }
  }

  async hasProcessedOrder(orderId) {
    return this.orders.has(orderId)
  }

  async markOrderProcessed(orderId) {
    this.orders.add(orderId)
  }

  async resetAccount(customerId) {
    const resolvedCustomerId = typeof customerId === 'string'
      ? customerId
      : customerId?.customerId
    if (!resolvedCustomerId) return null
    const account = this.accounts.get(String(resolvedCustomerId))
    if (!account) return null
    const resetPayload = {
      ...account,
      freeUsed: 0,
      paidCredits: 0,
      updatedAt: new Date().toISOString(),
    }
    this.accounts.set(String(resolvedCustomerId), resetPayload)
    return { ...resetPayload }
  }

  async resetAllAccounts() {
    for (const account of this.accounts.values()) {
      account.freeUsed = 0
      account.paidCredits = 0
      account.updatedAt = new Date().toISOString()
    }
    this.transactions.clear()
    this.scopedTransactions.clear()
    this.orders.clear()
    return { ok: true }
  }

}
