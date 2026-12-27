# Hanna Haus Renovieren – Website

Quelle und fertige Seiten von www.hanna-haus-renovieren.de.

| Ordner | Inhalt |
|---|---|
| `quelle/` | Hier wird geändert: Entwurf, Texte, Stile, Skripte, Rechtstexte, PHP |
| `website/` | Fertige Website, von `bau.py` erzeugt. Nicht von Hand ändern |
| `tests/` | Prüfungen |
| `werkzeuge/` | Veröffentlichen auf dem Server |

## Bauen

```
cd quelle && python3 bau.py
```

Der Ordner `website/` wird dabei jedes Mal neu geschrieben. Nach Änderungen an CSS oder JavaScript die Versionsnummer `V` in `bau.py` erhöhen, sonst zeigen Browser die alte Datei.

## Prüfen

```
python3 tests/pruefe_seiten.py website
node tests/pruefe_browser.js
CHROME=/pfad/zu/chrome node tests/lokaltest.js website neu php <Arbeitsordner> <Teil 1 bis 9>
```

`lokaltest.js` prüft Formular, E-Mail, Speicherung, Einwilligung und Zählung gegen einen Test-Mailserver. Es geht nichts nach außen. Teil 8 braucht Kopien der echten Google- und Meta-Skripte in `tests/Echte_Skripte`; sie sind nicht Teil dieses Repositorys.

## Veröffentlichen

Zuerst den Stand auf dem Server sichern. Dann den Inhalt von `website/` hochladen; HTML und PHP immer zusammen.

Das macht `werkzeuge/veroeffentlichen.sh` auf dem Server, über einen vorübergehenden Cron-Job bei Hostinger: zuerst `sichern`, dann `hoch <Commit>`. `zurueck` spielt die letzte Sicherung ein. Den Cron-Job danach löschen.

Diese Dateien gibt es nur auf dem Server. Nicht löschen, nicht überschreiben, nie hier einchecken:

- `mail-config.php` und `renotrack-config.php` (Zugangsdaten)
- `alarm-config.php` (Empfänger der Warnungen, Vorlage: `quelle/alarm-config.beispiel.php`; ohne sie gehen Warnungen an info@)
- `anfragen-speicher/` (Kundenanfragen)
- `googlea6079b7788d19939.html` (Google-Bestätigung)
- `img/` (alte Bilder, von außen verlinkt)

Danach prüfen: jede alte Adresse öffnet sich, eine unbekannte Adresse zeigt `404.html` mit Status 404, eine Testanfrage kommt per E-Mail und in RenoTrack an.

## Von Hand aktuell halten

- Sterne, Anzahl und Stand der Google-Bewertungen in `quelle/entwurf/index.html`
- `https://www.hanna-haus-renovieren.de/bewertung.html` nach jedem Auftrag an den Kunden schicken, an alle gleich und ohne Gegenleistung
