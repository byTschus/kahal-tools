import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { BookUser, Building2, CalendarDays, HandCoins, Mic, Package, Radio, Users, UsersRound, type LucideIcon } from 'lucide-react';
import { PageHeader, Tabs } from '../../components/ui';
import { Workspace } from '../../components/Workspace';
import { confirmLeave } from '../../lib/unsaved';
import { useWide } from '../../lib/useWide';
import { useCan, useMe } from '../../lib/auth';
import { GroupsSettings } from './GroupsSettings';
import { LivestreamSettings } from './LivestreamSettings';
import { PlanningSettings } from './PlanningSettings';
import { PodcastSettings } from './PodcastSettings';
import { TenantSettings } from './TenantSettings';
import { UsersSettings } from './UsersSettings';
import { VisitorSettings } from './VisitorSettings';
import { MaterialSettings } from './MaterialSettings';
import { RentalSettings } from './RentalSettings';

type TabKey = 'users' | 'groups' | 'planning' | 'livestream' | 'podcast' | 'visitors' | 'material' | 'rental' | 'tenant';

const ICONS: Record<TabKey, LucideIcon> = {
  users: Users,
  groups: UsersRound,
  planning: CalendarDays,
  livestream: Radio,
  podcast: Mic,
  visitors: BookUser,
  material: Package,
  rental: HandCoins,
  tenant: Building2,
};
const NAV: { label: string; keys: TabKey[] }[] = [
  { label: 'Personen', keys: ['users', 'groups'] },
  { label: 'Tools', keys: ['livestream', 'podcast', 'visitors', 'material', 'rental'] },
  { label: 'Gemeinde', keys: ['planning', 'tenant'] },
];

export function SettingsPage() {
  const { me } = useMe();
  const can = useCan();
  const navigate = useNavigate();
  const { tab } = useParams();
  const admin = me.user.isAdmin;

  const wide = useWide(1100);

  const tabs: { key: TabKey; label: string; visible: boolean }[] = [
    { key: 'users', label: 'Benutzer', visible: admin },
    { key: 'groups', label: 'Gruppen', visible: admin },
    { key: 'planning', label: 'Planungstool', visible: admin },
    { key: 'livestream', label: 'Livestream', visible: can('livestream', 'settings') },
    { key: 'podcast', label: 'Podcast', visible: can('podcast', 'settings') },
    { key: 'visitors', label: 'Besucherzähler', visible: can('visitors', 'settings') },
    { key: 'material', label: 'Material', visible: can('material', 'settings') },
    { key: 'rental', label: 'Vermietung', visible: can('rental', 'settings') },
    { key: 'tenant', label: 'Gemeinde', visible: admin },
  ];
  const visible = tabs.filter((t) => t.visible);
  if (!visible.length) return <Navigate to="/" replace />;
  const current = (visible.find((t) => t.key === tab) ?? visible[0]).key;
  const go = (key: TabKey) => key !== current && confirmLeave() && navigate(`/settings/${key}`);

  return (
    <>
      <PageHeader title="Einstellungen" description="Benutzer, Rechte und die Einstellungen der einzelnen Tools." />
      <div className={wide ? 'settings-layout' : undefined}>
        {wide ? (
          <nav className="settings-nav" aria-label="Einstellungen">
            {NAV.map((group) => {
              const items = group.keys.flatMap((k) => visible.filter((t) => t.key === k));
              if (!items.length) return null;
              return (
                <div key={group.label}>
                  <div className="nav-section">{group.label}</div>
                  {items.map((t) => {
                    const Icon = ICONS[t.key];
                    return (
                      <button key={t.key} type="button" className={`rail-item ${t.key === current ? 'active' : ''}`} aria-current={t.key === current ? 'page' : undefined} onClick={() => go(t.key)}>
                        <Icon size={16} />
                        <span className="rail-label">{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        ) : (
          <Tabs variant="underline" tabs={visible} value={current} onChange={go} />
        )}
        <Workspace key={current}>
          {current === 'users' && <UsersSettings />}
          {current === 'groups' && <GroupsSettings />}
          {current === 'planning' && <PlanningSettings />}
          {current === 'livestream' && <LivestreamSettings />}
          {current === 'podcast' && <PodcastSettings />}
          {current === 'visitors' && <VisitorSettings />}
          {current === 'material' && <MaterialSettings />}
          {current === 'rental' && <RentalSettings />}
          {current === 'tenant' && <TenantSettings />}
        </Workspace>
      </div>
    </>
  );
}
