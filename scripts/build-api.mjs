// Bundles the Express app into a single ESM file for Vercel's Node runtime (api/index.js).
//
// WHY THE BANNER EXISTS:
// express and its dependencies (depd, body-parser, etc.) are CommonJS and call
// require("path"), require("fs"), etc. When esbuild bundles CJS code into an ESM file,
// those calls become a shim that throws: 'Dynamic require of "path" is not supported'.
// The banner gives the bundle a real `require`, `__filename` and `__dirname`.
// Do NOT remove it.
import { build } from 'esbuild';

const banner = [
  'import { createRequire as __unimousCreateRequire } from "module";',
  'import { fileURLToPath as __unimousFileURLToPath } from "url";',
  'import { dirname as __unimousDirname } from "path";',
  'const require = __unimousCreateRequire(import.meta.url);',
  'const __filename = __unimousFileURLToPath(import.meta.url);',
  'const __dirname = __unimousDirname(__filename);',
].join('\n');

await build({
  entryPoints: ['src/server/serverless.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: 'api/index.js',
  banner: { js: banner },
  logLevel: 'info',
});
