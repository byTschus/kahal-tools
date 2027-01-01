# Einrichtung – Schritt für Schritt

Diese Anleitung beschreibt alles, was **von Hand** gemacht werden muss. Reihenfolge:

1. [GitHub-Repository anlegen und Code hochladen](#1-github-repository)
2. [Lokale Entwicklungsumgebung (VS Code + Docker)](#2-lokale-entwicklungsumgebung)
3. [Planning Center: OAuth-App (einmal für alle Gemeinden)](#3-planning-center-oauth-app-einmal-für-alle-gemeinden)
   * [ChurchTools (pro Gemeinde)](#3b-churchtools-pro-gemeinde)
4. [Google / YouTube: API-Zugang (einmal für alle Gemeinden)](#4-google--youtube-api-einmal-für-alle-gemeinden)
5. [Infomaniak: Node.js-Hosting + Datenbank](#5-infomaniak-nodejs-hosting)
6. [Infomaniak Public Cloud: Podcast-Worker](#6-infomaniak-public-cloud-podcast-worker)
7. [Erste Schritte im Tool](#7-erste-schritte-im-tool)
8. [Podcast bei Apple / Spotify anmelden](#8-podcast-bei-apple--spotify-anmelden)
9. [Updates einspielen](#9-updates-einspielen)
10. [Probleme & Lösungen](#10-probleme--lösungen)

> **Platzhalter:** `tools.deine-domain.ch` steht für die Domain, unter der das Tool später läuft. Ersetze sie überall durch deine echte Domain.

---

## 1. GitHub-Repository

Der Code liegt bereits lokal in `C:\Repos\kahal.tools` (Git-Repository mit erstem Commit). Es fehlt nur das Repository auf GitHub:

1. Auf <https://github.com/new> gehen.
2. **Repository name:** `kahal-tools`
3. **Private** wählen (empfohlen).
4. **Nichts** ankreuzen (kein README, keine .gitignore, keine Lizenz) – sonst gibt es Konflikte.
5. **Create repository** klicken.
6. In PowerShell oder im VS-Code-Terminal (`DEIN-GITHUB-NAME` ersetzen):

   ```bash
   cd C:\Repos\kahal.tools
   git remote add origin https://github.com/DEIN-GITHUB-NAME/kahal-tools.git
   git push -u origin main
   ```

   Beim ersten Push öffnet sich ein Browserfenster zur GitHub-Anmeldung (Git Credential Manager).

> Tipp: Mit der GitHub CLI geht es in einem Schritt: `winget install GitHub.cli`, dann `gh auth login` und `gh repo create kahal-tools --private --source . --push`.

---

## 2. Lokale Entwicklungsumgebung

### Voraussetzungen (einmalig)

* [Node.js LTS](https://nodejs.org) (≥ 20.12)
* [Docker Desktop](https://www.docker.com/products/docker-desktop/)
* [VS Code](https://code.visualstudio.com) – beim Öffnen des Ordners schlägt VS Code die empfohlenen Erweiterungen vor (installieren).

### Variante A: Node direkt unter Windows, Datenbank in Docker (empfohlen, am schnellsten)

```bash
cd C:\Repos\kahal.tools
copy .env.example .env
npm install
docker compose up -d db
npm run db:deploy
npm run dev
```

Öffne <http://localhost:5173>. Solange `ENABLE_MOCK_PLANNING=true` in der `.env` steht, gibt es den Button **„Mit Demo (lokal) anmelden“** – eine Fake-Gemeinde mit Testplänen. Damit kannst du alles ohne Planning Center ausprobieren.

Debuggen: In VS Code **Ausführen und Debuggen → „Server debuggen“**.

### Variante B: Alles im Container (VS Code Dev Container)

1. Erweiterung **Dev Containers** installieren.
2. `F1` → **Dev Containers: Reopen in Container**.
3. Im VS-Code-Terminal: `npm run dev`.

### Podcast-Worker lokal testen

```bash
docker compose --profile worker up --build
```

Der Worker holt sich Aufträge von deinem lokalen Server. Für einen echten Test braucht es ein FTP-Ziel (Einstellungen → Podcast) und einen verbundenen YouTube-Kanal.

### Echte Planning-Center- / YouTube-Logins lokal

Trage die Zugangsdaten aus Schritt 3 und 4 in die `.env` ein und registriere zusätzlich die lokalen Redirect-URLs (siehe dort). Danach `npm run dev` neu starten.

---

## 3. Planning Center: OAuth-App (einmal für alle Gemeinden)

Die Planning-Center-Zugangsdaten werden **einmal vom Betreiber** in der Server-`.env` hinterlegt und gelten für alle Gemeinden. Gemeinden tragen nichts ein.

1. Mit einem Planning-Center-Konto anmelden und <https://api.planningcenteronline.com/oauth/applications> öffnen.
2. **New Application** → Name `kahal.tools` (optional Beschreibung, Logo und Link zur Datenschutzerklärung `https://tools.deine-domain.ch/datenschutz`).
3. Als **Callback URL / Redirect URI** eintragen:
   `https://tools.deine-domain.ch/auth/pco/callback`
   (für die lokale Entwicklung zusätzlich `http://localhost:5173/auth/pco/callback`)
4. **Client ID** und **Secret** in die Server-`.env` eintragen und den Server neu starten:

   ```
   PCO_CLIENT_ID=…
   PCO_CLIENT_SECRET=…
   ```

### Neue Gemeinde

Die erste Person einer Gemeinde öffnet kahal.tools und klickt **„Mit Planning Center anmelden“**. Die Gemeinde wird am Planning-Center-Konto erkannt und automatisch angelegt, diese Person wird **Administrator**.

Danach findest du unter **Einstellungen → Planungstool** den **Login-Link der Gemeinde** (`https://tools.deine-domain.ch/login/<kürzel>`). Diesen an alle Mitarbeitenden weitergeben. Weitere Personen lädt ein Administrator ein, oder sie melden sich selbst an und werden freigeschaltet.

Benötigte Rechte (werden beim Login abgefragt): `people` (Person & Gemeinde erkennen, Personen zum Einladen suchen) und `services` (Pläne, Teams, Items).

> **Schutz:** Jede Person landet in der Gemeinde ihres Planning-Center-Kontos. Wer sich über den Login-Link einer Gemeinde anmeldet, muss in Planning Center auch zu dieser Organisation gehören. Unbekannte Personen einer bestehenden Gemeinde müssen von einem Administrator freigeschaltet werden.

> **Umstellung:** Gemeinden, die früher eigene Zugangsdaten eingetragen hatten, funktionieren weiter. Bei der nächsten Anmeldung läuft der Login über die gemeinsame App.

---

### Benötigte Rechte in Planning Center

Wer kahal.tools benutzt, braucht in Planning Center **Zugriff auf Services** (Pläne, Teams, Items). Zugriff auf **People** ist nicht nötig. Ohne People-Zugriff gilt beim Einladen: Die Personensuche läuft über Services, E-Mail-Adressen sind dort nicht sichtbar und werden im Einladen-Dialog von Hand eingetragen.

## 3b. ChurchTools (pro Gemeinde)

Jede Gemeinde hat ihr eigenes ChurchTools. Deshalb gibt es hier keine gemeinsamen Zugangsdaten in der `.env`: Ein Administrator der Gemeinde legt in **seinem** ChurchTools einen OAuth-Client an und trägt ihn in kahal.tools ein. Der Betreiber muss nichts einrichten.

**Voraussetzungen**

* ChurchTools **3.135** oder neuer (Adresse über https erreichbar, auch eigene Domains).
* Zugriff auf die **Systemeinstellungen** in ChurchTools.

**Einrichten (einmal, dauert wenige Minuten)**

1. kahal.tools öffnen → **Mit ChurchTools anmelden** → Adresse eingeben, z.B. `gemeinde.church.tools` → **Weiter**. Ist die Gemeinde noch nicht eingerichtet, erscheint das Formular mit der **Redirect-URI**.
2. In ChurchTools **Systemeinstellungen → Login → OAuth-Client hinzufügen**: Name `kahal.tools`, Redirect-URI aus dem Formular kopieren (`https://tools.deine-domain.ch/auth/churchtools/callback`). ChurchTools nimmt genau eine Redirect-URI pro Client; sie muss exakt stimmen.
3. **Client-Identifikator** und **Client-Secret** in kahal.tools eintragen. ChurchTools zeigt das Secret nur einmal, direkt nach dem Anlegen.
4. **Speichern und bei ChurchTools anmelden**. Erst wenn diese Anmeldung gelingt, wird die Gemeinde angelegt und werden die Zugangsdaten (Secret verschlüsselt) gespeichert. Die anmeldende Person wird **Administrator**.

Danach gilt wie bei Planning Center der **Login-Link der Gemeinde** (Einstellungen → Planungstool). Unter **Einstellungen → Planungstool** lassen sich die Kalender wählen, deren Events erscheinen.

**Rechte in ChurchTools**

* Alle, die kahal.tools benutzen: **„Über ChurchTools-Konto in Drittsystem einloggen“**.
* Events, Dienste und Ablaufpläne sehen: kahal.tools zeigt genau das, was die Person in ChurchTools sehen darf. Fehlt das Recht auf Ablaufpläne oder Dienste, bleiben diese Variablen leer.
* Personen zum Einladen suchen: Recht, Personen zu sehen.

**Was wo landet**

| ChurchTools | kahal.tools |
| --- | --- |
| Kalender | Quelle (bei Planning Center „Service Type“), `{{serviceType.name}}` |
| Event: Name, Beschreibung, Beginn, Ende | `{{event.title}}`, `{{event.description}}`, `{{event.date}}`, `{{event.endDate}}` |
| Dienst, z.B. „Predigt“ | `{{people.Predigt}}` |
| Dienstgruppe, z.B. „Technik“ | `{{teams.Technik}}` |
| Ablaufpunkt, z.B. „Livestream“ | `{{items.Livestream.startsAt}}`, `.description`, `.responsible`, `.notes.Technik` |
| Notizen einer Dienstgruppe im Ablauf | `{{notes.Technik}}` |

**Vorlagen anpassen:** Die Standardvorlagen verwenden `{{people.Pastor}}`. In **Einstellungen → Livestream** und **→ Podcast** durch den eigenen Dienst ersetzen, z.B. `{{people.Predigt}}`.

Serien und Serienbilder gibt es in ChurchTools nicht; `{{event.seriesTitle}}`, `{{series.title}}` und `{{series.artwork}}` bleiben leer. Für Thumbnails ein eigenes Bild hochladen. Links vom Plan direkt nach ChurchTools gibt es ebenfalls nicht.

**Zugangsdaten ersetzen** (neuer OAuth-Client): **Einstellungen → Planungstool → Zugangsdaten ersetzen**. Das kann nur ein Administrator der Gemeinde. Alle Personen melden sich danach einmal neu an, auch die Person, deren Zugang die Automatik verwendet.

> Eine Gemeinde verwendet genau ein Planungstool. Ein Wechsel einer bestehenden Gemeinde von Planning Center zu ChurchTools ist nicht vorgesehen; eine Anmeldung mit ChurchTools legt eine neue Gemeinde an.

---

## 4. Google / YouTube API (einmal für alle Gemeinden)

Die Google-Zugangsdaten werden **einmal vom Betreiber** in der Server-`.env` hinterlegt und gelten für alle Gemeinden. Gemeinden können keine eigenen eintragen; sie verbinden unter **Einstellungen → Livestream** nur noch ihren YouTube-Kanal.

1. <https://console.cloud.google.com> öffnen → **Projekt auswählen → Neues Projekt** → Name `kahal-tools` → Erstellen.
2. **APIs & Dienste → Bibliothek** → „**YouTube Data API v3**“ suchen → **Aktivieren**.
3. **APIs & Dienste → OAuth-Zustimmungsbildschirm** (bzw. „Google Auth Platform“):
   * Nutzertyp **Extern**, App-Name `kahal.tools`, Support-E-Mail, Kontakt-E-Mail.
   * **Branding:** Startseite `https://tools.deine-domain.ch`, Datenschutzerklärung `https://tools.deine-domain.ch/datenschutz`.
   * **Datenzugriff / Bereiche:** `https://www.googleapis.com/auth/youtube` hinzufügen.
4. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID**:
   * Anwendungstyp **Webanwendung**
   * **Autorisierte Weiterleitungs-URI:**
     `https://tools.deine-domain.ch/api/integrations/streaming/youtube/callback`
     (lokal zusätzlich `http://localhost:5173/api/integrations/streaming/youtube/callback`)
5. **Client-ID** und **Clientschlüssel** in die Server-`.env` eintragen und den Server neu starten:

   ```
   GOOGLE_CLIENT_ID=…apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=…
   ```

6. Jede Gemeinde: **Einstellungen → Livestream → Mit YouTube verbinden** (mit dem Google-Konto, das den Kanal verwaltet).

> ⚠️ **Wichtig – App veröffentlichen:** Solange die Google-App im Status „Testing“ ist, laufen die Tokens **nach 7 Tagen ab** und YouTube muss neu verbunden werden. Unter **Zielgruppe → App veröffentlichen** auf „In Produktion“ stellen. Ohne Google-Verifizierung erscheint beim Verbinden ein Warnhinweis („Google hat diese App nicht überprüft“) → **Erweitert → Weiter zu kahal.tools**, und es können sich insgesamt höchstens 100 Google-Konten verbinden. Beides fällt erst mit der Prüfung durch Google weg, siehe [4.1](#41-app-von-google-prüfen-lassen).

> **Kontingent:** 10'000 Einheiten pro Tag für alle Gemeinden zusammen (Livestream erstellen ≈ 50–100, Liste abrufen = 1). Reicht es nicht mehr, in der Google Cloud Console eine Erhöhung beantragen.

> **Umstellung:** Gemeinden, die früher eigene Google-Zugangsdaten eingetragen hatten, bleiben vorerst damit verbunden. Mit **Neu verbinden** wechseln sie auf die gemeinsame App.

> Werden Zugangsdaten geändert, müssen sich Benutzer (PCO) einmal neu anmelden bzw. alle Gemeinden YouTube neu verbinden.

### 4.1 App von Google prüfen lassen

Ohne Prüfung sehen neue Gemeinden beim Verbinden eine Warnseite, und insgesamt können sich höchstens 100 Google-Konten verbinden ([Google: Unverified apps](https://support.google.com/cloud/answer/7454865)). `…/auth/youtube` gilt als vertraulicher Bereich („sensitive scope“). Die Prüfung dauert laut Google bis zu 10 Tage. Beantragen kann sie nur, wer im Google-Projekt Inhaber oder Bearbeiter ist.

**Vorbereiten**

1. Die Version mit der öffentlichen Startseite muss online sein. Google verlangt eine Startseite, die die App beschreibt, ohne Anmeldung erreichbar ist und auf die Datenschutzerklärung verlinkt. Eine reine Anmeldeseite genügt nicht.
2. `LEGAL_NAME`, `LEGAL_ADDRESS` und `LEGAL_EMAIL` in der Server-`.env` müssen gesetzt sein (Kontrolle: `/impressum`).
3. In der [Google Search Console](https://search.google.com/search-console) die Domain bestätigen, mit demselben Google-Konto, das im Google-Projekt Inhaber oder Bearbeiter ist:
   1. **Property hinzufügen → Domain**, `kahal.tools` eingeben. Google zeigt einen Text, der mit `google-site-verification=` beginnt.
   2. Im DNS der Domain (bei Infomaniak: **Domain → DNS-Zone → Eintrag hinzufügen**) einen Eintrag vom Typ **TXT** mit leerem Namen (bzw. `@`) und diesem Text anlegen. Bestehende TXT-Einträge (`v=spf1 …`) bleiben stehen.
   3. Nach einigen Minuten in der Search Console **Bestätigen**. Den TXT-Eintrag danach stehen lassen, sonst verfällt die Bestätigung.
   4. Bis zum Prüfen des Brandings **24 Stunden warten**, sonst meldet Google weiter „nicht auf Sie registriert“.

**Beantragen** in der [Google Auth Platform](https://console.cloud.google.com/auth/branding)

1. **Branding:** App-Name `kahal.tools`, Logo [`docs/google-logo-120.png`](google-logo-120.png) (mit Schriftzug; das K allein lehnte Google ab, weil es die Marke nicht eindeutig zeige), Startseite `https://kahal.tools`, Datenschutzerklärung `https://kahal.tools/datenschutz`, autorisierte Domain `kahal.tools`. Dann **Branding prüfen** und danach **Branding veröffentlichen**. Ein geprüftes Branding muss innert 7 Tagen veröffentlicht werden.
2. **Zielgruppe:** Extern, Status „In Produktion“.
3. **Clients:** Nur der Client für kahal.tools bleibt im Projekt. Die Weiterleitungs-URI auf `localhost` gehört in ein eigenes Projekt für die Entwicklung.
4. **Datenzugriff:** nur `https://www.googleapis.com/auth/youtube`, mit dieser Begründung:

   ```
   kahal.tools is a free web application for churches. A church administrator connects the church's own YouTube channel, and the app then creates and manages livestreams from the church's service plan (Planning Center or ChurchTools).

   We use https://www.googleapis.com/auth/youtube to:
   - list, create, update and delete the channel's live broadcasts (liveBroadcasts)
   - bind a broadcast to the channel's existing stream key (liveStreams, liveBroadcasts.bind)
   - set the thumbnail of a broadcast (thumbnails.set)
   - list and create playlists and add a broadcast to a playlist (playlists, playlistItems)
   - read the channel name and the viewer count of the church's own broadcasts (channels, videos)

   A narrower scope is not sufficient: youtube.readonly cannot create, update or delete broadcasts, and youtube.upload does not cover live broadcasts or playlists. We do not request youtube.force-ssl, because we do not manage comments or captions.

   Google user data is only used to provide these features to the church that connected the channel. It is not sold, not used for advertising and not used to train AI models. Tokens are stored encrypted. The church can disconnect the channel at any time.
   ```

5. **Demo-Video:** nicht gelistet auf YouTube hochladen und den Link eintragen. Alles auf Englisch zeigen: kahal.tools unten in der Seitenleiste auf „English“ stellen und auf der Google-Seite unten links „English“ wählen. Ablauf (2 bis 3 Minuten, in der echten Anwendung, nicht in der Demo):

   | Was zu sehen ist | Text dazu |
   | --- | --- |
   | Startseite `https://kahal.tools`, Link zur Datenschutzerklärung | This is kahal.tools, a free web application for churches. |
   | Anmeldung, **Settings → Livestream → Connect with YouTube** | An administrator connects the church's YouTube channel. |
   | Google-Anmeldung und **vollständige Zustimmungsseite** mit App-Name und Bereich; die Adresszeile mit `client_id=…` kurz gross zeigen | The consent screen shows the app name and the requested scope. |
   | Zurück in kahal.tools: Kanalname, Streamschlüssel, Playlists | The app reads the channel name, stream keys and playlists. |
   | **Livestream → New livestream**, Plan wählen, Bild und Playlist, speichern | The app creates a live broadcast from the service plan, sets the thumbnail and adds it to a playlist. |
   | Derselbe Stream in YouTube Studio | The broadcast now exists on the church's channel. |
   | Stream bearbeiten, danach löschen | The app updates and deletes the broadcast. |
   | Zuschauerzahl eines vergangenen Streams | The app reads the viewer count of past broadcasts. |
   | **Settings → Livestream → Disconnect** | The church can disconnect the channel at any time. |

6. Im [Verification Center](https://console.cloud.google.com/auth/verification) den Antrag abschicken. Rückfragen kommen an die Kontakt-E-Mail des Projekts; ohne Antwort bleibt die Prüfung stehen.

**Danach** in der Server-`.env` `GOOGLE_VERIFIED=true` setzen und neu starten. Der Hinweis auf die Warnseite unter **Einstellungen → Livestream** verschwindet dann.

---

## 5. Infomaniak Node.js-Hosting

> Die Bezeichnungen im Infomaniak Manager können leicht abweichen; das Prinzip bleibt gleich.

### 5.1 Datenbank anlegen

1. Infomaniak Manager → **Webhosting** → dein Hosting → **Datenbanken** → **Datenbank hinzufügen** (MySQL/MariaDB).
2. Einen **Datenbank-Benutzer** mit Lese-/Schreibrechten für diese Datenbank anlegen.
3. Notiere **Server/Host**, **Datenbankname**, **Benutzer**, **Passwort**.

### 5.2 Node.js-Site anlegen

1. Manager → Webhosting → **Website hinzufügen** → Typ **Node.js** → Domain `tools.deine-domain.ch` wählen.
2. **Node.js-Version:** die neueste LTS (mind. 20).
3. **SSL-Zertifikat** (Let's Encrypt) für die Domain aktivieren.

### 5.3 Code per SSH holen

1. Manager → Hosting → **FTP / SSH** → SSH-Zugang aktivieren und Benutzer/Passwort notieren.
2. Damit der Server das **private** GitHub-Repo klonen darf, einen Deploy-Key anlegen (per SSH auf dem Hosting):

   ```bash
   ssh-keygen -t ed25519 -C "infomaniak-kahal" -f ~/.ssh/kahal_deploy -N ""
   cat ~/.ssh/kahal_deploy.pub
   ```

   Ausgabe kopieren → GitHub → Repository `kahal-tools` → **Settings → Deploy keys → Add deploy key** (nur lesen genügt).

   ```bash
   cat >> ~/.ssh/config <<'EOF'
   Host github.com
     IdentityFile ~/.ssh/kahal_deploy
   EOF
   ```

3. In den Ordner der Site wechseln (der Pfad wird im Manager bei der Site angezeigt) und klonen:

   ```bash
   cd ~/sites/tools.deine-domain.ch      # Pfad anpassen
   git clone git@github.com:DEIN-GITHUB-NAME/kahal-tools.git .
   ```

### 5.4 Konfiguration (.env)

```bash
cp .env.example .env
nano .env
```

Werte setzen:

```
APP_URL=https://tools.deine-domain.ch
NODE_ENV=production
PORT=3000                          # muss mit dem Port in den Site-Einstellungen übereinstimmen
DATABASE_URL=mysql://BENUTZER:PASSWORT@HOST:3306/DATENBANK
SESSION_SECRET=...                 # zufällig, mind. 32 Zeichen
ENCRYPTION_KEY=...                 # zufällig, mind. 32 Zeichen – NIE mehr ändern!
WORKER_TOKEN=...                   # zufällig, mind. 32 Zeichen – gleicher Wert beim Worker
PCO_CLIENT_ID=...                  # Planning-Center-App für alle Gemeinden, siehe 3.
PCO_CLIENT_SECRET=...
GOOGLE_CLIENT_ID=...               # Google-App für alle Gemeinden, siehe 4.
GOOGLE_CLIENT_SECRET=...
LEGAL_NAME=...                     # Betreiber für die Datenschutzerklärung (/datenschutz)
LEGAL_ADDRESS=Strasse 1 | 3600 Thun | Schweiz
LEGAL_EMAIL=...
OPERATOR_EMAIL=...                 # deine Adresse, für die Verwaltung unter /operator
ENABLE_MOCK_PLANNING=false
RUN_SCHEDULER=true
# Optional: OPENSTACK_* / WORKER_SERVER_* – Worker-Server nur bei Bedarf starten, siehe 6.4
# SMTP_* / MAIL_FROM – E-Mail-Versand (Einladungen, Anmeldung des Betreibers, Warnungen), siehe unten
```

Zufallswerte erzeugen (auf dem Server): `openssl rand -base64 48`
Sonderzeichen im DB-Passwort müssen in der `DATABASE_URL` URL-kodiert werden (z.B. `@` → `%40`).

#### E-Mail-Versand

Damit eingeladene Personen automatisch eine E-Mail mit dem Login-Link bekommen, braucht kahal.tools ein Postfach zum Versenden. Ohne diese Angaben wird der Login-Link nach dem Einladen zum Kopieren angezeigt. Der Versand braucht es ausserdem für die Anmeldung des Betreibers und für die Warnung an inaktive Gemeinden: **Ohne E-Mail-Versand wird keine inaktive Gemeinde gelöscht.**

1. Manager → **Mail** → bei deiner Domain eine Adresse anlegen, z.B. `noreply@deine-domain.ch`, und ein Passwort setzen.
2. In der `.env` eintragen:

```
SMTP_HOST=mail.infomaniak.com
SMTP_PORT=465
SMTP_USER=noreply@deine-domain.ch
SMTP_PASSWORD=...                  # Passwort des Postfachs
MAIL_FROM="kahal.tools <noreply@deine-domain.ch>"
```

3. Site neu starten und eine Person einladen. Antworten auf die E-Mail gehen an die einladende Person (Reply-To).

**E-Mails landen im Junk-Ordner?** Das liegt meist an der noch jungen Domain und an fehlender Signatur:

* Als Absender (`MAIL_FROM`) dieselbe Adresse wie `SMTP_USER` verwenden (oder einen Alias davon).
* Im Manager unter **Mail → Domain → DKIM** die DKIM-Signatur aktivieren (SPF `include:spf.infomaniak.ch` und DMARC sind bei kahal.tools bereits gesetzt).
* Mit <https://www.mail-tester.com> prüfen: eine Person mit der dort angezeigten Adresse einladen und das Ergebnis ansehen.
* Den Empfängern sagen, sie sollen die Mail als „Kein Junk“ markieren.

Lokal fängt Mailpit alle E-Mails ab: `docker compose up -d mail`, in der `.env` `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, Posteingang unter <http://localhost:8025>.

#### Verwaltung für den Betreiber (/operator)

Unter `https://tools.deine-domain.ch/operator` verwaltest du als Betreiber alle Gemeinden. Der Zugang ist von den Konten der Gemeinden getrennt.

1. In der `.env` `OPERATOR_EMAIL` auf deine Adresse setzen (mehrere mit Komma trennen) und die Site neu starten. Leer = Bereich ausgeschaltet.
2. `/operator` öffnen, Adresse eingeben. Der Link in der E-Mail gilt 15 Minuten und einmal, die Anmeldung danach 12 Stunden.
3. Kommt keine E-Mail an, den Link per SSH im Ordner der Site erzeugen: `npm run operator:link`

Wer das Postfach von `OPERATOR_EMAIL` lesen kann, kommt in die Verwaltung. Dafür eine Adresse mit Zwei-Faktor-Schutz nehmen. Wird sie aus der `.env` entfernt, endet der Zugang mit dem Neustart.

* **Gemeinden:** ansehen, sperren, löschen, wiederherstellen. Sichtbar sind Verwaltungsdaten und die Anzahl der Einträge, keine Inhalte (Passwörter, Wiki, Meldungen).
* **Benutzer:** freischalten, sperren, entfernen, zum Administrator machen (z.B. wenn eine Gemeinde keinen mehr hat). Ein aktiver Administrator bleibt immer übrig.
* **Fristen:** siehe Tabelle. Änderungen gelten ab jetzt; bereits gelöschte oder gewarnte Gemeinden behalten das Datum aus ihrer E-Mail.
* **E-Mail-Vorlagen:** Texte aller E-Mails auf Deutsch und Englisch mit Platzhaltern, Vorschau und Testversand an dich. Nur der Anmelde-Link des Betreibers ist fest, damit du dich nicht aussperrst.
* **Libraries:** Installierte und neuste Version der verwendeten Libraries und von Node.js, dazu bekannte Sicherheitslücken. Geprüft wird täglich und nach jeder Installation; für eine neue Lücke bekommst du einmal eine E-Mail. An npm gehen dabei nur Paketnamen und Versionen. Wie du aktualisierst, steht in [Abschnitt 9](#9-updates-einspielen).

| Frist | Standard | Ablauf |
| --- | --- | --- |
| Wiederherstellen | 30 Tage | Löscht ein Administrator die Gemeinde (Einstellungen → Gemeinde) oder du, ist sie sofort gesperrt. Bis zum Ablauf kann sie ein Administrator wiederherstellen, danach werden alle Daten gelöscht. |
| Inaktivität | 3 Monate | Hat so lange niemand kahal.tools benutzt, geht eine Warnung an alle Administratoren der Gemeinde. |
| Löschung nach der Warnung | 30 Tage | Meldet sich vorher jemand an, ist die Löschung abgewendet. Sonst werden alle Daten gelöscht, **ohne** weitere Frist zum Wiederherstellen. |

Gut zu wissen:

* Bestehende Gemeinden gelten ab dem Einspielen dieses Updates als frisch benutzt. Die ersten Warnungen kommen also frühestens nach Ablauf der Inaktivitätsfrist.
* „Verschickt“ heisst, dass der Mailserver die Warnung angenommen hat. Kommt sie später als unzustellbar zurück, merkt kahal.tools das nicht. Unzustellbare E-Mails landen im Postfach des Absenders (`MAIL_FROM`): dort gelegentlich nachsehen. Gewarnte Gemeinden stehen unter **Gemeinden → Inaktiv**.
* Gewarnt und gelöscht wird vom Zeitplan (`RUN_SCHEDULER=true`).
* Nicht gelöscht werden Podcast-Dateien auf dem Speicherplatz der Gemeinde und Videos auf YouTube; darauf weist die Oberfläche hin. Auch Datenbank-Sicherungen von Infomaniak enthalten gelöschte Daten, bis sie überschrieben sind. **Nach dem Einspielen einer alten Sicherung** sind inzwischen gelöschte Gemeinden wieder da.

### 5.5 Build- und Startbefehl

In den Einstellungen der Node.js-Site:

| Feld | Wert |
| --- | --- |
| **Build-Befehl** | `npm ci --include=dev && npm run build` |
| **Start-/Ausführungsbefehl** | `npm start` |
| **Port** | `3000` (gleich wie `PORT` in der `.env`) |

Alternativ per SSH: `npm ci --include=dev && npm run build`, danach die Site im Manager (neu) starten.
Beim Start werden die Datenbank-Tabellen automatisch angelegt bzw. migriert.

Test: <https://tools.deine-domain.ch/api/health> sollte `{"ok":true}` zeigen.

---

## 6. Infomaniak Public Cloud: Podcast-Worker

Der Worker lädt den YouTube-Ausschnitt, erstellt die MP3 und lädt sie hoch. Er braucht **keine eingehenden Ports** und fragt den Server selbst nach Arbeit.

### 6.1 Instanz erstellen (so günstig wie möglich)

1. Manager → **Public Cloud** → Projekt erstellen (falls noch nicht vorhanden) → **Horizon-Dashboard** öffnen.
2. **Compute → Key Pairs → Create Key Pair** (oder deinen öffentlichen SSH-Schlüssel importieren).
3. **Compute → Instances → Launch Instance:**
   * **Source:** Image **Ubuntu 24.04**
   * **Flavor:** die **kleinste verfügbare** Variante (1 vCPU, 1–2 GB RAM). Das reicht für einen Podcast nach dem anderen.
   * **Volume:** Standard (z.B. 20 GB) genügt – Dateien werden nach dem Upload sofort gelöscht.
   * **Networks:** `ext-net1` (öffentlich)
   * **Security Groups:** eine Gruppe, die **eingehend nur SSH (Port 22)** erlaubt – am besten nur von deiner IP. Ausgehend: alles erlaubt (Standard).
   * **Key Pair:** das aus Schritt 2.
4. Nach dem Start die öffentliche IP notieren.

> Kosten sparen: Der Worker braucht im Leerlauf praktisch keine CPU (eine kurze Anfrage alle 20 s). Mit `WORKER_CONCURRENCY=1` werden Aufträge nacheinander abgearbeitet – mehrere gleichzeitige Podcasts landen einfach in der Warteschlange.

### 6.2 Docker installieren und Worker starten

```bash
ssh ubuntu@IP-DER-INSTANZ

# Docker installieren
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit          # neu verbinden, damit die Gruppe aktiv wird
ssh ubuntu@IP-DER-INSTANZ

# Code holen (nur der Worker-Ordner wird gebraucht).
# Privates Repo: wie in 5.3 einen Deploy-Key anlegen und bei GitHub hinterlegen.
git clone --depth 1 git@github.com:DEIN-GITHUB-NAME/kahal-tools.git
cd kahal-tools/apps/worker

cp .env.example .env
nano .env     # SERVER_URL=https://tools.deine-domain.ch und WORKER_TOKEN (gleich wie auf dem Server)

docker compose up -d --build
docker compose logs -f        # sollte "Worker ... startet" zeigen; mit Strg+C verlassen
```

Der Container startet nach einem Neustart der Instanz automatisch wieder und aktualisiert `yt-dlp` beim Start und täglich.

**Skalieren:** Bei viel Last `WORKER_CONCURRENCY=2` setzen (dann braucht es eher 2 vCPU) oder eine zweite Instanz mit derselben `.env` starten.

### 6.3 YouTube über IPv6

YouTube blockiert Downloads von IPv4-Adressen aus Rechenzentren oft mit „Sign in to confirm you're not a bot“. Über IPv6 klappt es in der Regel ohne Cookies. Der Worker läuft deshalb im Host-Netzwerk (`network_mode: host` in `docker-compose.yml`) und lädt mit `YTDLP_IP_VERSION=6` über IPv6.

Prüfen, ob die Instanz IPv6 hat (`HTTP/2 200` = ja):

```bash
curl -6 -sI https://www.youtube.com | head -1
```

Bestehende Installationen: in `apps/worker/.env` die Zeile `YTDLP_IP_VERSION=6` ergänzen, dann `docker compose up -d --build`. Ohne IPv6 die Zeile leer lassen.

### 6.4 Server nur bei Bedarf laufen lassen (optional, spart Kosten)

kahal.tools kann die Instanz automatisch starten, sobald ein Podcast in der Warteschlange ist, und sie nach einer einstellbaren Leerlaufzeit wieder herunterfahren. Gestoppte Instanzen werden bei Infomaniak nicht mehr verrechnet – nur der Speicher (Volume) und die öffentliche IPv4-Adresse kosten weiter.

**1. Application Credential erstellen** (ein Zugang nur für dieses Projekt, ohne dein Passwort):

1. Im Horizon-Dashboard oben links das richtige Projekt wählen.
2. **Identity → Application Credentials → Create Application Credential**
   * **Name:** `kahal-tools`
   * **Secret:** leer lassen (wird erzeugt)
   * **Expiration:** leer lassen (läuft nicht ab)
   * **Roles:** leer lassen (übernimmt deine Rolle im Projekt)
   * „Unrestricted“ **nicht** anhaken
3. **Create** → **ID** und **Secret** kopieren. Das Secret wird nur dieses eine Mal angezeigt.
4. Auth-URL nachschauen: **Project → API Access → Identity**, z.B. `https://api.pub1.infomaniak.cloud/identity/v3` (bei neueren Projekten `pub2`).

**2. Instanz-ID nachschauen:** **Compute → Instances** → Name der Worker-Instanz anklicken → **ID** kopieren.

**3. In der `.env` von kahal.tools eintragen** (auf dem Node.js-Hosting, gilt für alle Gemeinden):

```
OPENSTACK_AUTH_URL=https://api.pub1.infomaniak.cloud/identity/v3
OPENSTACK_APP_CRED_ID=...          # ID aus Schritt 1
OPENSTACK_APP_CRED_SECRET=...      # Secret aus Schritt 1
WORKER_SERVER_ID=...               # ID aus Schritt 2
WORKER_SERVER_IDLE_MINUTES=15      # herunterfahren nach 15 Minuten ohne Auftrag
```

`OPENSTACK_REGION` leer lassen (wird automatisch erkannt). Danach die Node.js-Site im Manager neu starten.

Ab jetzt: Podcast erstellen → Instanz startet (ca. 1 Minute) → Docker startet den Worker automatisch → Auftrag wird verarbeitet → nach der Leerlaufzeit fährt die Instanz wieder herunter. **Von Hand starten und stoppen** kann die Instanz nur der Betreiber, unter `/operator` → **Worker-Server**. Nach einem Start von Hand bleibt sie mindestens die Leerlaufzeit lang an; gestoppt wird nicht, solange ein Podcast verarbeitet wird. Die Gemeinden sehen unter Einstellungen → Podcast → **Podcast-Verarbeitung** nur, ob der Server läuft, startet oder ruht, und wie viele ihrer Podcasts warten. Name der Instanz und Fehlermeldungen von OpenStack sehen sie nicht.

> Wichtig: Den Worker auf der Instanz nicht mit `docker compose stop` anhalten – sonst startet er nach dem Hochfahren nicht automatisch. Zum Aktualisieren `docker compose up -d --build` verwenden.

### 6.5 Sicherheit überwachen

Unter `/operator` → **Worker-Server** zeigt kahal.tools, wie sicher der Worker-Server ist. Der Worker schickt dafür beim Start und alle 6 Stunden einen Bericht. Ist die Instanz gestoppt, gilt der letzte Bericht mit seinem Datum; für die Prüfung wird sie nie gestartet. Neue Probleme kommen wie bei den Libraries einmal per E-Mail.

| Was | Woher | Wann es eine Meldung gibt |
| --- | --- | --- |
| Libraries des Workers | Bericht | Bekannte Sicherheitslücke |
| Node.js, Alpine, ffmpeg, Baudatum des Images | Bericht | Node.js-Sicherheitsupdate verpasst oder Alpine ohne Updates: Image neu bauen |
| Updates des Betriebssystems, automatische Updates, Kernel | Bericht, nur mit Lesezugriff (unten) | Automatische Updates aus, oder Sicherheitsupdates offen ohne automatische Updates |
| Offene Ports der Instanz | Bericht | (nur Anzeige) |
| Firewall-Regeln (Security Groups) | OpenStack, auch bei gestoppter Instanz (braucht 6.4) | Mehr als SSH aus dem ganzen Internet offen |

**Lesezugriff auf das Betriebssystem:** `apps/worker/docker-compose.yml` bindet einige Ordner der Instanz **nur lesend** in den Container ein (`/etc/os-release`, `/etc/apt/apt.conf.d`, `/var/lib/apt/periodic`, `/var/lib/update-notifier`, `/boot`). Darin stehen nur Versionen und Zeitstempel, keine Geheimnisse; ändern kann der Worker dort nichts. Wer das nicht will, löscht diese Zeilen: Dann fehlen nur die Angaben zum Betriebssystem.

**Empfohlen auf der Instanz** (einmal per SSH):

```bash
# Automatische Sicherheitsupdates (bei Ubuntu meist schon eingeschaltet)
sudo apt install -y unattended-upgrades update-notifier-common
sudo dpkg-reconfigure -plow unattended-upgrades     # „Ja“ wählen
cat /etc/apt/apt.conf.d/20auto-upgrades            # beide Werte "1"
```

* Ein neuer Kernel wird erst nach einem Neustart aktiv. Mit „Server nur bei Bedarf“ (6.4) passiert das beim nächsten Stoppen und Starten von selbst, sonst `sudo reboot`.
* **Firewall:** In der Security Group nur SSH (Port 22) erlauben, am besten nur von der eigenen IP-Adresse. Der Worker braucht keine eingehenden Verbindungen.
* **Bestehende Installationen:** `git pull` und `docker compose up -d --build` im Ordner `apps/worker`. Erst danach schickt der Worker Berichte.

---

## 7. Erste Schritte im Tool

1. <https://tools.deine-domain.ch> öffnen → **Mit Planning Center anmelden** (siehe [Abschnitt 3](#3-planning-center-oauth-app-einmal-für-alle-gemeinden)) oder **Mit ChurchTools anmelden** (siehe [Abschnitt 3b](#3b-churchtools-pro-gemeinde)). Du bist als erste Person deiner Gemeinde automatisch **Administrator**.
2. **Einstellungen → Planungstool:** Login-Link der Gemeinde kopieren und weitergeben, Service Types bzw. Kalender auswählen.
   * **Sprache:** Gemeinden in der Schweiz, Deutschland, Österreich und Liechtenstein sehen kahal.tools auf Deutsch, alle anderen auf Englisch, egal wo man sich anmeldet. Unter **Einstellungen → Gemeinde** lässt sich das für alle ändern, unten im Menü für sich selbst.
3. **Einstellungen → Livestream:** **Mit YouTube verbinden** (die Google-Zugangsdaten hinterlegt der Betreiber, siehe [Abschnitt 4](#4-google--youtube-api-einmal-für-alle-gemeinden)). Danach Vorlagen, Startzeit-Item (z.B. „Livestream“), Streamschlüssel und Playlist einstellen.
   * Beim Erstellen eines Livestreams lassen sich eine **Playlist** wählen (oder direkt eine neue erstellen) und ein **Thumbnail** setzen: das Bild aus dem Plan (Vorlage „Thumbnail-Vorschlag“, z.B. `{{series.artwork}}`) oder ein eigenes Bild. Eigene Thumbnails erlaubt YouTube nur für bestätigte Kanäle: einmalig unter <https://www.youtube.com/verify> per SMS bestätigen.
   * Der **Streamschlüssel** sorgt dafür, dass OBS/der Encoder immer an denselben Schlüssel sendet; neue Livestreams werden automatisch damit verbunden.
   * **Livestreams automatisch erstellen:** Jeden Tag zur eingestellten Uhrzeit (Zeitzone der Gemeinde) schaut kahal.tools, welche Pläne in den nächsten X Tagen anstehen, und erstellt für jeden Plan ohne Livestream einen Stream nach den Vorlagen (inkl. Playlist; das Thumbnail aus der Vorlage wird gesetzt, wenn es ein JPEG/PNG bis 2 MB ist). Optional nur für Pläne mit einem bestimmten Item (z.B. „Livestream“) oder einem bestimmten Feld (z.B. `{{notes.Livestream}}` ist nicht leer, `{{plan.title}}` enthält …). Das Planungstool wird im Namen der Person gelesen, die die Automatik einschaltet. **Testlauf** zeigt, was erstellt würde; der Verlauf zeigt die letzten Läufe. Ein automatisch erstellter und danach gelöschter Stream wird nicht erneut erstellt. Bei einem Fehler bekommt die verantwortliche Person eine E-Mail (falls SMTP eingerichtet ist).
4. **Einstellungen → Podcast:** FTP-Daten eintragen → **Verbindung testen** → Vorlagen und Feed-Angaben ausfüllen.
   * **Podcasts automatisch erstellen:** Alle 30 Minuten prüft kahal.tools die vergangenen Livestreams der letzten Tage. Hat ein Livestream noch keinen Podcast und trifft einer der Auslöser zu, wird die Episode nach den Vorlagen erstellt und veröffentlicht:
     * **Auf YouTube geschnitten:** Das Video ist mindestens 2 Minuten kürzer als der Stream (in YouTube Studio gekürzt). Das ganze geschnittene Video wird zum Podcast.
     * **In einer Playlist:** Das Video wurde der gewählten Playlist hinzugefügt (z.B. „Predigten“).
     * **Text in der Beschreibung:** z.B. `#podcast`. Mit Zeiten dahinter (`#podcast 12:30-55:10`) wird nur dieser Teil verwendet.
     * Sonst gilt der eingestellte **Ausschnitt**: ganzes Video oder ein Item aus dem Plan (z.B. „Predigt“, Start und Länge laut Plan ab Streamstart).
     * Der Plan kommt vom Livestream oder wird anhand der Startzeit gesucht. Pläne mit Podcast werden übersprungen, ein automatisch erstellter und danach gelöschter Podcast entsteht nicht wieder. Das Planungstool wird im Namen der Person gelesen, die die Automatik einschaltet. **Testlauf** zeigt, was erstellt würde; im Verlauf erscheinen nur Läufe, die etwas erstellt haben oder einen Fehler hatten (dann auch per E-Mail, einmal pro Fehler).
5. **Einstellungen → Besucherzähler:** Orte anlegen (Saal EG, Saal OG, …), Livestream-Zählung einstellen.
6. **Material:** Technik-Material erfassen. Beim Tippen schlägt das Formular bestehendes Material vor: beim **Namen** passende Artikel (alle eingetippten Wörter in Name, Marke oder Modell). Ein gewählter Artikel dient als Vorlage: Marke, Modell, Kategorie, Beschreibung, Link und Bild werden übernommen (ein eigenes Bild wird kopiert), Käufe nicht. **„+ Kauf“** im Vorschlag öffnet stattdessen den bestehenden Artikel mit einem neuen Kauf. **Marke**, **Modell** (gefiltert nach Marke; ergänzt leere Felder) sowie **Kategorie/Unterkategorie** schlagen vorhandene Werte vor. Beim Bearbeiten eines Artikels liest **Ausfüllen** neben dem Link Marke, Modell, Bild, Beschreibung und Kategorie von der Seite (Produktdaten im Seitenquelltext, sonst Open-Graph-Angaben) und füllt nur leere Felder. Manche Shops blockieren automatische Abrufe. Das Bild wird auf dem Server gespeichert. **Quittungen** (PDF/Bild, max. 10 MB) lassen sich pro Kauf gleich beim Erfassen anhängen oder später hinterlegen. Mit **„Erstellen und weiteren erfassen“** bleiben Kategorie und Baugruppe für den nächsten Artikel stehen. Gibt es den Namen schon, weist das Formular darauf hin.
   * **Übersicht:** Die Liste ist nach Kategorien gegliedert (einzeln auf- und zuklappbar). Baugruppen sind eine Zeile; ein Klick zeigt ihre Artikel, der Stift öffnet die Baugruppe. Unter **„Spalten“** wählt jede Person, was angezeigt wird (Marke/Modell, Anzahl, Inventar-Nr., letzter Kauf, Kaufwert, Quittung, Notizen, Status …); die Wahl gilt für den jeweiligen Browser. Ein Klick auf den Spaltentitel sortiert. Schnellfilter zeigen z.B. nur Defektes oder Artikel, bei denen eine Quittung fehlt.
   * **Mehrere Artikel ändern:** „Auswählen“, Artikel anklicken, „Gemeinsam ändern“: setzt Kategorie, Status oder Baugruppe (auch eine neue) für alle auf einmal.
   * **Eigenes Bild:** Im Formular von Artikel und Baugruppe auf das Bildfeld klicken oder ein Foto hineinziehen (JPG, PNG, WebP; auf dem Handy auch direkt aufnehmen). Es wird auf höchstens 1200 px verkleinert und ersetzt das Bild aus dem Shop-Link. Eine Baugruppe ohne eigenes Bild zeigt in der Liste das Bild eines ihrer Artikel. Ein erneuter Import lässt gespeicherte Bilder unverändert.
   * **Artikel ansehen:** Ein Klick öffnet die Ansicht mit Eckdaten, Käufen, Quittungen und Meldungen; der Status lässt sich dort direkt ändern, alles andere über **„Bearbeiten“**.
   * **Käufe:** Ein Artikel (z.B. *ACT 70TC Taschensender*) wird nur einmal erfasst, auch wenn er mehrmals zu unterschiedlichen Zeitpunkten gekauft wurde. Im Artikel unter *Käufe* pro Kauf Datum, Anzahl, Stückpreis und Währung eintragen. Die **Anzahl** des Artikels ist dann die Summe aller Käufe, der Wert die Summe aus Stückpreis × Anzahl.
   * **Kategorien und Unterkategorien:** Freie Texte mit Vorschlägen aus dem bestehenden Material, z.B. *Audio › Mikrofone*. Die Unterkategorie schlägt nur Werte der gewählten Kategorie vor. Die Liste lässt sich nach Kategorie oder Unterkategorie filtern; Kategorien helfen auch beim Zuordnen von Meldungen.
   * **Baugruppen:** Jeder Artikel wird einzeln erfasst. Gehören mehrere zusammen (z.B. DL32-Stagebox und ihr Case), fasst **„Neue Baugruppe“** sie zusammen: Artikel auswählen oder direkt in der Baugruppe neu erfassen; im Artikel lässt sich die Baugruppe auch über das Feld *Baugruppe* wählen. Im Dialog der Baugruppe wird pro Artikel die **Anzahl** gesetzt (z.B. 4 Funkempfänger, 8 Antennen; bei Artikeln mit Käufen ergibt sie sich aus den Käufen); die Summe rechnet Preis × Anzahl. Jeder Artikel behält Preis, Quittung und Meldungen; in der Liste erscheint die Baugruppe als eine Zeile mit dem schlechtesten Status ihrer Artikel (Spalte *Kaufwert*: Summe ihrer Artikel). **Auflösen** entfernt nur die Baugruppe, die Artikel bleiben.
   * **Import / Export** (Knopf im Seitenkopf): alle Artikel als **CSV** (für Excel, Semikolon) oder **JSON** herunterladen. Importiert werden CSV-, Excel- (.xlsx) und JSON-Dateien mit beliebig vielen Artikeln; nötig ist nur die Spalte *Name*, die übrigen Spalten heissen wie im Export (Marke, Kategorie, Baugruppe, Anzahl, Status, Kaufdatum, Kaufpreis, Währung …). Der Export schreibt **eine Zeile pro Kauf**. Vor dem Import zeigt eine Vorschau, was neu erstellt, aktualisiert oder wegen Fehlern übersprungen wird. Zeilen mit bekannter ID, eindeutiger Inventar-Nr. oder gleichem Name + Marke + Modell gehören zum selben Artikel: mehrere solche Zeilen werden zu **einem Artikel mit mehreren Käufen** zusammengeführt (Badge „Weiterer Kauf“), statt doppelte Artikel anzulegen. Beim Aktualisieren gelten nur die Spalten der Datei; enthält die Datei Käufe, ersetzen sie die bisherigen Käufe des Artikels. Fehlende Baugruppen werden angelegt. Quittungen und hochgeladene Bilder sind nicht enthalten.
   * **Eine Quittung für mehrere Artikel:** einmal hochladen, bei den anderen Käufen mit **„Vorhandene verknüpfen“** hinzufügen. Entfernen löst die Quittung nur von diesem Kauf; gelöscht wird sie erst, wenn sie nirgends mehr gebraucht wird.
   * **Quittung pro Kauf:** Im Artikel unter *Käufe & Quittungen* (oder im Formular) hat jeder Kauf eigene Knöpfe zum Hochladen und Verknüpfen. Wird ein Kauf gelöscht, bleiben seine Quittungen unter *Quittungen ohne Kauf* und lassen sich neu zuordnen. Ein erneuter Import behält die Quittungen von Käufen mit gleichem Datum und Preis.
   * **Einstellungen → Material:** Link zur öffentlichen **Meldeseite** kopieren (enthält einen zufälligen Schlüssel, wird nicht von Suchmaschinen gefunden). Jeder Artikel hat zusätzlich einen direkten Meldelink, z.B. für einen QR-Code auf dem Gerät. „Neuen Link erzeugen“ macht alle bisherigen Links ungültig.
   * **Meldeformular:** Über den allgemeinen Link beschreibt die Person in einem Textfeld, welches Gerät betroffen ist (keine Artikelauswahl); über den Link eines Artikels steht der Artikel schon fest. Dazu kommen Beschreibung, bis zu 3 Fotos (JPEG, PNG, WebP oder HEIC, je max. 10 MB), Name sowie freiwillig E-Mail und Telefonnummer.
   * Neue Meldungen gehen per E-Mail an alle mit dem Recht **Material → Meldungen erhalten** (Benutzer oder Gruppe); hat niemand dieses Recht, an die Administratoren. Fotos hängen an der E-Mail (bis 10 MB insgesamt). Der Artikel wird dabei auf „Defekt“ gesetzt. Unter **Material → Meldungen** werden sie bearbeitet und erledigt; Meldungen über den allgemeinen Link ordnet man dort mit **„Artikel zuordnen“** einem Artikel zu (dieser wird dann ebenfalls „Defekt“).
   * **Vermietung** (Reiter *Vermietungen* und *Kalender* im Material; eigene Rechte unter *Vermietung*, weil dort Kundenadressen und Rechnungen liegen):
     1. Unter **Einstellungen → Vermietung** einmalig Absender, Logo, IBAN, Preise und Texte festlegen. Name, Adresse und Logo lassen sich aus dem Planungstool übernehmen (Planning Center: Adresse des Standorts/Campus; ChurchTools liefert nur Name, Website und Logo).
     2. **Preise:** Ein Prozentsatz des Neupreises (Stückpreis des neusten Kaufs in CHF, auf 5 Rappen gerundet) gilt für alles Material. Ein **eigener Mietpreis** beim Artikel geht vor. Die Preise gelten pro Tag oder einmal pro Vermietung, umschaltbar pro Position.
     3. **Neue Vermietung:** Zeitraum und Kunde wählen (neu erfassen oder aus dem Planungstool übernehmen), rechts Material anklicken; eine Baugruppe fügt alle ihre Artikel hinzu. Angezeigt wird, was im Zeitraum noch frei ist. Alternativ in der Materialliste Artikel auswählen → **Vermieten**. Freie Positionen (z.B. Transport) und Rabatt sind möglich.
     4. **Offerte erstellen** speichert ein PDF mit Nummer (`OF-2027-001`); Texte und Vorschau im selben Fenster. Eine neue Fassung behält die Nummer.
     5. **Definitiv vermieten** reserviert das Material und benachrichtigt per E-Mail alle mit dem Recht **Vermietung → Meldungen erhalten** (sonst die Administratoren). Dasselbe gilt für spätere Änderungen an Zeitraum oder Material und für eine Absage. Ist zu wenig Material frei, fragt das Tool nach.
     6. **Rechnung erstellen** (`RE-2027-001`) mit Schweizer QR-Zahlteil. Danach sind die Angaben gesperrt. **Rechnung stornieren** gibt sie wieder frei, das PDF bleibt erhalten, die nächste Rechnung bekommt eine neue Nummer. Mit einer normalen IBAN steht eine Creditor Reference (`RF…`) auf der Rechnung, mit einer QR-IBAN eine QR-Referenz. Die erste Rechnung vor dem Versand mit der Banking-App scannen und prüfen.
     7. Der **Kalender** zeigt pro Monat, wann welches Material weg ist. Ihn sehen auch Personen, die nur das Material ansehen dürfen, ohne Kunden und Preise.
7. **Wiki:** Anleitungen und Dokumentationen. Zuerst einen **Bereich** anlegen (Recht *Wiki → Einstellungen*), z.B. *Technik*; ein Bereich ist für alle mit *Wiki → Ansehen* offen oder nur für bestimmte Gruppen sichtbar. Darin Seiten und Unterseiten erstellen.
   * **Schreiben:** *Visuell* (wie in Word) oder *Markdown* mit Vorschau, jederzeit umschaltbar. Gespeichert wird Markdown. Im visuellen Editor gehen auch Kürzel: `# ` für einen Titel, `- ` für eine Liste, `| A | B |` und Enter für eine Tabelle. Was Markdown nicht kennt (verbundene Zellen, Textfarben), gibt es nicht. Enthält eine Seite Markdown, das der visuelle Editor nicht darstellen kann (z.B. HTML), lässt sie sich nur als Markdown bearbeiten.
   * **Diagramme** (Netzwerk, Signalwege, Abläufe) als Code mit [Mermaid](https://mermaid.js.org/syntax/flowchart.html): Knopf *Diagramm*, Vorlage wählen, Text anpassen. Die Anordnung macht Mermaid selbst. In Markdown ist es ein Codeblock mit der Sprache `mermaid`. Ein Klick auf das Diagramm vergrössert es.
   * **Zeichnungen** (Bühnenpläne, Skizzen, freies Layout): Knopf *Zeichnung* öffnet den Zeicheneditor. Später weiterbearbeiten: Doppelklick auf die Zeichnung; in Markdown den Cursor auf ihre Zeile setzen und *Zeichnung* wählen.
   * **Bilder und Dateien** (max. 10 MB) hochladen, hineinziehen oder einfügen. Fotos werden auf höchstens 1600 px verkleinert. Sie gehören zur Seite und sind nur für Personen sichtbar, die den Bereich sehen.
   * **Öffentlich teilen** (Menü „…“): erzeugt einen Link, mit dem jede Person die Seite ohne Anmeldung lesen kann, z.B. für Gastmusiker. Zu sehen ist immer die aktuelle Fassung mit Bildern, Diagrammen und Anhängen; Links auf andere Wiki-Seiten erscheinen als Text. Der Link lässt sich erneuern (der alte gilt dann nicht mehr) oder sperren. Teilen darf, wer Wiki → Bearbeiten hat, bei Bereichen nur für bestimmte Gruppen zusätzlich Wiki → Einstellungen. Geteilte Seiten tragen ein Weltkugel-Symbol.
   * **Menü „…“:** Unterseite, Verschieben (auch in einen anderen Bereich), Material verknüpfen (beim Artikel erscheint dann der Link zur Anleitung), Verlauf mit Wiederherstellen, als Markdown herunterladen, Löschen.
   * Ändern zwei Personen dieselbe Seite gleichzeitig, wird nichts still überschrieben. Nicht gespeicherter Text bleibt als Entwurf im Browser.
   * **Exportieren** (Recht *Wiki → Einstellungen*): alle Bereiche, die du siehst, als ZIP mit Markdown-Dateien, Bildern und Anhängen. Verweise zwischen Seiten funktionieren auch in der ZIP-Datei. Frühere Fassungen sind nicht enthalten.
8. **Passwörter:** Zugangsdaten der Gemeinde ablegen (Titel, Benutzername, Passwort, Adresse, Notizen). Passwort und Notizen werden verschlüsselt gespeichert (`ENCRYPTION_KEY` – **nie ändern**, sonst sind die Passwörter nicht mehr lesbar) und erst auf Klick („Anzeigen“ bzw. Kopieren) geladen. Der Würfel erzeugt ein sicheres Passwort.
   * **Kategorien** (Recht *Passwörter → Einstellungen*) ordnen die Einträge. Wird eine Kategorie auf Gruppen eingeschränkt, sehen ihre Einträge nur Mitglieder dieser Gruppen und Administratoren. Einträge ohne Kategorie sehen alle mit dem Recht *Passwörter → Ansehen*.
   * Jeder Eintrag zeigt seinen Verlauf; unter **Protokoll** steht, wer wann welches Passwort angezeigt oder geändert hat.
   * **Exportieren** (nur Administratoren): alle Einträge als CSV-Datei im Aufbau von Bitwarden. **Die Datei ist nicht verschlüsselt**, also sicher aufbewahren und danach löschen. Jeder Export steht im Protokoll.
9. **Einstellungen → Benutzer:** Personen aus dem Planungstool **einladen** (sie bekommen eine E-Mail mit dem Login-Link, sofern SMTP eingerichtet ist; „Erneut senden“ schickt sie nochmals) und Rechte vergeben, oder **Gruppen** (z.B. „Technik“) anlegen. Personen, die sich selbst anmelden, erscheinen als Zugangsanfrage.

10. **Bestehende Daten übernehmen (optional):**
   * **Einstellungen → Podcast → Feed importieren:** Adresse des bisherigen RSS-Feeds eingeben. Die Episoden erscheinen in der Liste und im neuen Feed; die Audiodateien bleiben beim bisherigen Anbieter.
   * **Einstellungen → Besucherzähler → Datei importieren:** CSV- oder Excel-Datei mit den Spalten `Datum`, optional `Uhrzeit`, `Titel`, `Livestream`, `Bemerkung` und je einer Spalte pro Ort. Die Vorschau zeigt, wie jede Spalte verstanden wird.
   * Importierte Einträge brauchen keinen Plan. Mit **„Neue Einträge automatisch einem Plan zuordnen“** (standardmässig an) werden sie beim Import verknüpft: Besucherzahlen mit dem Plan vom selben Tag (bei mehreren Plänen entscheidet die Uhrzeit bzw. der Titel), Podcast-Episoden mit dem Plan vom Veröffentlichungstag oder bis zu zwei Tage davor (mit ähnlichem Titel bis zu einer Woche). Fehlen Uhrzeit oder Titel in der Besucher-Datei, werden sie aus dem Plan übernommen. Nicht eindeutige Fälle und bereits vergebene Pläne bleiben frei; die Vorschau zeigt die Zuordnung vor dem Import. Beim Bearbeiten lässt sich ein Plan jederzeit nachträglich verknüpfen.
   * **Einstellungen → Livestream → Livestreams Plänen zuordnen:** Sucht vergangene YouTube-Livestreams ohne Plan (z.B. direkt auf YouTube erstellte) und ordnet sie anhand der Startzeit dem Plan desselben Tages zu, der Titel hilft bei Abweichungen. „Livestreams prüfen“ zeigt die Vorschau, erst „… zuordnen“ speichert. Berücksichtigt werden die letzten 1000 Livestreams.
11. **Podcast → Einbetten:** iframe-Code für die Webseite kopieren. Er zeigt die neueste Predigt mit Player und – falls vorhanden – einem Link zum passenden YouTube-Stream.

> **Ein Plan, ein Eintrag:** Jeder neue Livestream, Podcast und jede Besucher-Erfassung gehört zu genau einem Plan, und jeder Plan kann pro Tool nur einmal verwendet werden. Bereits verwendete Pläne sind in der Auswahl ausgegraut.

> **Dateinamen:** Die MP3-Dateien heissen nach dem Erstellungszeitpunkt in Sekunden seit 1970, z.B. `1787908529.mp3`.

> **Gleichzeitige Zuschauer:** YouTube liefert diese Zahl nur **während** des Streams. kahal.tools fragt sie bei Streams, die über das Tool erstellt wurden, alle 2 Minuten ab und speichert den Spitzenwert.

---

## 8. Podcast bei Apple / Spotify anmelden

Der Feed-Link steht im Tool unter **Podcast** (Format `https://tools.deine-domain.ch/feeds/<gemeinde>/podcast.xml`).

* **Apple Podcasts:** <https://podcastsconnect.apple.com> → „+“ → „Neue Show“ → „RSS-Feed hinzufügen“.
* **Spotify:** <https://podcasters.spotify.com> → „Podcast hinzufügen“ → RSS-Feed-Link.

Vorher in **Einstellungen → Podcast → Feed** mindestens Titel, Autor, E-Mail und ein quadratisches Cover (1400–3000 px) eintragen und einen ersten Podcast veröffentlichen.

---

## 9. Updates einspielen

Lokal entwickeln → committen → `git push`. Danach:

**Server (Infomaniak Node.js):**

```bash
cd ~/sites/tools.deine-domain.ch
git pull
npm ci --include=dev && npm run build
```

Dann die Site im Manager neu starten. Datenbank-Migrationen laufen beim Start automatisch.

**Worker (Public Cloud):**

```bash
cd ~/kahal-tools && git pull
cd apps/worker && docker compose up -d --build
```

Server und Worker immer zusammen aktualisieren: Neue Auftragsarten (z.B. feed.xml-Upload) bearbeitet nur ein aktueller Worker; bis dahin bleiben sie in der Warteschlange.

### Libraries aktualisieren

Infomaniak aktualisiert die Libraries von kahal.tools nicht, das ist Sache des Betreibers. Auf dem eigenen Computer (laufenden Entwicklungsserver vorher stoppen):

```bash
npm update          # nur kleine Updates innerhalb der erlaubten Versionen
npm test
npm run build
```

Danach `package-lock.json` committen, pushen und den Server wie oben aktualisieren. Eine **neue Hauptversion** kann Anpassungen am Code brauchen: einzeln angehen, nie mehrere zusammen. `npm audit fix --force` nicht verwenden, es wechselt ungefragt Hauptversionen, teilweise auch zurück auf uralte.

* **`overrides` in `package.json`** erzwingen sichere Versionen von Unterpaketen, weil exceljs und Prisma 6 selbst noch verwundbare verlangen. Beim Wechsel auf Prisma 7 oder eine neue exceljs-Version den jeweiligen Eintrag entfernen und mit `npm audit` prüfen, ob er noch nötig ist. Dasselbe gilt für den Zeicheneditor Excalidraw. Der Eintrag für `react`/`react-dom` verhindert, dass ein Unterpaket eine zweite React-Version mitbringt: Mit zwei Versionen bleibt die ganze App weiss. Bei einem React-Update also auch dort anpassen.
* **Node.js** wird in den Einstellungen der Site bei Infomaniak gewählt.
* **Länderdaten:** `@ip-location-db/geo-whois-asn-country-mmdb` ordnet IP-Adressen einem Land zu (Sprache ohne Anmeldung). Ein bis zwei Mal im Jahr aktualisieren reicht.
* **Worker-Server:** `docker compose build --pull --no-cache && docker compose up -d` holt Node.js, Alpine, ffmpeg und die Libraries neu (yt-dlp aktualisiert sich selbst). Das ist nötig, wenn `/operator` → Worker-Server „Image neu bauen“ meldet. Das Betriebssystem der Instanz halten die automatischen Updates aktuell (6.5), sonst `sudo apt update && sudo apt upgrade`.
* **GitHub:** Unter **Settings → Advanced Security** zusätzlich **Dependabot alerts** und **Dependabot security updates** einschalten. GitHub schlägt sichere Versionen dann als Pull Request vor.

---

### Suchmaschinen

Öffentlich sind nur die Startseite, die Anmeldung, Datenschutz und Impressum. Der Server setzt dort Titel und Beschreibung ins HTML und liefert `/robots.txt` und `/sitemap.xml` aus; alle Adressen darin bauen auf `APP_URL` auf, die deshalb die öffentliche Adresse sein muss. Alles andere ist mit `noindex` markiert; die frühere Seite `/ueber` leitet auf die Startseite weiter. Damit Google die neue Beschreibung zeigt: in der [Google Search Console](https://search.google.com/search-console) die Domain bestätigen, die Sitemap `https://tools.deine-domain.ch/sitemap.xml` einreichen und die Startseite neu prüfen lassen. Bis Google die Seite neu einliest, können einige Tage vergehen.

---

## 10. Probleme & Lösungen

| Problem | Lösung |
| --- | --- |
| Login: „Für Planning Center sind auf dem Server noch keine Zugangsdaten hinterlegt“ | `PCO_CLIENT_ID` / `PCO_CLIENT_SECRET` in der Server-`.env` setzen und den Server neu starten (Abschnitt 3). |
| Login: „redirect_uri mismatch“ / „invalid_client“ | Die Callback-URL in der PCO-/Google-App muss **exakt** der im Tool angezeigten Adresse entsprechen (https, ohne `/` am Ende). Client ID/Secret auf Tippfehler prüfen. |
| Login: „Dieses Konto gehört zu …, nicht zu …“ | Das PCO-Konto gehört zu einer anderen Organisation. Mit dem richtigen Konto anmelden oder den Login-Link der eigenen Gemeinde verwenden. |
| Wechsel zu einer anderen Gemeinde | Abmelden → **Bei einer anderen Gemeinde anmelden**. Abmelden bei kahal.tools meldet nicht bei Planning Center oder ChurchTools ab. Für ein anderes Konto im selben ChurchTools dort zuerst abmelden. |
| „… ist bereits eingerichtet“ beim Einrichten | Die Gemeinde existiert schon. Über ihren Login-Link anmelden; Zugangsdaten ändert ein Admin unter Einstellungen → Planungstool. |
| Nach Änderung der PCO-Zugangsdaten: „Bitte neu anmelden“ | Erwartet – Tokens gehören zur alten App. Einmal ab- und wieder anmelden. |
| ChurchTools: „wurde kein ChurchTools gefunden“ / „hat Version …“ | Adresse prüfen (die Adresse aus der Browserzeile). Nötig ist ChurchTools 3.135 oder neuer. |
| ChurchTools: „lehnt die hinterlegten Zugangsdaten ab“ | Client-Identifikator und Secret prüfen. Wurde der OAuth-Client gelöscht oder neu angelegt: auf der Login-Seite **Zugangsdaten neu eintragen** (nur Administratoren). |
| ChurchTools zeigt beim Anmelden einen Fehler statt weiterzuleiten | Die Redirect-URI im OAuth-Client muss exakt der angezeigten entsprechen. Der Person fehlt evtl. das Recht „Über ChurchTools-Konto in Drittsystem einloggen“. |
| ChurchTools: Events da, aber Dienste oder Ablauf leer | Die Person sieht sie in ChurchTools nicht, oder das Event hat keinen Ablaufplan. Bei Automatiken zählt die Person, die sie eingeschaltet hat. |
| YouTube muss jede Woche neu verbunden werden | Google-App ist noch im Status „Testing“ → in Produktion stellen (siehe 4). |
| Podcast bleibt „In Warteschlange“ | Läuft der Worker? `docker compose logs -f` auf der Cloud-Instanz. Stimmen `SERVER_URL` und `WORKER_TOKEN`? |
| FTP-Test meldete früher „Timeout when trying to open data connection“ | Das Infomaniak-Webhosting lässt keine passiven FTP-Datenverbindungen nach aussen zu. Der Verbindungstest prüft deshalb nur über Port 21 (Anmeldung, Verzeichnis, Schreibrechte). Alle Uploads (MP3, feed.xml) macht der Worker, Löschen funktioniert auch über Port 21. |
| Worker-Fehler „Sign in to confirm you're not a bot“ | YouTube blockiert Downloads von Rechenzentrums-IPs teilweise. Zuerst IPv6 einrichten (Abschnitt 6.3). Falls das nicht reicht: Mit einem (Zweit-)Google-Konto im Browser bei YouTube anmelden, Cookies mit einer Erweiterung wie „Get cookies.txt LOCALLY“ als `cookies.txt` exportieren und auf der Instanz nach `~/kahal-tools/apps/worker/data/cookies.txt` kopieren (`scp cookies.txt ubuntu@IP:~/kahal-tools/apps/worker/data/`). Der Worker verwendet die Datei automatisch. Cookies laufen nach einiger Zeit ab und müssen dann erneuert werden. |
| Worker-Fehler bei YouTube nach längerer Zeit | `yt-dlp` ist veraltet → Worker neu starten (aktualisiert sich beim Start) oder `docker compose build --no-cache && docker compose up -d`. |
| „Datei konnte auf dem Server nicht gelöscht werden“ | FTP-Benutzer braucht Löschrechte im Podcast-Verzeichnis. |
| Gleichzeitige Zuschauer fehlen | Nur für Streams verfügbar, die über kahal.tools erstellt wurden, und nur, wenn der Server während des Streams lief. Alternativ in den Einstellungen auf „Aufrufe“ umstellen. |
| `/operator`: Es kommt keine E-Mail | Steht die Adresse genau so in `OPERATOR_EMAIL`, und wurde der Server neu gestartet? Die Seite sagt bewusst nicht, ob die Adresse stimmt. Fehler beim Versand stehen im Server-Log. Notfalls `npm run operator:link`. |
| Gemeinde versehentlich gelöscht | Als Administrator der Gemeinde anmelden → **Gemeinde wiederherstellen**, oder der Betreiber unter `/operator`. Nach Ablauf der Frist hilft nur noch eine Datenbank-Sicherung. |
| `ENCRYPTION_KEY` verloren/geändert | Gespeicherte Zugangsdaten sind unlesbar: YouTube neu verbinden, FTP-Passwort neu eingeben, alle Benutzer neu anmelden. |
