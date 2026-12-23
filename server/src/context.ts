import { AsyncLocalStorage } from 'node:async_hooks';

export interface User { id: number; email: string; name: string; role: 'admin' | 'user'; created_at: string }
const store = new AsyncLocalStorage<User>();

/** 在某個使用者的身分下執行；所有讀寫個人資料的程式都用 uid() 取得擁有者 */
export const runAs = <T>(user: User, fn: () => T) => store.run(user, fn);
export function me(): User {
  const u = store.getStore();
  // 漏了身分就直接失敗，不會讀到別人的資料
  if (!u) throw new Error('沒有使用者身分');
  return u;
}
export const uid = () => me().id;
export const isAdmin = () => me().role === 'admin';
