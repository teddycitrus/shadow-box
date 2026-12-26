// Copies the LiteRT WASM runtime into client/public so the game never loads it from a CDN. The
// threaded build runs when the page is cross-origin isolated, the plain one otherwise, and the
// compat one on browsers without relaxed SIMD.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const src = 'node_modules/@litertjs/core/wasm';
const dst = 'client/public/litert';
if (!existsSync(src)) throw new Error(`missing ${src}, run npm install`);
mkdirSync(dst, { recursive: true });
for (const f of ['litert_wasm_threaded_internal', 'litert_wasm_internal', 'litert_wasm_compat_internal']) {
  for (const ext of ['js', 'wasm']) copyFileSync(`${src}/${f}.${ext}`, `${dst}/${f}.${ext}`);
}
