import { tr } from '../lib/i18n';
import { BookOpen, ExternalLink, HandCoins, KeyRound, LayoutGrid, LogOut, Menu, Mic, Music, Package, PanelLeftClose, PanelLeftOpen, Radio, Settings, Users, X, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { logoutFrom, useMe } from '../lib/auth';
import { confirmLeave } from '../lib/unsaved';
import { usePref } from '../lib/usePref';
import type { ToolKey } from '../lib/types';
import { Brand } from './Brand';
import { LanguageSwitch } from './LanguageSwitch';
import { Avatar, Button } from './ui';

export const TOOL_META: Record<ToolKey, { icon: LucideIcon; path: string; description: string }> = {
  livestream: { icon: Radio, path: '/livestream', description: tr('Streams aus dem Plan anlegen und verwalten') },
  podcast: { icon: Mic, path: '/podcast', description: tr('Predigten aus Streams schneiden und veröffentlichen') },
  visitors: { icon: Users, path: '/visitors', description: tr('Besucher erfassen und auswerten') },
  material: { icon: Package, path: '/material', description: tr('Technik-Material erfassen und Defekte melden') },
  rental: { icon: HandCoins, path: '/material?tab=rentals', description: tr('Material vermieten, Offerten und Rechnungen erstellen') },
  wiki: { icon: BookOpen, path: '/wiki', description: tr('Anleitungen schreiben und nachschlagen') },
  passwords: { icon: KeyRound, path: '/passwords', description: tr('Zugangsdaten sicher ablegen und teilen') },
};

/** Eigenständige Tools anderer Anbieter: nur ein Link, mit eigenem Login und ohne Rechte in kahal.tools */
const EXTERNAL_TOOLS: { name: string; url: string; icon: LucideIcon; description: string }[] = [
  { name: 'ProSong', url: 'https://prosong.ch/', icon: Music, description: tr('ProSong: Song-Verwaltung für Kirchen (öffnet in neuem Tab)') },
];

export function NavItem({ to, icon: Icon, children, end, active }: { to: string; icon: LucideIcon; children: ReactNode; end?: boolean; active?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-link ${isActive || active ? 'active' : ''}`} title={typeof children === 'string' ? children : undefined} onClick={(e) => !confirmLeave() && e.preventDefault()}>
      <Icon size={18} strokeWidth={1.8} />
      <span className="nav-text">{children}</span>
    </NavLink>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = usePref('nav.collapsed', false);
  const location = useLocation();
  // Die Vermietung ist ein Teil des Materials; einen eigenen Eintrag braucht nur, wer das Material selbst nicht sieht
  const visibleTools = me.tools.filter((t) => me.permissions[t.key]?.includes('view') && !(t.key === 'rental' && me.permissions.material?.includes('view')));
  const canSettings = me.user.isAdmin || Object.values(me.permissions).some((a) => a?.includes('settings'));

  const logout = () => logoutFrom(me.tenant);

  return (
    <div className={`app ${collapsed ? 'nav-collapsed' : ''}`}>
      <div className="mobile-bar">
        <Brand />
        <Button variant="ghost" icon={Menu} onClick={() => setOpen(true)} aria-label={tr('Menü öffnen')} />
      </div>
      <aside className={`sidebar ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
        <div className="row between" style={{ flexWrap: 'nowrap' }}>
          <Brand subtitle={me.tenant.name} />
          <Button variant="ghost" icon={X} className="sidebar-close" aria-label={tr('Menü schliessen')} />
        </div>
        <NavItem to="/" end icon={LayoutGrid}>
          {tr('Übersicht')}
        </NavItem>
        <div className="nav-section">{tr('Tools')}</div>
        {visibleTools.map((t) => (
          <NavItem key={t.key} to={TOOL_META[t.key].path} icon={TOOL_META[t.key].icon}>
            {t.label}
          </NavItem>
        ))}
        {EXTERNAL_TOOLS.map(({ name, url, icon: Icon, description }) => (
          <a key={url} className="nav-link" href={url} target="_blank" rel="noopener noreferrer" title={description}>
            <Icon size={18} strokeWidth={1.8} />
            <span className="nav-text">{name}</span>
            <ExternalLink className="nav-text nav-external" size={14} strokeWidth={1.8} aria-hidden="true" />
          </a>
        ))}
        {canSettings && (
          <>
            <div className="nav-section">{tr('Verwaltung')}</div>
            <NavItem to="/settings" icon={Settings} active={location.pathname.startsWith('/settings')}>
              {tr('Einstellungen')}
            </NavItem>
          </>
        )}
        <div className="nav-spacer" />
        <LanguageSwitch variant="nav" />
        <button type="button" className="nav-link nav-toggle" title={collapsed ? tr('Menü ausklappen') : tr('Menü einklappen')} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <PanelLeftOpen size={18} strokeWidth={1.8} /> : <PanelLeftClose size={18} strokeWidth={1.8} />}
          <span className="nav-text">{tr('Menü einklappen')}</span>
        </button>
        <div className="user-box">
          <Avatar name={me.user.name} url={me.user.avatarUrl} />
          <div className="nav-text" style={{ flex: 1, minWidth: 0 }}>
            <div className="name">{me.user.name}</div>
            <small>{me.user.isAdmin ? tr('Administrator') : tr('Mitarbeitende')}</small>
          </div>
          <Button variant="ghost" size="small" icon={LogOut} onClick={logout} title={tr('Abmelden')} aria-label={tr('Abmelden')} />
        </div>
      </aside>
      <main className="main">
        {me.tenant.demo && (
          <div className="demo-banner">
            <span>
              <b>{tr('Demo')}</b>{' '}{tr('Alle Daten sind erfunden, Änderungen werden nicht gespeichert.')}
            </span>
            <a href="/login">{tr('Eigene Gemeinde einrichten')}</a>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
