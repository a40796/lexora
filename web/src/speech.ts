import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Settings } from './api.ts';
import { tr } from './i18n.ts';

export const canSpeak = 'speechSynthesis' in window;
const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

/** 用瀏覽器內建語音播放；播完或被中斷時 resolve。 */
export function speak(text: string, lang: string, rate = 1) {
  return new Promise<void>((done) => {
    if (!canSpeak) return done();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang; u.rate = rate;
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => x.lang.replace('_', '-') === lang) ?? voices.find((x) => x.lang.startsWith(lang.split('-')[0]));
    if (v) u.voice = v;
    u.onend = u.onerror = () => done();
    speechSynthesis.speak(u);
  });
}
/** 語音清單可能還沒載入，這時不當作缺少 */
export const hasVoice = (lang: string) => {
  const all = canSpeak ? speechSynthesis.getVoices() : [];
  return !all.length || all.some((v) => v.lang.split(/[-_]/)[0] === lang.split('-')[0]);
};
export const stopSpeaking = () => { if (canSpeak) speechSynthesis.cancel(); };

/** 按一下開始、再按一下停止；辨識完成後以文字回呼。服務由設定決定。 */
export function useListener(stt: Settings['general']['stt'], lang: string, onText: (t: string) => void) {
  const [state, setState] = useState<'idle' | 'listening' | 'working'>('idle');
  const [error, setError] = useState('');
  const stopRef = useRef<() => void>(null);
  const alive = useRef(true);
  const cb = useRef(onText);
  cb.current = onText;
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopRef.current?.(); stopSpeaking(); }; }, []);

  const start = useCallback(async () => {
    setError(''); stopSpeaking();
    if (stt === 'browser') {
      if (!Recognition) return setError(tr('這個瀏覽器不支援語音辨識，請改用 Chrome 或 Safari，或到「AI 服務」改用雲端語音辨識。'));
      const r = new Recognition();
      let heard = '', failed = '';
      r.lang = lang; r.interimResults = false; r.continuous = false;
      r.onresult = (e: any) => { heard = Array.from(e.results as any[]).map((x) => x[0].transcript).join(' '); };
      r.onerror = (e: any) => { failed = ({ 'not-allowed': tr('沒有麥克風權限，請在瀏覽器設定中允許。'), 'no-speech': tr('沒有聽到聲音，請再試一次。'), network: tr('語音辨識服務連線失敗。'), 'language-not-supported': tr('這個瀏覽器無法辨識這個語言，請到「AI 服務」改用雲端語音辨識。') } as Record<string, string>)[e.error] ?? tr('語音辨識失敗，請再試一次。'); };
      r.onend = () => {
        if (!alive.current) return;
        setState('idle');
        if (heard) cb.current(heard); else setError(failed || tr('沒有聽到聲音，請再試一次。'));
      };
      stopRef.current = () => r.stop();
      r.start(); setState('listening');
      return;
    }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { return setError(tr('無法使用麥克風，請確認權限（非本機網址需要 HTTPS）。')); }
    const rec = new MediaRecorder(stream), chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!alive.current) return;
      setState('working');
      try {
        const form = new FormData();
        form.append('audio', new Blob(chunks, { type: rec.mimeType }), 'voice');
        form.append('language', lang);
        const { text } = await api<{ text: string }>('/transcribe', 'POST', form);
        if (alive.current) { if (text) cb.current(text); else setError(tr('沒有聽到聲音，請再試一次。')); }
      } catch (e: any) { if (alive.current) setError(e.message); }
      if (alive.current) setState('idle');
    };
    stopRef.current = () => rec.state !== 'inactive' && rec.stop();
    rec.start(); setState('listening');
  }, [stt, lang]);

  return { state, error, toggle: () => (state === 'listening' ? stopRef.current?.() : state === 'idle' ? start() : undefined) };
}
