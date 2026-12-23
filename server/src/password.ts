// 管理者忘記密碼時，在這台電腦直接改：npm run password
import { one, pool, query } from './db.ts';
import { hashPassword } from './access.ts';

const ask = (label: string, hidden = true) => new Promise<string>((done) => {
  process.stdout.write(label);
  const { stdin } = process;
  let value = '';
  stdin.setRawMode(true); stdin.setEncoding('utf8'); stdin.resume();
  const onData = (chunk: string) => {
    for (const ch of chunk) {
      if (ch === '\u0003') { console.log(); process.exit(1); }
      if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); console.log(); return done(value); }
      if (ch === '\u007f') { if (value && !hidden) process.stdout.write('\b \b'); value = value.slice(0, -1); } else { value += ch; if (!hidden) process.stdout.write(ch); }
    }
  };
  stdin.on('data', onData);
});
const stop = (message: string) => { console.error(message); process.exit(1); };

if (!process.stdin.isTTY) stop('請直接在終端機執行 npm run password');
const email = (await ask('帳號 Email：', false)).trim().toLowerCase();
const user = await one<{ id: number }>('SELECT id FROM users WHERE lower(email) = $1', [email]);
if (!user) stop('找不到這個帳號');
const password = await ask('新的密碼（至少 10 個字，輸入時不會顯示）：');
if (password.length < 10 || password.length > 200) stop('密碼至少要 10 個字');
if (password !== await ask('再輸入一次：')) stop('兩次輸入不一樣，沒有變更');
await query('UPDATE users SET password_hash = $2 WHERE id = $1', [user!.id, await hashPassword(password)]);
await query('DELETE FROM sessions WHERE user_id = $1', [user!.id]);
await pool.end();
console.log('密碼已更新，所有裝置都需要重新登入。');
