import { useState } from 'react';
import { api, langName, type Field, type FieldType, type Template } from '../api.ts';
import { ErrorText, Icon, Page, Switch, useAction, useShared } from '../ui.tsx';
import { tr } from '../i18n.ts';

const TYPES: Record<FieldType, string> = { text: tr('文字'), longtext: tr('長文字'), phonetic: tr('音標 / 讀音'), examples: tr('例句（含翻譯）'), tags: tr('標籤'), list: tr('清單'), image: tr('圖片網址') };
const blank = (): Template => ({ id: 0, name: '', language: null, kind: 'word', ai_prompt: '用繁體中文解釋。', fields: [{ key: 'title', name: tr('單字'), type: 'text', ai: false, title: true }, { key: 'meaning', name: tr('意思'), type: 'text', ai: true }] });

export function Templates() {
  const { settings, templates, reloadTemplates } = useShared();
  const [t, setT] = useState<Template>(templates[0] ?? blank());
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, run, setError } = useAction();
  const change = (p: Partial<Template>) => { setT({ ...t, ...p }); setDirty(true); setSaved(false); };
  const field = (i: number, p: Partial<Field>) => change({ fields: t.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const move = (i: number, d: number) => { const f = [...t.fields]; [f[i], f[i + d]] = [f[i + d], f[i]]; change({ fields: f }); };
  const open = (x: Template) => { if (dirty && !confirm(tr('還有未儲存的修改，要放棄嗎？'))) return; setT(x); setDirty(false); setSaved(false); setError(''); };
  const save = () => run(async () => {
    const r = await api<Template>(t.id ? `/templates/${t.id}` : '/templates', t.id ? 'PUT' : 'POST', t);
    await reloadTemplates(); setT(r); setDirty(false); setSaved(true);
  });
  const remove = () => confirm(tr('確定刪除範本「{0}」？', t.name)) && run(async () => { await api(`/templates/${t.id}`, 'DELETE'); await reloadTemplates(); setT(templates.find((x) => x.id !== t.id)!); setDirty(false); });

  return (
    <Page title={tr('筆記格式')} back="/settings" narrow right={<>{saved && <span className="ok-text">{tr('已儲存')}</span>}<button className="btn primary small" disabled={busy || !dirty} onClick={save}>{tr('儲存')}</button></>}>
      <div className="chips">{templates.map((x) => <button key={x.id} className="chip" aria-pressed={x.id === t.id} onClick={() => open(x)}>{tr(x.name)}</button>)}<button className="chip add" onClick={() => open(blank())}>{tr('＋ 新範本')}</button></div>
      <ErrorText>{error}</ErrorText>
      <section className="card">
        <label className="field">{tr('範本名稱')}<input value={t.name} onChange={(e) => change({ name: e.target.value })} maxLength={60} /></label>
        <div className="row"><label className="field">{tr('語言')}<select value={t.language ?? ''} onChange={(e) => change({ language: e.target.value || null })}><option value="">{tr('跟隨學習語言')}</option>{[...new Set([...settings.general.languages, ...(t.language ? [t.language] : [])])].map((k) => <option key={k} value={k}>{langName(k)}</option>)}</select></label>
          <label className="field">{tr('適用於')}<select value={t.kind} onChange={(e) => change({ kind: e.target.value as Template['kind'] })}><option value="word">{tr('單字、片語')}</option><option value="sentence">{tr('句子')}</option></select></label></div>
      </section>
      <div className="row between"><h2>{tr('欄位')}</h2><small>{tr('AI 自動填寫')}</small></div>
      <div className="card list">
        {t.fields.map((f, i) => (
          <div key={f.key} className="tpl-field">
            <div className="move"><button className="icon-btn" aria-label={tr('{0} 上移', f.name)} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={16} /></button><button className="icon-btn" aria-label={tr('{0} 下移', f.name)} disabled={i === t.fields.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={16} /></button></div>
            <div className="tpl-inputs"><input aria-label={tr('欄位名稱')} value={f.name} onChange={(e) => field(i, { name: e.target.value })} />
              {f.title ? <small>{tr('標題 · 必填')}</small> : <select aria-label={tr('{0} 類型', f.name)} value={f.type} onChange={(e) => field(i, { type: e.target.value as FieldType, ...(e.target.value === 'image' && { ai: false }) })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</div>
            {!f.title && <><Switch on={f.ai} label={tr('{0} 由 AI 自動填寫', f.name)} disabled={f.type === 'image'} onChange={(ai) => field(i, { ai })} /><button className="icon-btn" aria-label={tr('移除 {0}', f.name)} onClick={() => change({ fields: t.fields.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button></>}
          </div>
        ))}
        <div><button className="link" onClick={() => change({ fields: [...t.fields, { key: `c_${Date.now().toString(36)}`, name: tr('新欄位'), type: 'text', ai: true }] })}>{tr('＋ 新增欄位')}</button></div>
      </div>
      <label className="field">{tr('給 AI 的指示')}<textarea rows={4} value={t.ai_prompt} onChange={(e) => change({ ai_prompt: e.target.value })} /></label>
      <small>{tr('修改只影響之後產生的內容；移除欄位時，舊筆記裡的資料會保留但不顯示。')}</small>
      {t.id > 0 && templates.length > 1 && <button className="btn danger" disabled={busy} onClick={remove}>{tr('刪除這個範本')}</button>}
    </Page>
  );
}
