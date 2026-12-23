import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { ENV_PATH, env } from './env.ts';

if (!existsSync(ENV_PATH)) {
  writeFileSync(ENV_PATH, [
    `DATABASE_URL=${env.databaseUrl}`,
    `PORT=${env.port}`,
    '# 用來加密存在資料庫裡的 API 金鑰，換掉後要重新輸入金鑰',
    `APP_SECRET=${randomBytes(32).toString('hex')}`,
    '# 只有第一次從外部網址建立管理者帳號時才會用到；在這台電腦的 localhost 建立則不用',
    'APP_PASSWORD=',
    '',
  ].join('\n'), { mode: 0o600 });
  console.log('已建立 .env');
}

const url = new URL(env.databaseUrl);
const name = decodeURIComponent(url.pathname.slice(1));
url.pathname = '/postgres';
const admin = new pg.Client({ connectionString: url.href });
await admin.connect();
const exists = (await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount;
if (!exists) {
  await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
  console.log(`已建立資料庫 ${name}`);
}
await admin.end();

const { migrate, pool } = await import('./db.ts');
await migrate();
await pool.end();
console.log('資料表已就緒');
