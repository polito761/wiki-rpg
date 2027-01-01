# WikiQuest RPG: Qualitätssicherungs-Regeln

Diese Regeln gelten für alle Änderungen an der Fragen-Generierung, der Maskierung und dem Quiz-UI in `wiki_rpg.html` (im Repository `polito761/wiki-rpg`: `index.html`).

## Verbindlicher QA-Check

Vor jedem Commit oder Push muss das automatisierte Prüfskript laufen und mit **Exit-Code 0 (0 Verstöße)** enden:

```bash
node scripts/validate-questions.mjs
```

Das Skript lädt 60 echte deutsche Wikipedia-Artikel live über die MediaWiki-API, schickt sie durch den echten Fragen-Generator und bricht mit **Exit-Code 1** ab, sobald auch nur ein einziger Verstoß auftritt.

## Geprüfte Qualitätsregeln

1. **Kein Self-Leak (`SELF_LEAK`)**
   - Bei „Wer bin ich?“ (`who`), wahren Aussagen in „Gehört diese Aussage zu…“ (`tf`) und der richtigen Antwort in Fakten-Checks (`fact`) dürfen weder der Artikeltitel noch signifikante Teilwörter (> 3 Buchstaben) unzensiert im Text stehen.
   - Das gilt auch für Marken-/Bestandteilwörter wie `Google` bei `Google Gemini` (`getMaskTokens()`).

2. **Kein Synonym-Leak (`SYNONYM_LEAK`)**
   - Direkt nach einer Lücke (`___`, `________`, `???`) dürfen keine Klammerausdrücke mit Synonymen, Alternativnamen, Übersetzungen oder Lautschrift stehen (z. B. `(Synonym: ...)`, `(engl. ...)`, `(IPA: ...)`, `(auch ...)`, `(früher ...)`, `(Aussprache: ...)`).
   - Relevante Klammerausdrücke am Satzanfang und im Satz werden über `stripSynonymAndMetaParens()` entfernt; reine Jahreszahlen wie `(2024)` bleiben erhalten.

3. **Keine kontextlosen Sätze (`CONTEXTLESS_STARTER`)**
   - Aussagen dürfen nicht mit Bezugswörtern oder Konnektoren beginnen (z. B. `Ebenfalls`, `Zudem`, `Darüber hinaus`, `Außerdem`, `Dieser`, `Diese`, `Dieses`, `Er`, `Sie`, `Es`).

4. **Keine Roboter-Templates (`ROBOT_TEMPLATE`)**
   - Generierte Texte dürfen nicht `Dieses Thema ist` enthalten. Stattdessen wird sauber mit `___` bzw. `???` maskiert und der vorhergehende Artikel angepasst.

5. **Keine Duplikat-Optionen (`DUPLICATE_OPTIONS`)**
   - Zwei Antwortoptionen in derselben Frage dürfen nicht identisch sein oder denselben Hauptbegriff meinen (z. B. nicht gleichzeitig `Google Gemini` und `Gemini (Sprachmodell)`).

## Boss- & UI-Regeln

- **Boss-Sperre:** Solange `state.bossHp > 0` ist, bleibt der Boss an seinem eigenen Wikipedia-Artikel gebunden. Bei leerer Fragen-Queue wird zuerst der vollständige Artikel (`exintro: 0`) desselben Bosses nachgeladen.
- **Feedback & Lade-Status:** `showLog()` / `hideLog()` verwenden, damit Lade-Meldungen beim Rendern der Frage verschwinden und altes Feedback beim Fragenwechsel sofort zurückgesetzt wird.
- **Mobile-Layout:** Der Container muss unten genug `padding-bottom` haben, damit der Sticky-Button `Nächste Frage →` keine Erklärungsbox oder Antwortkarte überdeckt.

## Repository-Hinweis

- Aktives Repository (mit Vercel verbunden): `polito761/wiki-rpg` (Startdatei `index.html`)
- Archiviertes Repo: `polito761/-WikiQuest-RPG.-` (nicht mehr verwenden)
