/** Codeblöcke mit dieser Sprache werden als Diagramm gezeichnet (```mermaid) */
export const DIAGRAM_LANGUAGE = 'mermaid';

export const DIAGRAM_TEMPLATES = [
  {
    name: 'Netzwerk oder Signalweg',
    code: `flowchart LR
  R["Router<br/>Videotechnik"] ---|10.0.1.x| S["8-Port Switch<br/>Rack"]
  S --- K1["Kamera 1<br/>.201"]
  S --- K2["Kamera 2<br/>.202"]
  S --- V
  subgraph Videorack
    V["5-Port Switch"] --- M["Videomischer<br/>.220"]
    V --- A["Recorder<br/>.222"]
  end
  S -.- W["Funkstrecke<br/>Bühne"]`,
  },
  {
    name: 'Ablauf mit Entscheidung',
    code: `flowchart TD
  A[Mischpult einschalten] --> B{Ton vorhanden?}
  B -->|Ja| C[Soundcheck]
  B -->|Nein| D[Stagebox prüfen]
  D --> B
  C --> E([Bereit])`,
  },
  {
    name: 'Zeitplan',
    code: `gantt
  title Sonntag
  dateFormat HH:mm
  axisFormat %H:%M
  section Technik
  Aufbau        :08:00, 60m
  Soundcheck    :09:00, 45m
  section Gottesdienst
  Livestream    :09:55, 80m
  Gottesdienst  :10:00, 75m`,
  },
];
