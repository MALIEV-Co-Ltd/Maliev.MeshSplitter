# Shopify app-proxy setup

Mesh Splitter provides free, unlimited exports for signed-out visitors and Shopify customers. Model processing, part validation and ZIP generation run in the browser. The package includes printable STLs and an assembly PDF.

## Storefront routes

| Route | Purpose |
| --- | --- |
| `/tools/mesh-splitter` | Public product page |
| `/tools/mesh-splitter/app` | Public workspace, samples, splitting and downloads |

Configure the Shopify app proxy with prefix `tools`, subpath `mesh-splitter`, and the deployed backend as its target. The current target is `https://maliev-mesh-splitter-1036965383273.europe-west1.run.app/`. Use `SHOPIFY_APP_PROXY_SECRET` to verify signed Shopify proxy requests. Shopify can omit `logged_in_customer_id` for signed-out visitors.

## Historical paid orders

Credit packs are retired. Keep any existing pack listings off sales channels and retain their order, transaction and fulfillment records. The public workspace has no pricing plans or monthly allowance.

Keep the `orders/paid` subscription pointed at `/webhooks/shopify/orders-paid` on the backend. Set `SHOPIFY_WEBHOOK_SECRET` to the webhook signing secret. The handler verifies the Shopify HMAC and recognizes the historical SKUs `MS-CREDITS-10`, `MS-CREDITS-30` and `MS-CREDITS-100`. Redeliveries use the existing order ID to prevent duplicate fulfillment.

Keep the existing Datastore namespace or Postgres database when deploying a new revision. This preserves previously recorded orders and customer balances.

## App installation and build

Use the linked Shopify app configuration for the production shop. A second installation can use `shopify.app.example.toml` with its own client ID, callback URLs and proxy target. OAuth installation uses `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL` and `SESSION_SECRET`. The linked app requests the `read_orders` scope for its order integration.

The Docker build serves frontend assets under `/tools/mesh-splitter/`. When building manually for that proxy, set `VITE_ASSET_BASE=/tools/mesh-splitter/` before `npm --prefix frontend run build`. Set `FRONTEND_DIST_DIR` on the backend to the generated `frontend/dist` directory.

Verify the release from a signed-out browser window. Open the workspace through the store URL, split a sample and download its ZIP. Change the split and download the new package. Both downloads should complete without an account or checkout. [Deployment details](SHOPIFY_DEPLOYMENT.md)
