export const FREE_GENERATIONS_PER_MONTH = 10

export const CREDIT_PACKS = Object.freeze([
  {
    sku: 'MS-CREDITS-10',
    handle: 'mesh-splitter-starter-credit-pack',
    name: 'Starter Credit Pack',
    credits: 10,
    priceCents: 9900,
    currency: 'THB',
    bestFor: 'Trying real customer parts after the monthly free allowance.',
  },
  {
    sku: 'MS-CREDITS-30',
    handle: 'mesh-splitter-maker-credit-pack',
    name: 'Maker Credit Pack',
    credits: 30,
    priceCents: 24900,
    currency: 'THB',
    bestFor: 'Regular makers splitting several large models per month.',
  },
  {
    sku: 'MS-CREDITS-100',
    handle: 'mesh-splitter-studio-credit-pack',
    name: 'Studio Credit Pack',
    credits: 100,
    priceCents: 69900,
    currency: 'THB',
    bestFor: 'Print farms, studios, and service bureaus.',
  },
])
