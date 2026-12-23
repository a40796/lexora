import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ENV_PATH = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://localhost:5432/language_notes',
  port: Number(process.env.PORT ?? 4100),
  host: process.env.HOST ?? '127.0.0.1',
  timeZone: process.env.APP_TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  appSecret: process.env.APP_SECRET ?? '',
  appPassword: process.env.APP_PASSWORD ?? '',
};
