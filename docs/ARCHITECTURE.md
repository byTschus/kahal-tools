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

## Lebenszyklus einer Gemeinde

Löschen ist unumkehrbar, deshalb liegt alles an einer Stelle: `services/tenantLifecycle.ts` (löschen, wiederherstellen, sperren, warnen, endgültig löschen) und `services/tenantState.ts` (`LIVE_TENANT`, `isLive`).

* **Felder am `Tenant`:** `deletedAt`/`purgeAt` (gelöscht, wiederherstellbar bis), `suspendedAt` (vom Betreiber gesperrt), `inactivityWarnedAt`/`inactivityPurgeAt` (Warnung verschickt, Löschung ab), `inactivityTriedAt`/`inactivityError` (Warnung gescheitert, täglich neuer Versuch), `purgeStartedAt` (endgültiges Löschen läuft).
* **Gesperrt oder gelöscht:** `requireUser` lehnt alles ab (`tenant-blocked`); nur `/api/me` und `POST /api/tenant/restore` gehen noch. **Alles, was ohne Anmeldung läuft, muss mit `LIVE_TENANT` filtern**: Automatiken, Abfrage der Zuschauer, `claimJob`, Worker-Server, Feed, Einbettung, Meldeseite. Laufende Worker-Aufträge gehen zurück in die Warteschlange (`parkJobs`), ihr Ergebnis wird verworfen.
* **Benutzung:** `loadUser` schreibt höchstens stündlich `lastActiveAt` und hebt dabei eine Warnung auf. `User.lastLoginAt` genügt nicht, weil eine Sitzung 30 Tage gilt. Bei der Migration erhielten bestehende Gemeinden den Zeitpunkt der Migration.
* **Inaktivität:** Die Frist beginnt erst, wenn die Warnung bei mindestens einem aktiven Administrator vom Mailserver angenommen wurde. Ohne `inactivityWarnedAt` wird nie gelöscht. Beide Löschdaten werden beim Löschen bzw. Warnen festgeschrieben und stehen in der E-Mail.
* **Endgültig löschen:** `purgeStartedAt` wird mit der vollen Bedingung in einem `UPDATE` gesetzt (kein Wettlauf mit einer Anmeldung oder Wiederherstellung), danach löscht `purgeTenantData` in Portionen und setzt nach einem Abbruch fort. Tabellen mit `onDelete: Restrict` werden vor dem Tenant gelöscht, der Rest fällt per Cascade weg.
* **Neue Tabelle?** `tenantLifecycle.test.ts` füllt jede Tabelle einer Gemeinde, löscht sie und vergleicht die ganze Datenbank mit dem Stand davor. Fehlt die neue Tabelle in `fullTenant()`, schlägt der Test fehl.

## Betreiber (/operator)

* Einzige Stelle, die über Gemeinden hinweg arbeitet: `routes/operator.ts`, Oberfläche in `pages/operator/`. Antworten enthalten nur ausdrücklich gewählte Verwaltungsfelder und Anzahlen, nie Inhalte oder Geheimnisse.
* Anmeldung in `lib/operatorSession.ts`: Wer Betreiber ist, steht nur in `OPERATOR_EMAIL`. Link per E-Mail, Schlüssel hinter `#` (nicht in Protokollen), als Hash in `OperatorLoginToken`, einmal und 15 Minuten gültig, eingelöst erst per Klick. Sitzung: eigenes Cookie `kt_operator` (12 Stunden, `SameSite=Strict`, nur für `/api/operator`) mit eigenem Zweck im JWT; bei jeder Anfrage wird die Adresse gegen die `.env` geprüft.
* Der Router ist vor `loadUser` eingehängt, damit die Verwaltung nicht als Benutzung der eigenen Gemeinde zählt.
* `OperatorSetting` (ohne `tenantId`): `lifecycle` (Fristen, `services/operatorSettings.ts`) und `mail.<key>` (angepasste Vorlagen).
* E-Mails: `services/mailTemplates.ts` enthält Standardtexte, Platzhalter und den gemeinsamen Rahmen. Vorlagen sind reiner Text, alles wird erst nach dem Einsetzen für HTML entschärft; der Link wird immer angehängt. Neue E-Mail → Eintrag in `DEFINITIONS`, verschicken mit `composeMail()`.
* Libraries: `lib/installedPackages.ts` liest `node_modules/.package-lock.json` (was wirklich installiert ist, samt Herkunft indirekter Pakete), `services/libraries.ts` vergleicht mit npm (Versionen, Advisories) und nodejs.org. Ergebnis und bereits gemeldete Lücken in `OperatorSetting` `libraries`. Scheitert die Prüfung, bleibt das letzte Ergebnis samt Fehler stehen. Aktualisiert wird nie aus der App heraus.
* Worker-Server: Der Worker schickt beim Start und alle 6 Stunden einen Bericht (`apps/worker/src/report.ts` → `POST /api/worker/report`, geprüft mit `workerReportSchema` in `services/workerSecurity.ts`, gespeichert in `OperatorSetting` `workerReports`). Er sieht ohne zusätzliche Rechte seine Pakete, das Image und, dank Host-Netzwerk, die offenen Ports (`/proc/net/tcp`); den Stand des Betriebssystems nur über die lesenden Einbindungen unter `/host` in `docker-compose.yml`. Der Server wertet den letzten Bericht bei jeder Prüfung mit aus (Advisories, Node.js, Alpine-Supportende aus `alpinelinux.org/releases.json`, wobei "community" für ffmpeg massgebend ist) und liest die Firewall-Regeln per OpenStack (Neutron: Ports der Instanz → Security Groups). Meldungen des Workers haben `scope: 'worker'` und eigene Schlüssel. Die Instanz wird dafür nie gestartet.

## Startseite und Demo

`/` zeigt ohne Anmeldung die öffentliche Startseite (`LandingPage.tsx`), mit Anmeldung die Übersicht. Links in die App führen ohne Anmeldung weiterhin zum Login.

`/demo` öffnet ohne Konto eine Gemeinde mit erfundenen Daten (`services/demo.ts`):

* **Eine Gemeinde pro Sprache**, Anbieter `demo` mit eigenem Planungstool und YouTube-Ersatz (`providers/planning/demo.ts`, `providers/streaming/demo.ts`), ohne Verbindung nach aussen. Alle Besuchenden teilen sich dieselbe Person; die Sitzung gilt einen Tag.
* **Nichts wird gespeichert:** `demoGuard()` sperrt jeden schreibenden Aufruf ausser den aufgezählten Vorschlägen. Neue Endpunkte sind damit von selbst gesperrt. Ein lesender Endpunkt, der fremde Adressen lädt oder etwas speichert, muss in `BLOCKED_GET`. `demo.test.ts` prüft alle Routen.
* **Daten:** beziehen sich auf heute und werden beim ersten Besuch des Tages neu angelegt, mit festen IDs. Nach Änderungen an `seed()` die `VERSION` erhöhen.
* Automatiken und die Löschung wegen Inaktivität lassen die Demo aus (`AUTOMATED_TENANT`). Der Betreiber sieht sie in seiner Liste (Anbieter „Demo“) und schaltet sie durch Sperren aus.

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
* Optional startet der Server die Worker-Instanz per OpenStack-API (Application Credential in der .env, ein gemeinsamer Server für alle Gemeinden) nur bei Bedarf und fährt sie nach einer Leerlaufzeit wieder herunter (`services/workerServer.ts`, Scheduler + direkt beim Einreihen eines Auftrags). Von Hand starten und stoppen nur über `/api/operator/worker-server/start|stop`; Gemeinden haben mit `GET /api/worker-server` (Recht Podcast → Einstellungen) nur einen Status ohne Instanzname, Fehler und Aufträge anderer Gemeinden (`routes/workerServer.ts`).

Ressourcen sparen: Der Worker lädt **nur die Audiospur** und **nur den gewählten Ausschnitt** (`yt-dlp --download-sections`), kodiert einmal direkt nach MP3 (Standard 96 kbit/s mono) und löscht alle temporären Dateien sofort.

## Material und Defektmeldungen

* `Article`, `ArticleFile` (Quittungen und Produktbilder als `LONGBLOB` in der Datenbank, max. 10 MB) und `DefectReport` (`articleId` optional, sonst `itemText`; Fotos in `DefectReportFile`, `LONGBLOB`).
* Baugruppen: `ArticleGroup` (Name, Kategorie, Beschreibung), Artikel verweisen über `Article.groupId` darauf (höchstens eine Baugruppe, beim Auflösen `SET NULL`). Die Zusammensetzung wird über `articleIds` beim Speichern der Baugruppe gesetzt. Quittungen hängen über `ArticleFileLink` an beliebig vielen Artikeln; Bilder direkt über `ArticleFile.articleId`. Quittungen ohne Verknüpfung werden gelöscht.
* Web: `pages/MaterialPage.tsx` (Rahmen) und `pages/material/` (Liste, Ansicht, Formular, Baugruppe, Sammeländerung, Meldungen). Ansichts-Einstellungen (Spalten, Sortierung, zugeklappte Kategorien) liegen über `lib/usePref.ts` im `localStorage`. `PATCH /api/material/articles/:id` ändert nur die mitgeschickten Felder.
* Käufe: `ArticlePurchase` (Datum, Anzahl, Stückpreis, Währung; `onDelete: Cascade`). `services/materialPurchases.ts` ersetzt die Käufe eines Artikels in einer Transaktion (vorhandene IDs werden aktualisiert) und setzt `Article.quantity` auf die Summe; ohne Käufe bleibt `quantity` frei setzbar. Die Migration `20261208200000_material_purchases` übernimmt die früheren Kauffelder des Artikels als je einen Kauf.
* Bilder: `ArticleFile` mit `kind = image`, höchstens eines pro Artikel (`articleId`, Adresse in `Article.imageUrl`) bzw. Baugruppe (`groupId`, `imageUrl` wird beim Lesen ergänzt). Eigene Bilder verkleinert der Browser vor dem Hochladen (`shrinkImage`); Routen: `PUT /api/material/articles/:id/image`, `PUT`/`DELETE /api/material/groups/:id/image`.
* Quittung pro Kauf: `PurchaseFileLink` (Datei ↔ Kauf) zusätzlich zu `ArticleFileLink` (Datei ↔ Artikel). Jede Datei eines Kaufs ist auch mit dessen Artikel verknüpft; wird der Kauf gelöscht, bleibt sie beim Artikel. Die Datei-Routen nehmen dafür `?purchase=<id>`. `matchPurchases` erkennt Käufe ohne ID (Import) an Datum und Preis, damit sie ihre Quittungen behalten.
* Import/Export: `services/materialTransfer.ts` (Spaltenzuordnung, Prüfung, Vorschau, Import in einer Transaktion; CSV-Leser aus dem Besucher-Import). Eine Zeile pro Kauf; Zeilen werden über ID, Inventar-Nr. oder Name + Marke + Modell einem Artikel zugeordnet und zusammengeführt. CSV-Export entschärft Formeln (`'=…`), beim Import wird das rückgängig gemacht; Links nur http(s). Routen: `GET /api/material/export?format=csv|json`, `PUT /api/material/import[?commit=true]` (Recht *Erstellen*, Aktualisieren zusätzlich *Bearbeiten*).
* Produktdaten aus einem Link: `lib/productMeta.ts` liest JSON-LD (`Product`, `BreadcrumbList`), dann Open-Graph/Meta-Tags. Abrufe sind gegen SSRF geschützt (nur http/https, keine privaten IP-Adressen, Weiterleitungen werden einzeln geprüft, Grössen- und Zeitlimit).
* Öffentliche Meldeseite: serverseitig gerendertes HTML unter `/melden/<token>[/<artikel>]` (`routes/defectReport.ts`), Token in den Material-Einstellungen, `noindex`, Honeypot-Feld und Ratenlimit pro IP (vor dem Einlesen der Fotos). Das Formular wird als `multipart/form-data` mit `busboy` gelesen (`lib/multipart.ts`: max. 3 Dateien à 10 MB, Felder begrenzt); der Bildtyp wird am Dateiinhalt erkannt (`detectImageType`), nicht an der Angabe des Browsers. Fotos sind in der App nur angemeldet über `/api/material/report-files/:id` abrufbar (`nosniff`).

## Vermietung

* `Customer`, `Rental` (Zeitraum als `DATE`, `status` `draft|offered|confirmed|cancelled`), `RentalItem` (Name und Preis als Kopie, `articleId` `SET NULL`), `RentalDocument` (erstellte PDFs, unveränderlich), `RentalCounter` (Nummern pro Gemeinde, Art und Jahr), `RentalLogo`. Eigener Rechte-Schlüssel `rental`, Oberfläche in `pages/MaterialPage.tsx` und `pages/rental/`.
* `services/rentalMath.ts` (rein, getestet): Mietpreis, Summen, Verfügbarkeit (`peakUsage`: höchste gleichzeitige Belegung), Zahlungsreferenz. `apps/web/src/lib/rental.ts` rechnet dieselben Summen für die Anzeige beim Bearbeiten.
* `services/rentalPdf.ts`: PDF mit `pdfkit`, Zahlteil mit `swissqrbill`. Die eingebaute Schrift kennt nur westeuropäische Zeichen (`pdfText` ersetzt andere).
* `services/rentals.ts`: `issueDocument` sperrt die Vermietung (`FOR UPDATE`), zählt die Nummer hoch und speichert das PDF in einer Transaktion. Solange `Rental.invoiceNumber` gesetzt ist, lehnt der Server Änderungen ab. `notifyRental` verschickt die Mailvorlage `rental`.
* Adressen kommen über `getPersonContact` und `getOrgContact` aus dem Planungstool, mit dem Zugang der angemeldeten Person.
* `GET /api/rental/calendar` ist auch mit `material:view` erlaubt und liefert darum weder Kunden noch Preise.

## Wiki

* `WikiSpace` (Bereich, `groupIds` wie bei `PasswordCategory`) → `WikiPage` (Baum über `parentId`, Reihenfolge `position`, Inhalt Markdown) → `WikiRevision` (jede gespeicherte Fassung), `WikiFile` (Bilder und Anhänge, `LONGBLOB`), `WikiPageArticle` (Verknüpfung zum Material). Routen in `routes/wiki.ts`, Baum- und Suchlogik in `services/wikiTree.ts`.
* Zugriff läuft immer über den Bereich der Seite (auch bei Suche, Verlauf und Dateien); nicht sichtbare Seiten antworten mit 404. Nur Bilder und PDF werden im Browser angezeigt, alle anderen Dateien als Download ausgeliefert.
* Öffentlicher Link: `WikiPage.shareToken` (24 Zufallsbytes, base64url). Lesen ohne Anmeldung über `routes/publicWiki.ts` (`/api/public/wiki/:token`, Dateien nur der eigenen Seite, nur Gemeinden in Betrieb, `no-store`, `noindex`); die Web-Ansicht `/anleitung/:token` schreibt Datei-Adressen auf den öffentlichen Pfad um und macht Wiki-Links zu Text. Den Schlüssel bekommt nur, wer teilen darf (`canShare`).
* Export: `GET /api/wiki/export` (Recht *Einstellungen*) liefert alle sichtbaren Bereiche als ZIP. `services/wikiExport.ts` legt Ordner und Dateinamen fest und schreibt Verweise auf Seiten und Dateien relativ um; die ZIP-Datei entsteht stückweise (fflate), damit immer nur ein Anhang im Speicher liegt. Nicht enthalten: frühere Fassungen und verknüpftes Material.
* Gleichzeitiges Bearbeiten: `PATCH` schickt `baseVersion` mit; passt sie nicht zur aktuellen `version`, antwortet der Server mit 409 (`code: conflict`).
* Diagramme: Codeblöcke mit der Sprache `mermaid`, gezeichnet in `pages/wiki/Diagram.tsx` (Mermaid mit `securityLevel: strict`, erst bei Bedarf geladen). Zeichnungen: Excalidraw (`DrawingEditor.tsx`), gespeichert als `*.excalidraw.png` mit eingebetteten Zeichendaten. Jedes Speichern legt eine neue Datei an, damit frühere Fassungen einer Seite ihre Zeichnung behalten. Die Schriften liefert `vite.config.ts` unter `/excalidraw/fonts` aus; die Ausweichadresse esm.sh blockiert die Content-Security-Policy absichtlich (Meldungen in der Browser-Konsole sind normal).
* Editor: Tiptap (MIT) mit `@tiptap/markdown`, erst beim Öffnen des Wikis geladen. `pages/wiki/markdown.ts` enthält die erlaubten Bausteine und umgeht Schwächen der Markdown-Erweiterung (nummerierte Listen, Tabellen hintereinander, Text am Zeilenanfang). `fitsEditor` prüft, ob beim Umwandeln etwas wegfiele. **Nach einem Update von Tiptap `npm test` laufen lassen**: `markdown.test.ts` sichert das Umschalten ab.

## Passwortmanager

* `PasswordEntry.secret` enthält Passwort und Notizen, verschlüsselt mit AES-256-GCM (`ENCRYPTION_KEY`, wie die OAuth-Tokens). Titel, Benutzername und Adresse sind nicht verschlüsselt, damit die Suche funktioniert.
* Die Übersicht liefert nie Passwörter; `GET /api/passwords/:id/secret` entschlüsselt einen Eintrag und protokolliert das (`PasswordLog`, gleiche Person und Eintrag höchstens alle 10 Minuten). Alle Antworten mit `Cache-Control: no-store`.
* Export: `POST /api/passwords/export` gibt alle Einträge lesbar als CSV im Aufbau von Bitwarden aus. Nur Administratoren, höchstens 5-mal pro Stunde, jeder Export steht im Protokoll (`action: export`). Werte bleiben unverändert, also ohne Schutz vor Excel-Formeln.
* `PasswordCategory.groupIds` schränkt den Zugriff ein (leer = alle mit `passwords:view`, Admins immer). Nicht sichtbare Einträge antworten mit 404; eine Kategorie mit Einträgen lässt sich nicht löschen (sonst würden sie für alle sichtbar).
* Kein Zero-Knowledge-Tresor: Wer Server und `ENCRYPTION_KEY` hat, kann die Passwörter lesen. Für die Zugänge einer Gemeinde ist das ein bewusster Kompromiss zugunsten einfacher gemeinsamer Nutzung.

## Sicherheit

* **Trennung der Gemeinden:** Jede Abfrage filtert nach dem Tenant der Sitzung; fremde IDs ergeben 404.
* **Sitzung:** signiertes JWT im Cookie `kt_session` (HttpOnly, SameSite=Lax, Secure bei https). Der Benutzer wird bei jeder Anfrage neu geladen: Deaktivieren oder Löschen wirkt sofort.
* **Betreiber:** eigene Anmeldung und eigenes Cookie, siehe [Betreiber](#betreiber-operator).
* **CSRF:** schreibende Aufrufe unter `/api` und `/auth` nur mit eigener `Origin` bzw. `Sec-Fetch-Site: same-origin` (ausser Worker-API mit Token).
* **Header:** Content-Security-Policy (App: Skripte nur von hier und vom YouTube-Player; Meldeseite und Rechtliches ohne JavaScript; Einbettung nur mit dem eigenen Skript per Hash), HSTS in Produktion, `nosniff`, `X-Frame-Options`, `Permissions-Policy`.
* **Abrufe fremder Adressen** (Produktseiten, Bilder, Feeds, Thumbnails) nur über `lib/safeFetch.ts`: keine internen/privaten Ziele (geprüft beim Verbindungsaufbau, auch nach Weiterleitungen), Grössen- und Zeitlimit. FTP-Server dürfen in Produktion nicht im internen Netz liegen. Das Planning-Center-Token geht nur an `api.planningcenteronline.com`. Die eingegebene ChurchTools-Adresse läuft über `safeRequest()` (gleicher Schutz, folgt keinen Weiterleitungen); das Token geht nur an die Adresse der Gemeinde.
* **Ratenlimits** (`lib/rateLimit.ts`, im Speicher pro Instanz): Login, öffentliche Seiten, API, Defektmeldungen, Passwort-Abrufe (60 pro 10 Minuten und Person).
* **Fehlermeldungen:** Datenbank- und Programmfehler gehen nur ins Server-Log, der Browser erhält eine allgemeine Meldung.
* **Geheimnisse:** OAuth-Tokens, FTP-Passwörter und Passwortmanager-Einträge AES-256-GCM-verschlüsselt (`ENCRYPTION_KEY`); in Produktion müssen `SESSION_SECRET` und `ENCRYPTION_KEY` mind. 32 zufällige Zeichen haben.
* **Uploads:** nur erlaubte Dateitypen (PDF/Bilder) und Grössen; Auslieferung mit dem gespeicherten Typ und `nosniff`.

## Sprachen

Deutsch und Englisch. Im Code steht der deutsche Text, er ist zugleich der Schlüssel; die Übersetzungen liegen in `apps/web/src/locales/en.ts` und `apps/server/src/locales/en.ts`.

* **Neuer Text:** `tr('{name} gelöscht', { name })`, Mehrzahl `{n} {n|Artikel|Artikel}`, mit React-Elementen `rich(…)`. Auf dem Server markiert `msg('…')` Texte, die schon beim Laden feststehen (z.B. in zod-Schemas), übersetzt werden sie erst bei der Ausgabe. Danach den englischen Text eintragen. `i18n.test.ts` schlägt in beiden Apps fehl, wenn eine Übersetzung fehlt, übrig ist oder andere Platzhalter hat, und im Web auch bei Text im JSX ohne `tr()`. Hat ein deutsches Wort zwei Bedeutungen, braucht es zwei verschiedene deutsche Texte. Vorlagen-Platzhalter `{{…}}` bleiben unberührt.
* **Wer sieht welche Sprache** (`services/language.ts`): Angemeldet gilt die eigene Wahl (`User.language`), sonst die Sprache der Gemeinde: `Tenant.language`, sonst das Land aus dem Planungstool (`Tenant.country`, bei jeder Anmeldung nachgeführt), sonst die Zeitzone. Ohne Anmeldung gilt die eigene Wahl (Cookie `kt_lang` bzw. `?lang=`), sonst das Land der IP-Adresse, sonst die Sprache des Browsers. Deutsch sind CH, DE, AT und LI, alles andere Englisch.
* **Land der IP-Adresse:** lokal aus dem Paket `@ip-location-db/geo-whois-asn-country-mmdb`. Die Adresse verlässt den Server nicht und wird dafür nicht gespeichert.
* **Server:** Die Sprache hängt an der Anfrage (`AsyncLocalStorage` in `lib/i18n.ts`), in Hintergrundaufgaben setzt sie `withLanguage(…)`. E-Mails gehen in der Sprache der empfangenden Person raus. Offerten, Rechnungen, Standardvorlagen und Datumsangaben in Vorlagen richten sich nach der Gemeinde. Angepasste E-Mail-Vorlagen liegen pro Sprache in `OperatorSetting` (`mail.<key>`, englisch `mail.<key>.en`).
* **Gespeicherte Meldungen** (Worker, Libraries) bleiben in der Datenbank deutsch und werden beim Anzeigen übersetzt (`services/storedTexts.ts`). Die Warnung an den Betreiber ist immer deutsch.
* **Web:** Die Sprache steht fest, bevor `App` geladen wird (`main.tsx`); ein Wechsel lädt die Seite neu. Englische Texte lädt nur, wer sie braucht.

## Tests

`npm test`. Die Tests zum Lebenszyklus brauchen den Datenbank-Container (`docker compose up -d db`) und legen darin selbst die Datenbanken `kahal_test`, `kahal_demo_test` und `kahal_export_test` an (getrennt, weil Testdateien gleichzeitig laufen); die Entwicklungs-Datenbank bleibt unberührt. Läuft die Datenbank nicht, werden sie übersprungen. Mit `TEST_DATABASE_URL` (Name muss auf `_test` enden) laufen sie gegen eine andere Datenbank und werden nie übersprungen.

## Aufbau der Oberfläche

* `components/Workspace.tsx`: `Workspace` teilt die Seite in Liste und Detailspalte, `Panel` zeichnet das geöffnete Element in diese Spalte. Unter 1360 px Fensterbreite (`DOCK_WIDTH` in `lib/useWide.ts`) wird ein `Panel` von selbst zum Fenster (`Modal`). Einträge öffnen und bearbeiten also mit `Panel`; `Modal` bleibt für kurze Zwischenschritte (Plan wählen, verschieben, importieren).
* `Rail`: Spalte mit Kategorien links neben einer Liste; bei wenig Platz übernimmt ein Auswahlfeld (Klasse `rail-alternative`).
* Das Layout richtet sich nach der Breite der Arbeitsfläche, nicht des Fensters (Container-Abfragen `main`, `pane`, `wiki` in `styles.css`), weil die Detailspalte und das eingeklappte Menü den Platz verändern. Ist rechts etwas offen, zeigen Listen weniger Spalten.
* Nicht gespeicherte Änderungen: `Panel dirty` bzw. `useUnsaved()` melden sie an, `confirmLeave()` (`lib/unsaved.ts`) fragt vor jedem Wechsel nach.

## Auslieferung und Ladezeit

* Der Server komprimiert Text-Antworten (`compression`). Dateien unter `/assets` haben einen Hash im Namen und werden ein Jahr zwischengespeichert, `index.html` nie (`no-cache`), damit nach einem Update sofort die neue Version lädt.
* `index.html` liest der Server neu ein, sobald ein Build sie ersetzt hat (Änderungsdatum). Ohne das zeigte sie bis zum Neustart auf gelöschte Dateien.
* Jede Seite der Web-App ist ein eigener Teil (`lazy` in `App.tsx`); beim Start lädt nur das Gerüst mit Übersicht und Anmeldung.
* Wiki-Suche: Die Datenbank filtert mit den einfachen Suchwörtern vor, genau gewertet wird danach im lesbaren Text (`services/wikiTree.ts`).

## Erweiterungspunkte

| Was | Wo |
| --- | --- |
| Neues **Planungstool** (Beispiele: `pco.ts`, `churchtools.ts`) | `apps/server/src/providers/planning/` – `PlanningProvider` + `PlanningClient` implementieren, in `index.ts` registrieren, Auth-Route funktioniert automatisch (`/auth/<key>/login`). Mit `appPerTenant` braucht es zusätzlich eine Einrichtung wie bei ChurchTools. |
| Neue **Streaming-Plattform** (z.B. Vimeo) | `apps/server/src/providers/streaming/` – `StreamingProvider` implementieren und registrieren. |
| Neues **Podcast-Hosting** (z.B. Podigee, S3) | Server: `apps/server/src/providers/podcastHost/` (Formularfelder werden automatisch im UI angezeigt). Worker: Upload-Funktion in `apps/worker/src/hosts.ts`. |
| Neues **Tool** | `TOOLS` in `permissions.ts`, Einstellungs-Schema in `settings.ts`, Route in `src/routes/`, Seite in `apps/web/src/pages/` + Eintrag in `TOOL_META` (`Layout.tsx`). |
| Link auf ein **externes Tool** (z.B. ProSong) | `EXTERNAL_TOOLS` in `apps/web/src/components/Layout.tsx`. Nur ein Link im Menü, für alle Angemeldeten sichtbar. |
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
