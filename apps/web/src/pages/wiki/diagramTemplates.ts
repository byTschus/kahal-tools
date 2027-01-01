import { getLanguage, tr } from '../../lib/i18n';

/** Codeblöcke mit dieser Sprache werden als Diagramm gezeichnet (```mermaid) */
export const DIAGRAM_LANGUAGE = 'mermaid';

/** Ganze Beispiele statt einzelner Texte: pro Sprache eines */
const inLanguage = (de: string, en: string) => (getLanguage() === 'en' ? en : de);

export const DIAGRAM_TEMPLATES = [
  {
    name: tr('Netzwerk oder Signalweg'),
    code: inLanguage(
      `flowchart LR
  R["Router<br/>Videotechnik"] ---|10.0.1.x| S["8-Port Switch<br/>Rack"]
  S --- K1["Kamera 1<br/>.201"]
  S --- K2["Kamera 2<br/>.202"]
  S --- V
  subgraph Videorack
    V["5-Port Switch"] --- M["Videomischer<br/>.220"]
    V --- A["Recorder<br/>.222"]
  end
  S -.- W["Funkstrecke<br/>Bühne"]`,
      `flowchart LR
  R["Router<br/>Video tech"] ---|10.0.1.x| S["8-port switch<br/>Rack"]
  S --- K1["Camera 1<br/>.201"]
  S --- K2["Camera 2<br/>.202"]
  S --- V
  subgraph Video rack
    V["5-port switch"] --- M["Video mixer<br/>.220"]
    V --- A["Recorder<br/>.222"]
  end
  S -.- W["Wireless link<br/>Stage"]`,
    ),
  },
  {
    name: tr('Ablauf mit Entscheidung'),
    code: inLanguage(
      `flowchart TD
  A[Mischpult einschalten] --> B{Ton vorhanden?}
  B -->|Ja| C[Soundcheck]
  B -->|Nein| D[Stagebox prüfen]
  D --> B
  C --> E([Bereit])`,
      `flowchart TD
  A[Switch on mixing console] --> B{Is there sound?}
  B -->|Yes| C[Sound check]
  B -->|No| D[Check stagebox]
  D --> B
  C --> E([Ready])`,
    ),
  },
  {
    name: tr('Zeitplan'),
    code: inLanguage(
      `gantt
  title Sonntag
  dateFormat HH:mm
  axisFormat %H:%M
  section Technik
  Aufbau        :08:00, 60m
  Soundcheck    :09:00, 45m
  section Gottesdienst
  Livestream    :09:55, 80m
  Gottesdienst  :10:00, 75m`,
      `gantt
  title Sunday
  dateFormat HH:mm
  axisFormat %H:%M
  section Tech
  Setup         :08:00, 60m
  Sound check   :09:00, 45m
  section Service
  Livestream    :09:55, 80m
  Service       :10:00, 75m`,
    ),
  },
];
