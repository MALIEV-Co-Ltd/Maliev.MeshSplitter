import { copyFile } from 'node:fs/promises';
import { basename } from 'node:path';

const shared = new URL('../../frontend/src/assets/', import.meta.url);
const assets = [
  'trefoil-cycle.mp4',
  'fonts/NotoSans.ttf',
  'fonts/NotoSansThai.ttf',
  'logos/maliev-wordmark-black.svg',
];
for (const asset of assets) {
  await copyFile(new URL(asset, shared), new URL('public/' + basename(asset), import.meta.url));
}
