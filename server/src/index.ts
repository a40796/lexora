import { APP_NAME } from '../../brand.ts';
import { env } from './env.ts';
import { migrate } from './db.ts';
import { createApp } from './app.ts';
import { startReminder } from './line.ts';
import { warmUp } from './ai.ts';

await migrate();

createApp().listen(env.port, env.host, () => console.log(`${APP_NAME} API：http://localhost:${env.port}`));
startReminder();
const warm = () => warmUp().catch((e) => console.error('AI 預先登入失敗', e.message));
warm(); setInterval(warm, 10 * 60_000);
