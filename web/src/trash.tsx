import { useEffect, useSyncExternalStore } from 'react';
import { api, type Note } from './api.ts';
import { Icon } from './ui.tsx';
import { tr } from './i18n.ts';

/** 刪除後先從畫面拿掉，過幾秒才真的刪；這段時間可以復原。關掉頁面時會立刻送出 */
const WAIT = 7000;
type Trash = { hidden: ReadonlySet<number>; note?: Note; error: string; /** 每次真的刪掉就加一，讓清單與數量重新載入 */ version: number };
let state: Trash = { hidden: new Set(), error: '', version: 0 };
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const set = (next: Partial<Trash>) => { state = { ...state, ...next }; listeners.forEach((f) => f()); };
const without = (id: number) => new Set([...state.hidden].filter((x) => x !== id));

async function flush() {
  const { note } = state;
  clearTimeout(timer);
  if (!note) return;
  set({ note: undefined });
  try { await api(`/notes/${note.id}`, 'DELETE'); set({ version: state.version + 1 }); }
  catch (e: any) { set({ hidden: without(note.id), error: tr('「{0}」沒有刪除：{1}', note.title, e.message) }); }
}
export function removeNote(note: Note) {
  if (state.hidden.has(note.id)) return;
  flush();
  set({ note, hidden: new Set([...state.hidden, note.id]), error: '' });
  timer = setTimeout(flush, WAIT);
}
function undo() {
  clearTimeout(timer);
  if (state.note) set({ note: undefined, hidden: without(state.note.id) });
}
export const useTrash = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => state);

export function TrashToast() {
  const { note, error } = useTrash();
  useEffect(() => {
    const leave = () => { if (state.note) { fetch(`/api/notes/${state.note.id}`, { method: 'DELETE', keepalive: true }); clearTimeout(timer); set({ note: undefined }); } };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);
  return <div className="toast-area" role="status">{(note || error) && <div className="toast"><span>{note ? tr('已刪除「{0}」', note.title) : error}</span>
    {note ? <button type="button" onClick={undo}>{tr('復原')}</button> : <button type="button" aria-label={tr('關閉#nav')} onClick={() => set({ error: '' })}><Icon name="close" size={18} /></button>}</div>}</div>;
}
export const DeleteButton = ({ note, tiny }: { note: Note; tiny?: boolean }) => (
  <button type="button" className={tiny ? 'copy tiny del' : 'copy del'} aria-label={tr('刪除「{0}」', note.title)} title={tr('刪除「{0}」', note.title)} onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeNote(note); }}><Icon name="trash" size={tiny ? 14 : 18} /></button>
);
