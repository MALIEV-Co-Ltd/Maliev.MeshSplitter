# Shopify deployment

Mesh Splitter serves a public Vite/Vue workspace behind the Shopify app proxy. Visitors can use their own files or samples and download unlimited packages for free. The Node service serves the frontend and preserves Shopify installation and historical paid-order fulfillment.

## Release from CI

The production workflow runs frontend and backend tests and builds the frontend. A successful push to `main` advances the package version, publishes the container to GitHub Container Registry, deploys the source to Cloud Run in `europe-west1`, and checks `/health`. The repository includes the Dockerfile, Shopify configurations and optional Render Blueprint. [CI workflow](../.github/workflows/ci.yml)

The image is available as `ghcr.io/maliev-co-ltd/maliev.meshsplitter` with version, commit SHA, `main` and `latest` tags. To check a release locally, install the dependencies, run both test suites and build the frontend.

```powershell
npm --prefix frontend ci
npm --prefix backend ci
npm --prefix frontend test
npm --prefix backend test
npm --prefix frontend run build
```

The frontend build writes to `frontend/dist`. The production container serves it from `/app/frontend/dist`. For local UI development on Windows, run `start.ps1` from the repository root.

## Cloud Run

The service is `maliev-mesh-splitter` in the `maliev-website` project. Preserve the service's existing secret bindings and Datastore configuration when deploying a revision. The existing store uses `CREDIT_STORE=datastore`, `GOOGLE_CLOUD_PROJECT=maliev-website` and `DATASTORE_NAMESPACE=mesh-splitter` for historical orders and balances. A production deployment that already uses Postgres should retain its existing `DATABASE_URL`.

For a manual source deployment of the same revision, use the Cloud Run command below.

```powershell
gcloud run deploy maliev-mesh-splitter `
  --project=maliev-website `
  --region=europe-west1 `
  --source=.
```

The public origin is `https://maliev-mesh-splitter-1036965383273.europe-west1.run.app`. The service's `/health` endpoint should return `{"ok":true}`. Keep OAuth callback URLs, webhook destination and proxy target aligned with the service origin if it changes.

## Shopify configuration

The linked production configuration lives in `shopify.app.maliev-meshsplitter.toml`. For a new Shopify app, link it with Shopify CLI and use `shopify.app.example.toml` as the configuration template. Validate the intended configuration, then deploy it.

```powershell
shopify app config validate --json
shopify app deploy
```

The public landing page is `/tools/mesh-splitter`. Its workspace opens at `/tools/mesh-splitter/app` for signed-out and signed-in visitors. Use the landing page as the store's Mesh Splitter navigation link.

Keep `SHOPIFY_APP_PROXY_SECRET` and `SHOPIFY_WEBHOOK_SECRET` in the service's secret store. Retain `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, `SESSION_SECRET` and the `read_orders` scope for the installed Shopify integration. Retain the signed paid-order webhook and existing ledger for legacy SKU fulfillment. The storefront offers no new credit packs. [Proxy and historical order setup](SHOPIFY_APP_PROXY_SETUP.md)

## Render

The optional `render.yaml` Blueprint defines the Docker web service and Postgres database. Populate the unsynced Shopify secret bindings and retain the database connection and session secret across revisions. Check `https://maliev-mesh-splitter.onrender.com/health` once the deployment completes.

## Storefront verification

1. Open the storefront workspace in a signed-out window and load a watertight STL or a sample.
2. Split the model, select a printable part and download the ZIP. Check for the STL parts and assembly PDF.
3. Change the cut and download another package. Both exports should complete without signing in or buying credits.
4. Check the workspace in mobile and desktop layouts. Confirm that the model canvas, cut controls and download action remain accessible.

Free use of the hosted workspace is separate from the source licensing terms. [Repository license](../LICENSE)
