import { tr } from '../../lib/i18n';
import { Eye, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Field, Modal, Spinner } from '../../components/ui';
import { api, ApiError, useAction, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { chf, type DocumentKind, type Rental, type RentalSettingsData } from './shared';

/** Offerte oder Rechnung erstellen: Texte anpassen, Vorschau ansehen, dann erstellen */
export function IssueModal({ rental, kind, onClose, onDone }: { rental: Rental; kind: DocumentKind; onClose: () => void; onDone: (r: Rental) => void }) {
  const can = useCan();
  const { data: settings, error } = useApi<RentalSettingsData>('/api/settings/rental');
  const [texts, setTexts] = useState<{ intro: string; terms: string } | null>(null);
  const action = useAction();
  const offer = kind === 'offer';
  const label = offer ? tr('Offerte') : tr('Rechnung');
  const standard = settings && (offer ? { intro: settings.offerIntro, terms: settings.offerTerms } : { intro: settings.invoiceIntro, terms: settings.invoiceTerms });

  useEffect(() => {
    if (standard && !texts) setTexts(offer ? { intro: rental.offerIntro ?? standard.intro, terms: rental.offerTerms ?? standard.terms } : { intro: rental.invoiceIntro ?? standard.intro, terms: rental.invoiceTerms ?? standard.terms });
  }, [standard, texts, offer, rental]);

  /** Unveränderte Texte bleiben beim Standard, damit spätere Änderungen in den Einstellungen wirken */
  const saveTexts = () => {
    const intro = texts!.intro === standard!.intro ? null : texts!.intro;
    const terms = texts!.terms === standard!.terms ? null : texts!.terms;
    return api.patch<Rental>(`/api/rental/rentals/${rental.id}/texts`, offer ? { offerIntro: intro, offerTerms: terms } : { invoiceIntro: intro, invoiceTerms: terms });
  };

  const preview = () => {
    // Sofort öffnen: nach dem Warten würde der Browser das neue Fenster blockieren
    const tab = window.open('', '_blank');
    return action.run(async () => {
      try {
        await saveTexts();
        const url = `/api/rental/rentals/${rental.id}/preview?kind=${kind}`;
        const res = await fetch(url);
        if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.error ?? tr('Die Vorschau konnte nicht erstellt werden'));
        if (tab) tab.location.href = url;
        else throw new Error(tr('Der Browser hat das neue Fenster blockiert. Bitte Pop-ups für diese Seite erlauben.'));
      } catch (err) {
        tab?.close();
        throw err;
      }
    });
  };

  const issue = () =>
    action.run(async () => {
      await saveTexts();
      onDone(await api.post<Rental>(`/api/rental/rentals/${rental.id}/documents`, { kind }));
    });

  return (
    <Modal
      title={tr('{label} erstellen', { label })}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>{tr('Abbrechen')}</Button>
          <Button icon={Eye} disabled={!texts || action.busy} onClick={preview}>
            {tr('Vorschau')}
          </Button>
          <Button variant="primary" icon={FileText} busy={action.busy} disabled={!texts} onClick={issue}>
            {tr('{label} erstellen', { label })}
          </Button>
        </>
      }
    >
      {!texts || !settings ? (
        error ? (
          <Alert>{error.message}</Alert>
        ) : (
          <Spinner />
        )
      ) : (
        <div className="stack">
          <dl className="facts">
            <div>
              <dt>{tr('Kunde')}</dt>
              <dd>{rental.customer?.name ?? tr('fehlt noch')}</dd>
            </div>
            <div>
              <dt>{tr('Betrag')}</dt>
              <dd>{tr('CHF {total}', { total: chf(rental.total) })}</dd>
            </div>
            <div>
              <dt>{offer ? tr('Gültig') : tr('Zahlungsfrist')}</dt>
              <dd>{tr('{text} Tage', { text: offer ? settings.offerValidDays : settings.paymentDays })}</dd>
            </div>
          </dl>
          <p className="muted" style={{ margin: 0 }}>
            {offer
              ? rental.offerNumber
                ? tr('Die Offerte behält die Nummer {offerNumber}. Die bisherige Fassung bleibt gespeichert.', { offerNumber: rental.offerNumber })
                : tr('Die Offerte bekommt automatisch die nächste Nummer. Sie lässt sich später in neuer Fassung erstellen.')
              : tr('Die Rechnung bekommt die nächste Nummer und einen QR-Zahlteil. Positionen, Preise und Rabatt passt du vorher in der Materialliste an; danach sind sie gesperrt, bis die Rechnung storniert wird.')}
          </p>
          <Field label={tr('Einleitung')}>
            <textarea rows={5} value={texts.intro} onChange={(e) => setTexts({ ...texts, intro: e.target.value })} />
          </Field>
          <Field
            label={offer ? tr('Bedingungen und Schluss') : tr('Zahlungsbedingungen und Schluss')}
            hint={tr('Änderungen gelten nur für diese Vermietung. Werte in {{…}} werden beim Erstellen eingesetzt.')}
          >
            <textarea rows={8} value={texts.terms} onChange={(e) => setTexts({ ...texts, terms: e.target.value })} />
          </Field>
          <Alert>{action.error}</Alert>
          {/Einstellungen|settings/.test(action.error ?? '') && can('rental', 'settings') && <Link to="/settings/rental">{tr('Zu den Einstellungen der Vermietung')}</Link>}
        </div>
      )}
    </Modal>
  );
}
