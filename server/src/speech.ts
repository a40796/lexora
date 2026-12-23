import { getSecret } from './settings.ts';
import { HttpError } from './templates.ts';
import { isAdmin } from './context.ts';
import { spendAi } from './usage.ts';

// 語音辨識也是可替換的：在這裡新增服務即可。標準發音目前由瀏覽器內建語音播放。
type Transcriber = (audio: Blob, filename: string, language: string) => Promise<string>;

const transcribers: Record<string, Transcriber> = {
  async openai(audio, filename, language) {
    const key = await getSecret('openai');
    if (!key) throw new HttpError(409, '語音辨識需要 OpenAI 金鑰，請到「AI 服務」設定');
    const form = new FormData();
    form.append('file', audio, filename);
    form.append('model', 'gpt-4o-mini-transcribe');
    form.append('language', language.split('-')[0]);
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60_000),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(502, `語音辨識失敗：${j?.error?.message ?? res.status}`);
    return String(j.text ?? '').trim();
  },
};

export async function transcribe(service: string, audio: Blob, filename: string, language: string) {
  const fn = transcribers[service];
  if (!fn) throw new HttpError(409, '目前的語音辨識在瀏覽器執行；要在伺服器辨識，請到「AI 服務」改選雲端服務');
  await spendAi();
  try { return await fn(audio, filename, language); } catch (e: any) {
    if (isAdmin()) throw e;
    console.error('語音辨識失敗', e.message);
    throw new HttpError(502, '語音辨識目前無法使用，請稍後再試');
  }
}
