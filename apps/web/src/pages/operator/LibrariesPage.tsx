import { rich, tr } from '../../lib/i18n';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, PageHeader, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { FindingsTable, PackagesTable, VersionBadge, type SecurityState } from './security';

export function LibrariesPage() {
  const { data, error, loading, setData } = useApi<SecurityState | null>('/api/operator/libraries');
  const action = useAction();
  const check = () => void action.run(async () => setData(await api.post<SecurityState>('/api/operator/libraries/check')));

  if (error) return <Alert>{error.message}</Alert>;
  if (loading && data === undefined) return <Spinner />;

  const node = data?.node;
  const findings = data?.findings.filter((f) => f.scope !== 'worker') ?? [];
  const workerFindings = (data?.findings.length ?? 0) - findings.length;
  return (
    <>
      <PageHeader title={tr('Libraries')} description={data?.checkedAt ? tr('Was auf diesem Server installiert ist. Zuletzt geprüft: {checkedAt}', { checkedAt: fmtDate(data.checkedAt) }) : tr('Was auf diesem Server installiert ist.')}>
        <Button icon={RefreshCw} busy={action.busy} onClick={check}>
          {tr('Jetzt prüfen')}
        </Button>
      </PageHeader>
      <Alert>{action.error}</Alert>
      {!data ? (
        <Alert kind="info">{tr('Es wurde noch nicht geprüft. Der Zeitplan prüft einmal täglich, mit „Jetzt prüfen“ geht es sofort.')}</Alert>
      ) : (
        <>
          {data.error && (
            <Alert kind="warning">
              {tr('Die Prüfung vom {triedAt} ist fehlgeschlagen: {error}. {text}', { triedAt: fmtDate(data.triedAt), error: data.error, text: data.checkedAt ? tr('Angezeigt wird das letzte Ergebnis, neue Sicherheitslücken können fehlen.') : tr('Ob es Sicherheitslücken gibt, ist nicht bekannt.') })}
            </Alert>
          )}
          {workerFindings > 0 && (
            <Alert kind="warning">
              {rich('Beim Podcast-Worker gibt es {text}: siehe {link}.', { text: workerFindings === 1 ? tr('eine Meldung') : `${workerFindings} Meldungen`, link: <Link to="/operator/worker">{tr('Worker-Server')}</Link> })}
            </Alert>
          )}
          {data.checkedAt && (
            <Card title={tr('Sicherheitslücken')}>
              {!findings.length ? (
                <p className="muted" style={{ margin: 0 }}>
                  {tr('Keine bekannten Sicherheitslücken in den installierten Versionen.')}
                </p>
              ) : (
                <>
                  <p className="muted" style={{ marginTop: 0 }}>
                    {tr('Gemeldet wird jede bekannte Lücke in einer installierten Version. Ob kahal.tools den betroffenen Teil überhaupt benutzt, zeigt erst die verlinkte Meldung.')}
                  </p>
                  <FindingsTable findings={findings} />
                </>
              )}
            </Card>
          )}
          <Card title={tr('Verwendete Libraries')}>
            <p className="muted" style={{ marginTop: 0 }}>
              {rich('Aktualisiert wird im Code, mit Tests und einem neuen Deploy. Der Podcast-Worker steht unter {link}.', { link: <Link to="/operator/worker">{tr('Worker-Server')}</Link> })}
            </p>
            <PackagesTable
              rows={data.packages}
              first={
                node && (
                  <tr>
                    <td>
                      <span className="cell-title">Node.js</span>
                      <div className="cell-sub">{tr('Wird beim Hosting eingestellt')}</div>
                    </td>
                    <td>{node.installed.replace(/^v/, '')}</td>
                    <td>
                      {node.latest?.replace(/^v/, '') ?? '–'}
                      {node.lts && node.lts !== node.latest && <div className="cell-sub">{tr('neuste LTS: {value}', { value: node.lts.replace(/^v/, '') })}</div>}
                    </td>
                    <td>
                      <VersionBadge installed={node.installed} latest={node.latest} />
                    </td>
                    <td>
                      <small>{tr('Server')}</small>
                    </td>
                  </tr>
                )
              }
            />
          </Card>
        </>
      )}
    </>
  );
}
