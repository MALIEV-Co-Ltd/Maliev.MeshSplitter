# Maliev.MeshSplitter

Commercial STL mesh splitting app for Shopify customers.

## Use Mesh Splitter

[Open the hosted Mesh Splitter](https://shop.maliev.com/tools/mesh-splitter)
to upload an STL, review the split parts, and export files for your printer.
The hosted app is the customer entry point; this repository is for source review.

## License and repository use

This public repository is source-available for review, deployment transparency,
and security inspection only. It is not open source.

MALIEV Co., Ltd. grants no permission to copy, modify, redistribute, host, sell,
commercialize, or create derivative works from this code without prior written
permission. See `LICENSE`.

Customers get 10 free exports every month. Additional exports are sold as
Shopify credit products and enforced by the credit ledger.

## Product shape

- Vue/Vite storefront experience for STL upload, splitting preview, STL ZIP
  export, and PDF assembly report export.
- Mesh workflow for scaling, splitting, connector generation, manifold
  validation, and export gating.
- Node service for customer identity, credit balance, monthly free allowance,
  Shopify paid-order webhooks, signed export authorization, and deployment
  behind a Shopify app proxy.
- Production credit ledger with a lightweight test fallback.

## Customer workflow

1. Open the workspace, follow or skip the guided tour, and load a sample or your own STL, OBJ or 3MF.
2. Review watertight status, dimensions, and volume.
3. Apply scale if needed.
4. Split to fit the printer, choose a detected feature boundary, or position a cutting plane through the model.
5. Split the model and review the generated parts.
6. Add connector pegs/sockets when needed.
7. Select a part in the 3D view or the parts list. Draw a straight cut across a selected piece to split it again. Undo restores the previous cut.
8. Spend one free or paid export credit to download the manifold-validated STL
   ZIP and assembly PDF.

Exports are blocked when any generated part is not watertight/manifold.

## Validation

```powershell
npm --prefix frontend test
npm --prefix frontend exec playwright test
npm --prefix frontend run build
npm --prefix backend test
```

The frontend test suite includes a 3 second performance budget for splitting a
basic 2x2x1 manifold model, manifold connector/export validation, and responsive
checks for mobile, tablet, desktop, 2K, and 4K layouts.

## Deployment

Build the frontend first, then run the service with `FRONTEND_DIST_DIR` pointing
at `frontend/dist`. Configure Shopify app proxy and paid-order webhook as
described in `docs/SHOPIFY_APP_PROXY_SETUP.md`.

The included `Dockerfile` builds the frontend and runs the app as a single
web service suitable for Render, Fly.io, Railway, or any container host with
Postgres.

## Local startup

For local development and quick UI testing, use:

```powershell
.\start.ps1
```

`start.ps1` launches the frontend locally for development. It is intended for
offline/local testing only and does not represent the production/container deployment.

## Production deployment

Production builds and releases are handled by CI. `.github/workflows/ci.yml`
builds the app and publishes container images to GitHub Container Registry:

- `ghcr.io/maliev-co-ltd/maliev.meshsplitter:main`
- `ghcr.io/maliev-co-ltd/maliev.meshsplitter:latest`
- commit SHA tags

Deploy those images from CI to your production host (Cloud Run, Render, Fly, Railway,
etc.) using your existing environment secret/configuration flow.
