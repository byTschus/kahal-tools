/**
 * Englische Fassung der rechtlichen Seiten (deutsche Fassung: legal.ts).
 * Inhaltliche Änderungen immer in beiden Fassungen vornehmen.
 */
interface LegalContext {
  /** Angaben zum Betreiber als HTML */
  operator: string;
}

interface PrivacyContext extends LegalContext {
  contact: string;
  host: string;
  updated: string;
  restoreDays: string;
  inactiveMonths: number;
  warnDays: string;
}

export const impressumEn = ({ operator }: LegalContext) => `<header>
  <a href="/">kahal.tools</a>
  <h1>Legal notice</h1>
</header>

<h2>Operator and responsible for the content</h2>
${operator}

<h2>Service</h2>
<p>kahal.tools is a free web application that helps churches plan livestreams, publish podcasts and record attendance. Each church is responsible for the content it creates and publishes with it (e.g. livestreams, podcast episodes).</p>

<h2>Liability for links</h2>
<p>This website contains links to third-party websites (e.g. Planning Center, ChurchTools, YouTube). Their respective providers are solely responsible for the content of those websites.</p>

<h2>Trademarks</h2>
<p>Planning Center is a trademark of Planning Center Online, Inc. ChurchTools is a product of ChurchTools Innovations GmbH. YouTube and Google are trademarks of Google LLC. kahal.tools is not affiliated with these companies and is neither endorsed nor reviewed by them.</p>

<h2>Privacy</h2>
<p>How personal data is processed is described in the <a href="/datenschutz?lang=en">privacy policy</a>.</p>`;

export const privacyEn = ({ operator, contact, host, updated, restoreDays, inactiveMonths, warnDays }: PrivacyContext) => `<header>
  <a href="/">kahal.tools</a>
  <h1>Privacy policy</h1>
  <p class="muted">Last updated: ${updated}</p>
</header>

<p>kahal.tools (${host}) is a web application for churches. It connects the church’s planning tool (Planning Center or ChurchTools) with YouTube livestreams, podcasts and an attendance counter. This policy describes which personal data is processed, for what purpose, where and for how long. It is based on the Swiss Federal Act on Data Protection (FADP) and, where applicable, the EU General Data Protection Regulation (GDPR).</p>
<p>This is a translation. If the two versions differ, the <a href="/datenschutz?lang=de" hreflang="de">German version</a> applies.</p>

<nav>
<ol>
  <li><a href="#verantwortlich">Who is responsible</a></li>
  <li><a href="#daten">Which data we process</a></li>
  <li><a href="#google">YouTube and Google data</a></li>
  <li><a href="#pco">Planning Center and ChurchTools</a></li>
  <li><a href="#oeffentlich">Public content</a></li>
  <li><a href="#cookies">Cookies and local storage</a></li>
  <li><a href="#empfaenger">Service providers and storage location</a></li>
  <li><a href="#dauer">Retention and deletion</a></li>
  <li><a href="#sicherheit">Security</a></li>
  <li><a href="#rechte">Your rights</a></li>
</ol>
</nav>

<h2 id="verantwortlich">1. Who is responsible</h2>
${operator}
<p>Each church is responsible for the content it records in kahal.tools (e.g. livestream titles, podcast episodes, attendance figures). The operator processes this data on the church’s behalf in order to provide the application.</p>

<h2 id="daten">2. Which data we process</h2>
<h3>User account</h3>
<ul>
  <li>Name, email address, profile picture and the person ID from the planning tool (Planning Center or ChurchTools)</li>
  <li>Name, ID or ChurchTools address, country, time zone and logo of the organization (church) from the planning tool</li>
  <li>Role, permissions and groups in kahal.tools, chosen language, time of the last sign-in</li>
  <li>Time at which the church last used kahal.tools</li>
  <li>Access tokens for the planning tool (stored encrypted)</li>
  <li>For ChurchTools, additionally the credentials of the church’s OAuth client (stored encrypted)</li>
</ul>
<p><b>Purpose:</b> signing in, assigning people to the right church and managing permissions.</p>

<h3>Invitations</h3>
<p>If an administrator invites a person, that person’s name and email address are stored and an email with the sign-in link is sent to them.</p>

<h3>Emails about the church’s account</h3>
<p>If a church is deleted or has not been used for a long time, its administrators receive an email about it (see <a href="#dauer">section 8</a>).</p>

<h3>Planning data</h3>
<p>Plans or events, order-of-service items, notes and schedules (names and positions or services) are retrieved directly from the planning tool when needed, in order to suggest livestreams and podcasts. Of this data, only the ID and title of the linked plan and the texts you take over from it (e.g. title, description, name of the preacher) are stored.</p>

<h3>Livestreams</h3>
<p>Title, description, start time, playlist, thumbnail and YouTube video ID of the livestreams, as well as viewer numbers (peak and views) of the church’s YouTube channel.</p>

<h3>Podcasts</h3>
<p>Title, speaker, Bible passage, description, image, publication date and audio file of the episodes. The audio file is cut from the church’s public YouTube video and uploaded to the church’s storage (FTP server). The credentials for this storage are stored encrypted.</p>

<h3>Attendance counter</h3>
<p>Number of attendees per location and service, and remarks. No data about individual attendees is recorded.</p>

<h3>Equipment</h3>
<p>Details of the church’s equipment (name, brand, model, picture, prices, inventory number, assemblies etc.) and uploaded receipts. If a link to a product is entered, the server retrieves that page and the product picture in order to take over the details; no data about you is transmitted in the process.</p>

<h3>Rentals</h3>
<p>If a church rents out equipment, it stores details of its customers (name, contact person, address, email address, phone number, notes), the equipment list with period and prices, and the quotes and invoices created as PDFs. A person’s name, address, email address and phone number can be taken over from the church’s planning tool on request. Once a rental is confirmed, an email with the period, equipment and customer name is sent to the people designated by the church. The church is responsible for this data, including the retention of invoices.</p>

<h3>Defect reports</h3>
<p>Anyone can report a defect through a church’s report page, which is not publicly linked. The details of the device, the description, the name given and – optionally – an email address and phone number for questions, as well as up to three photos, are stored. The report and photos are emailed to the people designated by the church. To protect against abuse, the IP address is briefly counted in memory (at most 10 reports per hour) but not stored.</p>

<h3>Wiki</h3>
<p>Pages a church writes in the wiki, with pictures and attachments. Earlier versions and the name of the person who wrote them are also stored. If the church shares a page publicly, anyone with the link can read the current version including pictures and attachments until the church revokes the link; no data about the reader is stored in the process.</p>

<h3>Passwords</h3>
<p>Credentials a church keeps in the password manager (title, username, address, password, notes). Passwords and notes are stored encrypted. A log records who viewed, created, changed, deleted or exported a password and when.</p>

<h3>Technical data</h3>
<p>When the application is accessed, the web server processes technically necessary information such as the IP address, time, requested address and browser identifier. This information serves operation and security and is deleted by the hosting provider after a short time. There is no advertising, no tracking and no analytics.</p>
<p>In order to show the website in the appropriate language, the server determines the country from the IP address. It uses a list on the server itself for this; the IP address is not passed on, and neither the address nor the country is stored.</p>

<h2 id="google">3. YouTube and Google data</h2>
<p>If a church connects its YouTube channel, kahal.tools receives access to this channel through the YouTube Data API (scope <code>https://www.googleapis.com/auth/youtube</code>). kahal.tools uses this access exclusively to:</p>
<ul>
  <li>create, edit and delete livestreams and assign them to playlists,</li>
  <li>upload thumbnails and create playlists,</li>
  <li>list past livestreams and retrieve their viewer numbers,</li>
  <li>display the channel’s name and picture.</li>
</ul>
<p>The channel ID, channel name, channel picture, access tokens (encrypted) and the livestream details listed above are stored. Data from Google APIs is not sold, not used for advertising, not passed on to third parties (except as necessary for operation, see <a href="#empfaenger">service providers</a>) and not used to train AI models. Humans read this data only if the church expressly requests it (e.g. for support), or if it is necessary for security reasons or required by law.</p>
<p>kahal.tools’ use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
<p>The <a href="https://www.youtube.com/t/terms" rel="noopener">YouTube Terms of Service</a> and the <a href="https://policies.google.com/privacy" rel="noopener">Google Privacy Policy</a> also apply. You can revoke access at any time in kahal.tools under Settings → Livestream → “Disconnect” or in your Google account at <a href="https://myaccount.google.com/permissions" rel="noopener">myaccount.google.com/permissions</a>. When you disconnect, kahal.tools deletes the stored access tokens.</p>

<h2 id="pco">4. Planning Center and ChurchTools</h2>
<p>You sign in through the planning tool your church uses.</p>
<h3>Planning Center</h3>
<p>With Planning Center (Planning Center Online, Inc., USA), kahal.tools receives access to the “People” area (your own person and organization with logo and address, searching for people when inviting, and for rentals also the address and phone number of the selected person) and the “Services” area (plans, teams, order of service). Only data that the signed-in person can access in Planning Center themselves is retrieved. The <a href="https://www.planningcenter.com/privacy" rel="noopener">Planning Center privacy policy</a> also applies. You can revoke access in Planning Center under your account’s authorized apps.</p>
<h3>ChurchTools</h3>
<p>Each church runs ChurchTools at its own address, usually hosted by ChurchTools Innovations GmbH, Germany. When you sign in, kahal.tools receives access to the interface (API) of that ChurchTools with the permissions of the signed-in person. ChurchTools does not allow this access to be limited to individual areas; kahal.tools uses it exclusively to read your own person, the church’s name, time zone and logo, calendars, events with their agenda and services, and people when searching for an invitation or a rental (in the latter case also the address and phone number of the selected person), and changes nothing in ChurchTools. The church is responsible for the data in ChurchTools, and its privacy policy applies. An administrator of the church can end the access by deleting the OAuth client in the ChurchTools system settings.</p>

<h2 id="oeffentlich">5. Public content</h2>
<p>The podcast feed (<code>/feeds/…</code>), the podcast widget for embedding (<code>/embed/…</code>) and the livestreams on YouTube are intentionally public. They contain the information the church has chosen to publish (e.g. title, speaker, description, image). The widget does not set any cookies. The audio file is loaded from the church’s storage; YouTube is only contacted when someone clicks the video link.</p>

<h2 id="cookies">6. Cookies and local storage</h2>
<ul>
  <li><code>kt_session</code>: keeps you signed in (30 days, 1 day in the demo, technically necessary).</li>
  <li><code>kt_operator</code>: keeps the operator signed in to their administration area (12 hours, operator only).</li>
  <li><code>kt_oauth</code>: protects signing in with the planning tool and connecting to YouTube (15 minutes, technically necessary).</li>
  <li><code>kt_lang</code>: remembers the language if you choose one without being signed in (1 year).</li>
</ul>
<p>The public demo contains only made-up data. You don’t need an account for it, and nothing you enter there is saved.</p>
<p>No other data is stored in the browser, and no third-party cookies are set.</p>

<h2 id="empfaenger">7. Service providers and storage location</h2>
<ul>
  <li><b>Infomaniak Network SA</b>, Geneva, Switzerland: hosting of the application and database, compute server for podcast processing, sending of emails. The data is located in data centres in Switzerland.</li>
  <li><b>Planning Center Online, Inc.</b>, USA (churches using Planning Center): sign-in and planning data (see <a href="#pco">section 4</a>).</li>
  <li><b>The church’s ChurchTools</b> (churches using ChurchTools): sign-in and planning data (see <a href="#pco">section 4</a>).</li>
  <li><b>Google LLC / Google Ireland Ltd.</b>: YouTube livestreams and statistics (see <a href="#google">section 3</a>).</li>
  <li><b>The church’s storage</b> (FTP server chosen by the church): storage of the podcast audio files and the feed.</li>
</ul>
<p>With Planning Center and Google, data may be transferred to the USA. These providers rely on recognized safeguards for this (e.g. the Swiss–U.S. or EU–U.S. Data Privacy Framework or standard contractual clauses).</p>

<h2 id="dauer">8. Retention and deletion</h2>
<ul>
  <li>Account and church data is stored for as long as the church uses kahal.tools. If an administrator removes a person, their account is deleted.</li>
  <li>Livestream, podcast, attendance, equipment, rental, wiki and password data (including receipts, defect reports, earlier versions and the log) is kept until the church deletes it. If a church deletes a livestream, it is also deleted on YouTube.</li>
  <li>Access tokens are deleted or become invalid when the connection is removed or access is revoked.</li>
  <li><b>Deleting a church:</b> An administrator can delete the church at any time under Settings → Church. It is locked immediately and can be restored for another ${restoreDays}. After that, all its data is permanently deleted from the server.</li>
  <li><b>Inactive churches:</b> If nobody from the church uses kahal.tools for ${inactiveMonths === 1 ? 'one month' : `${inactiveMonths} months`}, its administrators receive a warning by email. If nobody signs in for ${warnDays} after that, all of the church’s data is permanently deleted from the server.</li>
  <li>Deleted data may remain in the hosting provider’s backups until those backups are overwritten.</li>
  <li>Content on YouTube and in the church’s storage remains there until the church removes it.</li>
</ul>

<h2 id="sicherheit">9. Security</h2>
<p>The connection is encrypted with HTTPS throughout. Access tokens and passwords for third-party services are stored encrypted in the database. Access within a church is governed by roles and permissions; churches only see their own data. In the administration area, the operator sees the churches’ name, status and last use, their users (name, email address, role, last sign-in) and the number of entries, but not their contents.</p>

<h2 id="rechte">10. Your rights</h2>
<p>You can request information about your data as well as its correction, deletion, transfer or the restriction of its processing. To do so, contact ${contact} or an administrator of your church. You also have the right to lodge a complaint with the Swiss Federal Data Protection and Information Commissioner (<a href="https://www.edoeb.admin.ch" rel="noopener">FDPIC</a>) or, in the EU, with the competent supervisory authority.</p>
<p>If this policy is changed, the version published here applies.</p>`;
