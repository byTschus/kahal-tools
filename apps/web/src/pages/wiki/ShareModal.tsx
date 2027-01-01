import { tr } from '../../lib/i18n';
import { Globe, RefreshCw } from 'lucide-react';
import { CopyField } from '../../components/CopyField';
import { Alert, Button, ConfirmButton, Modal } from '../../components/ui';
import { api, useAction } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import type { WikiPageDetail } from './types';

/** Öffentlichen Link einer Seite erstellen, kopieren, erneuern oder sperren */
export function ShareModal({ page, onClose, onChanged }: { page: WikiPageDetail; onClose: () => void; onChanged: () => void }) {
  const action = useAction();
  const run = (method: 'put' | 'del', query = '') =>
    void action.run(async () => {
      if (method === 'put') await api.put(`/api/wiki/pages/${page.id}/share${query}`, {});
      else await api.del(`/api/wiki/pages/${page.id}/share`);
      onChanged();
    });

  return (
    <Modal title={tr('Öffentlicher Link')} onClose={onClose}>
      <Alert>{action.error}</Alert>
      {page.shareUrl ? (
        <>
          <p className="muted" style={{ margin: 0 }}>
            {tr('Wer diesen Link hat, kann „{title}“ ohne Anmeldung lesen, mit Bildern, Diagrammen und Anhängen. Es ist immer die aktuelle Fassung zu sehen. Links auf andere Wiki-Seiten erscheinen dort als normaler Text.', { title: page.title })}
          </p>
          <CopyField value={page.shareUrl} />
          {page.sharedAt && (
            <small className="muted">
              {tr('Erstellt am {sharedAt}{text}', { sharedAt: fmtDate(page.sharedAt, false), text: page.sharedBy ? ` ${tr('von {name}', { name: page.sharedBy })}` : '' })}
            </small>
          )}
          <div className="row">
            <ConfirmButton icon={RefreshCw} question={tr('Neuen Link erzeugen? Der bisherige Link funktioniert danach nicht mehr.')} onConfirm={async () => run('put', '?renew=1')}>
              {tr('Neuer Link')}
            </ConfirmButton>
            <ConfirmButton question={tr('Link sperren? Die Seite ist danach nur noch nach der Anmeldung lesbar.')} onConfirm={async () => run('del')}>
              {tr('Link sperren')}
            </ConfirmButton>
          </div>
        </>
      ) : (
        <>
          <p className="muted" style={{ margin: 0 }}>
            {tr('Mit einem öffentlichen Link kann jede Person diese Anleitung lesen, auch ohne Konto bei kahal.tools, etwa Gastmusiker oder neue Mitarbeitende. Bearbeiten können sie nichts. Der Link enthält einen zufälligen Schlüssel, ist nicht erratbar und erscheint nicht in Suchmaschinen. Du kannst ihn jederzeit sperren.')}
          </p>
          <Alert kind="warning">{tr('Prüfe vorher, dass auf der Seite und in ihren Bildern und Anhängen keine Passwörter oder vertraulichen Angaben stehen.')}</Alert>
          <div>
            <Button variant="primary" icon={Globe} busy={action.busy} onClick={() => run('put')}>
              {tr('Link erstellen')}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
