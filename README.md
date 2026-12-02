# Maliev.MeshSplitter

Free browser-based mesh splitting for 3D printing. Anyone can split a model and download unlimited print packages without signing in.

## Use Mesh Splitter

Upload an STL, 3MF or OBJ, or try a built-in sample. Your browser processes the mesh and prepares the printable files locally. [Open Mesh Splitter](https://shop.maliev.com/tools/mesh-splitter/app)

## License and repository use

This public repository is source-available for review, deployment transparency,
and security inspection only. It is not open source.

MALIEV Co., Ltd. grants no permission to copy, modify, redistribute, host, sell,
commercialize, or create derivative works from this code without prior written
permission. See `LICENSE`.

## Product shape

- Vue/Vite workspace for mesh uploads, split previews, STL packages and PDF assembly guides.
- Local mesh scaling, splitting, connector generation and manifold validation.
- Node service for the Shopify app proxy and historical paid-order fulfillment. Existing paid-order records and credit balances are retained.

## Customer workflow

1. Open the workspace, follow or skip the guided tour, and load a sample or your own STL, OBJ or 3MF.
2. Review watertight status, dimensions, and volume.
3. Apply scale if needed.
4. Choose a build-volume grid, a detected feature or material boundary, or a cutting plane. Position the plane by drawing a line or picking a point on the surface, then fine-tune its angle and offset.
5. Choose connectors for grid or boundary splits as needed. Apply the split and inspect the pieces in the 3D view or the parts list.
6. To refine a piece, select it and apply another plane cut. Undo restores the state before the last plane cut.
7. Download the ZIP with the printable STL parts and assembly PDF. Every download is free, including exports of changed designs.

The export checks each part and attempts to repair invalid geometry. If some parts still fail, the ZIP identifies them in `UNEXPORTABLE-PARTS.txt` and includes the printable parts. If all parts fail, the workspace reports the issue.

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

Build the frontend first, then run the service with `FRONTEND_DIST_DIR` pointing at `frontend/dist`. The storefront proxy serves the public workspace. The signed paid-order webhook preserves fulfillment of historical purchases. [Shopify proxy setup](docs/SHOPIFY_APP_PROXY_SETUP.md)

The included `Dockerfile` builds the frontend and runs the app as a single
web service suitable for Render, Fly.io, Railway, or any container host with
Postgres.

### Casework runtime

The existing Shopify proxy also serves the public Casework editor at
`/tools/mesh-splitter/casework/` and `/th/tools/mesh-splitter/casework/`.
The Docker build installs a release from Shopify Files and verifies its SHA-256
and Git commit. The final image serves these files from its own filesystem.

To update the runtime, use an approved commit in the private Casework checkout.
Review the files in its tracked `dist/` directory, then create the release.

```sh
revision=$(git rev-parse HEAD)
git ls-tree -r "$revision" -- dist
git archive --format=zip -9 --output="casework-runtime-$revision.zip" "$revision" -- dist
sha256sum "casework-runtime-$revision.zip"
```

Upload that ZIP to Shopify Files with its versioned filename. Update the CDN URL,
source commit and SHA-256 in `frontend/scripts/casework-release.json`. The PR
build validates the release. For a local server install, run
`node frontend/scripts/install-casework.mjs ./casework` from the host repository
after installing the frontend dependencies. Use a new destination directory for each release.

## Local startup

Start the local development workspace from the repository root.

```powershell
.\start.ps1
```

`start.ps1` launches the frontend for local development and offline UI testing.

## Production deployment

CI builds the app and publishes the following image tags to GitHub Container Registry.

- `ghcr.io/maliev-co-ltd/maliev.meshsplitter:main`
- `ghcr.io/maliev-co-ltd/maliev.meshsplitter:latest`
- commit SHA tags

CI also deploys the tested source to Cloud Run and checks service health. [Production deployment](docs/SHOPIFY_DEPLOYMENT.md)
