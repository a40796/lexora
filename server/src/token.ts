// 管理 API token（給外部程式新增筆記用），在這台電腦執行：
//   npm run token -- create <email> [名稱]   建立，token 只會顯示這一次
//   npm run token -- list [email]            列出（不會顯示 token）
//   npm run token -- revoke <id>             撤銷
import { one, pool, query } from './db.ts';
import { hashApiToken, newApiToken } from './access.ts';

const stop = (message: string) => { console.error(message); process.exit(1); };
const [action, arg, ...rest] = process.argv.slice(2);

if (action === 'create') {
  const user = await one<{ id: number }>('SELECT id FROM users WHERE lower(email) = $1 AND NOT disabled', [String(arg ?? '').trim().toLowerCase()]);
  if (!user) stop('找不到這個帳號，或帳號已停用。用法：npm run token -- create <email> [名稱]');
  const name = rest.join(' ').trim().slice(0, 40);
  const token = newApiToken();
  const row = await one<{ id: number }>('INSERT INTO api_tokens (user_id, name, token_hash) VALUES ($1, $2, $3) RETURNING id', [user!.id, name, hashApiToken(token)]);
  console.log(`已建立 token #${row!.id}${name ? `（${name}）` : ''}，只會顯示這一次，請立刻存起來：\n\n${token}\n\n這組 token 只能用來新增筆記：POST /api/notes，標頭 Authorization: Bearer <token>`);
} else if (action === 'list') {
  const rows = await query(
    `SELECT t.id, u.email, t.name, t.created_at, t.last_used_at FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE $1::text = '' OR lower(u.email) = $1 ORDER BY t.id`,
    [String(arg ?? '').trim().toLowerCase()]);
  if (!rows.length) console.log('沒有 token');
  for (const r of rows) console.log(`#${r.id}  ${r.email}  ${r.name || '（沒有名稱）'}  建立 ${new Date(r.created_at).toLocaleString('sv-SE')}  最後使用 ${r.last_used_at ? new Date(r.last_used_at).toLocaleString('sv-SE') : '從未'}`);
} else if (action === 'revoke') {
  const id = Number(arg);
  if (!Number.isInteger(id)) stop('用法：npm run token -- revoke <id>');
  const done = await query('DELETE FROM api_tokens WHERE id = $1 RETURNING id', [id]);
  console.log(done.length ? `已撤銷 token #${id}` : `找不到 token #${id}`);
} else stop('用法：npm run token -- create <email> [名稱] | list [email] | revoke <id>');

await pool.end();
