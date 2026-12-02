import pg from 'pg'

export class PostgresCreditStore {
  constructor({ connectionString }) {
    this.pool = new pg.Pool({
      connectionString,
      ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
    })
    this.ready = this.#init()
  }

  async withTransaction(customerId, operation) {
    await this.ready
    const client = await this.pool.connect()
    try {
      await client.query('begin')
      // Serialize this account even before its first balance row exists.
      await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [customerId])
      const value = await operation(client)
      await client.query('commit')
      return value
    } catch (error) {
      await client.query('rollback').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  async getAccount(customerId, period, client = this.pool) {
    await this.ready
    await client.query(
      `insert into credit_accounts (customer_id, period, free_used, paid_credits, updated_at)
       values ($1, $2, 0, 0, now())
       on conflict (customer_id) do nothing`,
      [customerId, period]
    )

    const result = await client.query(
      'select customer_id, period, free_used, paid_credits, updated_at from credit_accounts where customer_id = $1',
      [customerId]
    )
    const account = result.rows[0]
    if (account.period !== period) {
      const reset = await client.query(
        `update credit_accounts
         set period = $2, free_used = 0, updated_at = now()
         where customer_id = $1
         returning customer_id, period, free_used, paid_credits, updated_at`,
        [customerId, period]
      )
      return mapAccount(reset.rows[0])
    }

    return mapAccount(account)
  }

  async saveAccount(account, client = this.pool) {
    await this.ready
    const result = await client.query(
      `update credit_accounts
       set period = $2, free_used = $3, paid_credits = $4, updated_at = now()
       where customer_id = $1
       returning customer_id, period, free_used, paid_credits, updated_at`,
      [account.customerId, account.period, account.freeUsed, account.paidCredits]
    )
    return mapAccount(result.rows[0])
  }

  async getTransaction(idempotencyKey, storageKey, client = this.pool) {
    await this.ready
    const table = storageKey ? 'scoped_credit_transactions' : 'credit_transactions'
    const result = await client.query(
      `select payload from ${table} where idempotency_key = $1`,
      [storageKey ?? idempotencyKey]
    )
    return result.rows[0]?.payload || null
  }

  async saveTransaction(transaction, storageKey, client = this.pool) {
    await this.ready
    const table = storageKey ? 'scoped_credit_transactions' : 'credit_transactions'
    await client.query(
      `insert into ${table} (idempotency_key, customer_id, type, payload, created_at)
       values ($1, $2, $3, $4, now())`,
      [storageKey ?? transaction.idempotencyKey, transaction.customerId, transaction.type, transaction]
    )
    return transaction
  }

  async hasProcessedOrder(orderId) {
    await this.ready
    const result = await this.pool.query(
      'select order_id from processed_shopify_orders where order_id = $1',
      [orderId]
    )
    return result.rowCount > 0
  }

  async markOrderProcessed(orderId) {
    await this.ready
    await this.pool.query(
      `insert into processed_shopify_orders (order_id, processed_at)
       values ($1, now())
       on conflict (order_id) do nothing`,
      [orderId]
    )
  }

  async resetAccount(account) {
    const resolvedCustomerId = typeof account === 'string' ? account : account?.customerId
    const resolvedPeriod = typeof account === 'string' ? this.#periodFromNow() : account?.period
    await this.ready
    await this.pool.query(
      `update credit_accounts
       set period = $2, free_used = 0, paid_credits = 0, updated_at = now()
       where customer_id = $1`,
      [resolvedCustomerId, resolvedPeriod]
    )
    return mapAccount({
      customerId: resolvedCustomerId,
      period: resolvedPeriod,
      free_used: 0,
      paid_credits: 0,
      updated_at: new Date(),
    })
  }

  async resetAllAccounts(period) {
    await this.ready
    await this.pool.query('delete from scoped_credit_transactions')
    await this.pool.query('delete from credit_transactions')
    await this.pool.query('delete from processed_shopify_orders')
    if (period) {
      await this.pool.query(
        `update credit_accounts
         set period = $1, free_used = 0, paid_credits = 0, updated_at = now()`,
        [period]
      )
      return { period, allReset: true }
    }
    await this.pool.query(
      `update credit_accounts
       set free_used = 0, paid_credits = 0, updated_at = now()`
    )
    return { allReset: true }
  }

  #periodFromNow() {
    const date = new Date()
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
  }

  async #init() {
    await this.pool.query(`
      create table if not exists credit_accounts (
        customer_id text primary key,
        period text not null,
        free_used integer not null default 0,
        paid_credits integer not null default 0,
        updated_at timestamptz not null default now()
      );

      create table if not exists credit_transactions (
        idempotency_key text primary key,
        customer_id text not null,
        type text not null,
        payload jsonb not null,
        created_at timestamptz not null default now()
      );

      create table if not exists scoped_credit_transactions
        (like credit_transactions including all);

      create table if not exists processed_shopify_orders (
        order_id text primary key,
        processed_at timestamptz not null default now()
      );
    `)
  }
}

function mapAccount(row) {
  return {
    customerId: row.customer_id,
    period: row.period,
    freeUsed: Number(row.free_used),
    paidCredits: Number(row.paid_credits),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  }
}
