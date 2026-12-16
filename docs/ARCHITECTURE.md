# Architektur

```
 Browser ──HTTPS──▶  Node.js-Server (Infomaniak Node.js-Hosting)  ◀──HTTPS (Pull)── Podcast-Worker (Infomaniak Public Cloud)
                      │  Express-API + React-Frontend                                │  yt-dlp + ffmpeg (Docker)
                      │  Scheduler (Zuschauer, Jobs, Automatiken)                     │
                      ▼                                                              ▼
                   MySQL/MariaDB                                              FTP / Podcast-Hosting
                      ▲
   Planning Center API · ChurchTools API (pro Gemeinde) · YouTube Data API
```

## Mandantenfähigkeit

* Jede Gemeinde ist ein `Tenant`. Er wird beim ersten Login anhand der **Organisation im Planungstool** (`planningProvider` + `externalOrgId`) angelegt.
* Alle Tabellen hängen am Tenant; jede API-Abfrage filtert nach dem Tenant des angemeldeten Benutzers.
* Zugangsdaten (OAuth-Tokens, FTP-Passwörter) werden mit AES-256-GCM verschlüsselt gespeichert (`ENCRYPTION_KEY`).

## Login & Benutzer

0. OAuth-App-Zugangsdaten (Client ID/Secret) gibt es nur einmal pro Anbieter in der `.env` (`PCO_*`, `GOOGLE_*`, `services/oauthApps.ts`). Login: `/auth/pco/login` erkennt die Gemeinde am Planning-Center-Konto und legt neue Gemeinden an; der Login-Link `/login/<slug>` prüft zusätzlich die Zugehörigkeit. Jedes Token merkt sich die `clientId` der ausstellenden App; früher pro Gemeinde gespeicherte Apps (Tabelle `OAuthApp`) dienen bei Planning Center und Google nur noch zum Erneuern alter Tokens. Ausnahme ChurchTools, siehe unten.
1. „Mit Planning Center anmelden“ → OAuth → `/auth/pco/callback`
2. Organisation + Person werden abgefragt (`/people/v2`, `/people/v2/me`)
3. Neue Organisation → Tenant + Admin. Bekannte Organisation → eingeladene Person wird aktiv, unbekannte Person wird `pending` (Zugangsanfrage).
4. Session: signiertes HttpOnly-Cookie (JWT). Zustandslos → mehrere Server-Instanzen möglich.

Die PCO-Tokens jedes Benutzers werden gespeichert und automatisch erneuert. Abfragen an PCO laufen **im Namen des Benutzers** – jeder sieht nur, was er auch in PCO sehen darf.

### ChurchTools

* Jede Gemeinde hat eine eigene Instanz und einen eigenen OAuth-Client (`appPerTenant`). `Tenant.externalOrgId` ist der Rechnername (`gemeinde.church.tools`), Client-ID und verschlüsseltes Secret liegen in `OAuthApp`. `planningAppFor()` liefert die passende App samt Adresse.
* Ablauf (`routes/auth.ts`): `POST /auth/churchtools/lookup` (Adresse → Gemeinde vorhanden?), dann `/auth/churchtools/login?tenant=<slug>` oder `POST /auth/churchtools/setup`. Bei der Einrichtung stehen die Zugangsdaten verschlüsselt im OAuth-State-Cookie; Gemeinde und `OAuthApp` entstehen erst nach gelungener Anmeldung. Für eine bestehende Gemeinde darf nur ein aktiver Administrator sie ersetzen (`assertMaySetUp`).
* OAuth mit Scope `api` und PKCE; das Token gilt für die REST-API (ab ChurchTools 3.135). Das Refresh-Token ist nur einmal gültig und die Erneuerung macht das alte Access-Token sofort ungültig: `services/planning.ts` erneuert pro Person nur einmal gleichzeitig, der Client übernimmt bei einem 401 das inzwischen gespeicherte Token. Die Sperre gilt pro Prozess.
* `providers/planning/churchtools.ts` (Anmeldung, Abrufe) und `churchtoolsMap.ts` (Umwandlung ohne Netzwerk, Tests in `churchtools.test.ts`). `transport.request` ist für Tests austauschbar.

## Rechte

`apps/server/src/permissions.ts`: Tools × Aktionen (`view`, `create`, `edit`, `delete`, `settings`). Rechte werden direkt am Benutzer und/oder über Gruppen vergeben (Vereinigung). Admins haben alles und verwalten Benutzer/Gruppen. Einzelne Tools können zusätzliche Aktionen haben (`actions` in `TOOLS`), z.B. Material → `notify` („Meldungen erhalten“). Für Benachrichtigungen zählen nur ausdrücklich vergebene Rechte (`explicitPermissions`), Admins sind nur der Rückfall.

## Podcast-Warteschlange (Skalierung)

* Ein neuer Podcast erzeugt einen Eintrag in der Tabelle `Job` (Status `queued`).
* Worker fragen per `POST /api/worker/claim` nach Arbeit. Die Zuteilung erfolgt atomar (`UPDATE … WHERE status='queued'`), damit beliebig viele Worker parallel laufen können, ohne dass ein Auftrag doppelt verarbeitet wird.
* Der Worker meldet Fortschritt (zugleich Lebenszeichen). Antwortet ein Worker 10 Minuten nicht, wird der Auftrag wieder freigegeben (max. 3 Versuche, mit Wartezeit).
* Die Zugangsdaten für das Hosting erhält der Worker erst beim Abholen – in der Warteschlange liegen keine Geheimnisse.
* Mehr Last → `WORKER_CONCURRENCY` erhöhen oder weitere Worker-Server mit derselben `.env` starten. Keine eingehenden Ports am Worker nötig.
* Optional startet der Server die Worker-Instanz per OpenStack-API (Application Credential in der .env, ein gemeinsamer Server für alle Gemeinden) nur bei Bedarf und fährt sie nach einer Leerlaufzeit wieder herunter (`services/workerServer.ts`, Scheduler + direkt beim Einreihen eines Auftrags).

Ressourcen sparen: Der Worker lädt **nur die Audiospur** und **nur den gewählten Ausschnitt** (`yt-dlp --download-sections`), kodiert einmal direkt nach MP3 (Standard 96 kbit/s mono) und löscht alle temporären Dateien sofort.

## Material und Defektmeldungen

* `Article`, `ArticleFile` (Quittungen und Produktbilder als `LONGBLOB` in der Datenbank, max. 10 MB) und `DefectReport` (`articleId` optional, sonst `itemText`; Fotos in `DefectReportFile`, `LONGBLOB`).
* Baugruppen: `ArticleGroup` (Name, Kategorie, Beschreibung), Artikel verweisen über `Article.groupId` darauf (höchstens eine Baugruppe, beim Auflösen `SET NULL`). Die Zusammensetzung wird über `articleIds` beim Speichern der Baugruppe gesetzt. Quittungen hängen über `ArticleFileLink` an beliebig vielen Artikeln; Bilder direkt über `ArticleFile.articleId`. Quittungen ohne Verknüpfung werden gelöscht.
* Web: `pages/MaterialPage.tsx` (Rahmen) und `pages/material/` (Liste, Ansicht, Formular, Baugruppe, Sammeländerung, Meldungen). Ansichts-Einstellungen (Spalten, Sortierung, zugeklappte Kategorien) liegen über `lib/usePref.ts` im `localStorage`. `PATCH /api/material/articles/:id` ändert nur die mitgeschickten Felder.
* Käufe: `ArticlePurchase` (Datum, Anzahl, Stückpreis, Währung, Garantie, Notiz; `onDelete: Cascade`). `services/materialPurchases.ts` ersetzt die Käufe eines Artikels in einer Transaktion (vorhandene IDs werden aktualisiert) und setzt `Article.quantity` auf die Summe; ohne Käufe bleibt `quantity` frei setzbar. Die Migration `20261208200000_material_purchases` übernimmt die früheren Kauffelder des Artikels als je einen Kauf.
* Bilder: `ArticleFile` mit `kind = image`, höchstens eines pro Artikel (`articleId`, Adresse in `Article.imageUrl`) bzw. Baugruppe (`groupId`, `imageUrl` wird beim Lesen ergänzt). Eigene Bilder verkleinert der Browser vor dem Hochladen (`shrinkImage`); Routen: `PUT /api/material/articles/:id/image`, `PUT`/`DELETE /api/material/groups/:id/image`.
* Quittung pro Kauf: `PurchaseFileLink` (Datei ↔ Kauf) zusätzlich zu `ArticleFileLink` (Datei ↔ Artikel). Jede Datei eines Kaufs ist auch mit dessen Artikel verknüpft; wird der Kauf gelöscht, bleibt sie beim Artikel. Die Datei-Routen nehmen dafür `?purchase=<id>`. `matchPurchases` erkennt Käufe ohne ID (Import) an Datum und Preis, damit sie ihre Quittungen behalten.
* Import/Export: `services/materialTransfer.ts` (Spaltenzuordnung, Prüfung, Vorschau, Import in einer Transaktion; CSV-Leser aus dem Besucher-Import). Eine Zeile pro Kauf; Zeilen werden über ID, Inventar-Nr. oder Name + Marke + Modell einem Artikel zugeordnet und zusammengeführt. CSV-Export entschärft Formeln (`'=…`), beim Import wird das rückgängig gemacht; Links nur http(s). Routen: `GET /api/material/export?format=csv|json`, `PUT /api/material/import[?commit=true]` (Recht *Erstellen*, Aktualisieren zusätzlich *Bearbeiten*).
* Produktdaten aus einem Link: `lib/productMeta.ts` liest JSON-LD (`Product`, `BreadcrumbList`), dann Open-Graph/Meta-Tags. Abrufe sind gegen SSRF geschützt (nur http/https, keine privaten IP-Adressen, Weiterleitungen werden einzeln geprüft, Grössen- und Zeitlimit).
* Öffentliche Meldeseite: serverseitig gerendertes HTML unter `/melden/<token>[/<artikel>]` (`routes/defectReport.ts`), Token in den Material-Einstellungen, `noindex`, Honeypot-Feld und Ratenlimit pro IP (vor dem Einlesen der Fotos). Das Formular wird als `multipart/form-data` mit `busboy` gelesen (`lib/multipart.ts`: max. 3 Dateien à 10 MB, Felder begrenzt); der Bildtyp wird am Dateiinhalt erkannt (`detectImageType`), nicht an der Angabe des Browsers. Fotos sind in der App nur angemeldet über `/api/material/report-files/:id` abrufbar (`nosniff`).

## Wiki

* `WikiSpace` (Bereich, `groupIds` wie bei `PasswordCategory`) → `WikiPage` (Baum über `parentId`, Reihenfolge `position`, Inhalt Markdown) → `WikiRevision` (jede gespeicherte Fassung), `WikiFile` (Bilder und Anhänge, `LONGBLOB`), `WikiPageArticle` (Verknüpfung zum Material). Routen in `routes/wiki.ts`, Baum- und Suchlogik in `services/wikiTree.ts`.
* Zugriff läuft immer über den Bereich der Seite (auch bei Suche, Verlauf und Dateien); nicht sichtbare Seiten antworten mit 404. Nur Bilder und PDF werden im Browser angezeigt, alle anderen Dateien als Download ausgeliefert.
* Gleichzeitiges Bearbeiten: `PATCH` schickt `baseVersion` mit; passt sie nicht zur aktuellen `version`, antwortet der Server mit 409 (`code: conflict`).
* Editor: Tiptap (MIT) mit `@tiptap/markdown`, erst beim Öffnen des Wikis geladen. `pages/wiki/markdown.ts` enthält die erlaubten Bausteine und umgeht Schwächen der Markdown-Erweiterung (nummerierte Listen, Tabellen hintereinander, Text am Zeilenanfang). `fitsEditor` prüft, ob beim Umwandeln etwas wegfiele. **Nach einem Update von Tiptap `npm test` laufen lassen**: `markdown.test.ts` sichert das Umschalten ab.

## Passwortmanager

* `PasswordEntry.secret` enthält Passwort und Notizen, verschlüsselt mit AES-256-GCM (`ENCRYPTION_KEY`, wie die OAuth-Tokens). Titel, Benutzername und Adresse sind nicht verschlüsselt, damit die Suche funktioniert.
* Die Übersicht liefert nie Passwörter; `GET /api/passwords/:id/secret` entschlüsselt einen Eintrag und protokolliert das (`PasswordLog`, gleiche Person und Eintrag höchstens alle 10 Minuten). Alle Antworten mit `Cache-Control: no-store`.
* `PasswordCategory.groupIds` schränkt den Zugriff ein (leer = alle mit `passwords:view`, Admins immer). Nicht sichtbare Einträge antworten mit 404; eine Kategorie mit Einträgen lässt sich nicht löschen (sonst würden sie für alle sichtbar).
* Kein Zero-Knowledge-Tresor: Wer Server und `ENCRYPTION_KEY` hat, kann die Passwörter lesen. Für die Zugänge einer Gemeinde ist das ein bewusster Kompromiss zugunsten einfacher gemeinsamer Nutzung.

## Sicherheit

* **Trennung der Gemeinden:** Jede Abfrage filtert nach dem Tenant der Sitzung; fremde IDs ergeben 404.
* **Sitzung:** signiertes JWT im Cookie `kt_session` (HttpOnly, SameSite=Lax, Secure bei https). Der Benutzer wird bei jeder Anfrage neu geladen: Deaktivieren oder Löschen wirkt sofort.
* **CSRF:** schreibende Aufrufe unter `/api` und `/auth` nur mit eigener `Origin` bzw. `Sec-Fetch-Site: same-origin` (ausser Worker-API mit Token).
* **Header:** Content-Security-Policy (App: Skripte nur von hier und vom YouTube-Player; Meldeseite und Rechtliches ohne JavaScript; Einbettung nur mit dem eigenen Skript per Hash), HSTS in Produktion, `nosniff`, `X-Frame-Options`, `Permissions-Policy`.
* **Abrufe fremder Adressen** (Produktseiten, Bilder, Feeds, Thumbnails) nur über `lib/safeFetch.ts`: keine internen/privaten Ziele (geprüft beim Verbindungsaufbau, auch nach Weiterleitungen), Grössen- und Zeitlimit. FTP-Server dürfen in Produktion nicht im internen Netz liegen. Das Planning-Center-Token geht nur an `api.planningcenteronline.com`. Die eingegebene ChurchTools-Adresse läuft über `safeRequest()` (gleicher Schutz, folgt keinen Weiterleitungen); das Token geht nur an die Adresse der Gemeinde.
* **Ratenlimits** (`lib/rateLimit.ts`, im Speicher pro Instanz): Login, öffentliche Seiten, API, Defektmeldungen, Passwort-Abrufe (60 pro 10 Minuten und Person).
* **Fehlermeldungen:** Datenbank- und Programmfehler gehen nur ins Server-Log, der Browser erhält eine allgemeine Meldung.
* **Geheimnisse:** OAuth-Tokens, FTP-Passwörter und Passwortmanager-Einträge AES-256-GCM-verschlüsselt (`ENCRYPTION_KEY`); in Produktion müssen `SESSION_SECRET` und `ENCRYPTION_KEY` mind. 32 zufällige Zeichen haben.
* **Uploads:** nur erlaubte Dateitypen (PDF/Bilder) und Grössen; Auslieferung mit dem gespeicherten Typ und `nosniff`.

## Erweiterungspunkte

| Was | Wo |
| --- | --- |
| Neues **Planungstool** (Beispiele: `pco.ts`, `churchtools.ts`) | `apps/server/src/providers/planning/` – `PlanningProvider` + `PlanningClient` implementieren, in `index.ts` registrieren, Auth-Route funktioniert automatisch (`/auth/<key>/login`). Mit `appPerTenant` braucht es zusätzlich eine Einrichtung wie bei ChurchTools. |
| Neue **Streaming-Plattform** (z.B. Vimeo) | `apps/server/src/providers/streaming/` – `StreamingProvider` implementieren und registrieren. |
| Neues **Podcast-Hosting** (z.B. Podigee, S3) | Server: `apps/server/src/providers/podcastHost/` (Formularfelder werden automatisch im UI angezeigt). Worker: Upload-Funktion in `apps/worker/src/hosts.ts`. |
| Neues **Tool** | `TOOLS` in `permissions.ts`, Einstellungs-Schema in `settings.ts`, Route in `src/routes/`, Seite in `apps/web/src/pages/` + Eintrag in `TOOL_META` (`Layout.tsx`). |
| Neue **Job-Art** | `registerJobHandler()` im Server, Verarbeitung im Worker (`handle()`). |

## Template-Variablen

`apps/server/src/lib/template.ts` – Syntax `{{pfad | filter:"arg"}}`. Zur Verfügung stehen u.a. (Planning Center; ChurchTools füllt dieselben Pfade, siehe [SETUP](SETUP.md#3b-churchtools-pro-gemeinde)):

| Variable | Inhalt |
| --- | --- |
| `event.title`, `event.seriesTitle`, `event.serviceType`, `event.date` | Plan-Grunddaten |
| `plan.*` | alle Rohfelder des PCO-Plans (ChurchTools: `title`, `description`, `start`, `end`) |
| `series.title`, `series.artwork` | Serie inkl. Serienbild (ChurchTools: leer) |
| `people.<Position>` | Namen der eingeteilten Personen pro Position, z.B. `people.Pastor` oder `people["Worship Leader"]` |
| `teams.<Team>` | Namen pro Team (ChurchTools: Dienstgruppe) |
| `items.<Item-Titel>.description` / `.notes.<Kategorie>` / `.startsAt` | Plan-Items |
| `notes.<Kategorie>` | Plan-Notizen (ChurchTools: Notizen pro Dienstgruppe und `Beschreibung`) |
| `times.service`, `times.rehearsal` | Zeiten (ChurchTools: keine Proben) |
| `freitext` | Freitext beim Erstellen |

Filter: `date:"EEEE, dd.MM.yyyy HH:mm"`, `time`, `default:"-"`, `first`, `join:" & "`, `upper`, `lower`, `trim`, `strip_html`, `truncate:100`, `replace:"a","b"`.
In den Einstellungen werden alle Variablen eines Beispiel-Plans zum Anklicken angezeigt.
