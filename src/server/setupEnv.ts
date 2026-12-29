import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { join } from 'node:path';

const dir = fileURLToPath(import.meta.url);
dotenv.config({
  path: join(dir, '../../../.env'),
  // The file is optional, and a packaged install never has one.
  quiet: true,
});
