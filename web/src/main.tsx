import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router';
import '@fontsource-variable/inter';
import './styles.css';
import { Brand, Icon, LangSwitch, SharedProvider, useLoad, useShared } from './ui.tsx';
import { api, type Stats } from './api.ts';
import { Today } from './pages/Today.tsx';
import { Notebook } from './pages/Notebook.tsx';
import { NoteEdit, NotePage } from './pages/Note.tsx';
import { Review } from './pages/Review.tsx';
import { Pick, Train } from './pages/Train.tsx';
import { StatsPage } from './pages/Stats.tsx';
import { Templates } from './pages/Templates.tsx';
import { AiSettings, LineSettings, SettingsHome } from './pages/Settings.tsx';
import { AccountPage, UsersPage } from './pages/Account.tsx';
import { Listening, Pronounce, Speaking } from './pages/Practice.tsx';
import { TrashToast } from './trash.tsx';
import { WordCard } from './words.tsx';
import { tr } from './i18n.ts';

function Sidebar() {
  const { settings } = useShared();
  const { pathname } = useLocation();
  const { data } = useLoad(() => api<Stats>('/stats'), [pathname]);
  const admin = settings.user.role === 'admin';
  return (
    <aside className="sidebar">
      <Brand />
      <nav aria-label={tr('主選單')}>
        <NavLink to="/" end><Icon name="home" size={20} />{tr('今日')}</NavLink>
        <NavLink to="/notes"><Icon name="book" size={20} />{tr('筆記本')}</NavLink>
        <NavLink to="/review"><Icon name="cards" size={20} />{tr('複習')}{!!data?.totals.due && <b>{data.totals.due}</b>}</NavLink>
        <NavLink to="/stats"><Icon name="chart" size={20} />{tr('學習進度')}</NavLink>
        <small>{tr('練習')}</small>
        <NavLink to="/pronounce"><Icon name="mic" size={20} />{tr('發音#nav')}</NavLink>
        <NavLink to="/speaking"><Icon name="chat" size={20} />{tr('口說')}</NavLink>
        <NavLink to="/listening"><Icon name="ear" size={20} />{tr('聽力')}</NavLink>
        <small>{tr('設定')}</small>
        <NavLink to="/templates"><Icon name="layout" size={20} />{tr('筆記格式')}</NavLink>
        {admin && <NavLink to="/settings/ai"><Icon name="spark" size={20} />{tr('AI 服務')}</NavLink>}
        <NavLink to="/settings/line"><Icon name="link" size={20} />{tr('LINE 連結')}</NavLink>
        {admin && <NavLink to="/settings/users"><Icon name="users" size={20} />{tr('使用者')}</NavLink>}
        <NavLink to="/settings" end><Icon name="gear" size={20} />{tr('一般')}</NavLink>
      </nav>
      <LangSwitch />
      <div className="provider-box"><small className="break">{settings.user.email}</small><Link to="/settings/account">{tr('帳號#nav')}</Link></div>
    </aside>
  );
}
const Tabs = () => (
  <nav className="tabs" aria-label={tr('主選單')}>
    <NavLink to="/" end><i><Icon name="home" size={22} /></i>{tr('今日')}</NavLink>
    <NavLink to="/notes"><i><Icon name="book" size={22} /></i>{tr('筆記本')}</NavLink>
    <NavLink to="/review"><i><Icon name="cards" size={22} /></i>{tr('複習')}</NavLink>
    <NavLink to="/stats"><i><Icon name="chart" size={22} /></i>{tr('進度')}</NavLink>
  </nav>
);

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <SharedProvider>
      <div className="shell">
        <Sidebar />
        <Routes>
          <Route path="/" element={<Today />} />
          <Route path="/notes" element={<Notebook />} />
          <Route path="/notes/new" element={<NoteEdit />} />
          <Route path="/notes/:id" element={<NotePage />} />
          <Route path="/notes/:id/edit" element={<NoteEdit />} />
          <Route path="/review" element={<Review />} />
          <Route path="/review/pick" element={<Pick />} />
          <Route path="/review/train" element={<Train />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/templates" element={<Templates />} />
          <Route path="/settings" element={<SettingsHome />} />
          <Route path="/settings/ai" element={<AiSettings />} />
          <Route path="/settings/account" element={<AccountPage />} />
          <Route path="/settings/users" element={<UsersPage />} />
          <Route path="/settings/line" element={<LineSettings />} />
          <Route path="/pronounce" element={<Pronounce />} />
          <Route path="/speaking" element={<Speaking />} />
          <Route path="/listening" element={<Listening />} />
          <Route path="*" element={<main className="page"><h1>{tr('找不到頁面')}</h1><Link to="/">{tr('回首頁')}</Link></main>} />
        </Routes>
        <Tabs />
        <TrashToast />
        <WordCard />
      </div>
    </SharedProvider>
  </BrowserRouter>,
);
