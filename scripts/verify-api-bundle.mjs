import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const apiBundlePath = path.resolve(__dirname, '../api/index.js');
const EXPECTED_MARKER = 'rooms-v2-db-errors-503';

if (!fs.existsSync(apiBundlePath)) {
  console.error(`\x1b[31m[verify-api-bundle] ERROR: Bundle file not found at ${apiBundlePath}\x1b[0m`);
  process.exit(1);
}

const content = fs.readFileSync(apiBundlePath, 'utf8');

if (!content.includes(EXPECTED_MARKER)) {
  console.error(`\x1b[31m[verify-api-bundle] ERROR: api/index.js is missing expected marker: "${EXPECTED_MARKER}"\x1b[0m`);
  process.exit(1);
}

console.log(`\x1b[32m[verify-api-bundle] SUCCESS: api/index.js verified with marker "${EXPECTED_MARKER}"\x1b[0m`);
process.exit(0);
