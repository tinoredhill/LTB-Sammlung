# Meine LTB-Sammlung

Private PWA für eine Sammlung Lustiger Taschenbücher. Daten bleiben nur auf dem Gerät (IndexedDB), es gibt kein Login und keine Cloud.

## Installieren auf dem iPhone

1. Die Seite in Safari öffnen: `https://tinoredhill.github.io/LTB-Sammlung/`
2. Teilen → «Zum Home-Bildschirm».

Die Sicherung enthält alle Felder der Detailseite (Zustand, Notiz, Kaufdatum, Preis, Ort, Anzahl, Bewertung, eigenes Foto). Sicherungen aus älteren Versionen lassen sich weiter importieren.

Wichtig: Ein neu zum Home-Bildschirm hinzugefügtes Symbol hat einen leeren Speicher. Deshalb regelmässig über «Sicherung» eine JSON-Datei exportieren und sicher aufbewahren.

## Katalogdaten

The data presented here is based on information from the freely available Inducks database.
Quelle: [inducks.org](https://inducks.org/), Lizenz: [Inducks Licence Version 4E](https://inducks.org/inducks/COPYING).

Wenn diese App (oder der mitgelieferte Index) öffentlich genutzt wird, gilt auch der Share-alike-Teil der Lizenz für die aus Inducks abgeleiteten Katalogdaten.

Die Inhaltsangaben der Detailseite (Geschichten je Band, `data/inhalt/*.json`, je 50 Bände einer Reihe) stammen ebenfalls aus dem Inducks-ISV-Dump (Tabellen `inducks_entry`, `inducks_storyversion`, `inducks_story`) und stehen unter derselben Lizenz. Sie werden erst beim Öffnen eines Bandes geladen und danach offline aus dem Cache gezeigt. Wo Inducks nichts hat, zeigt die App «keine Angaben».

Cover-Bilder werden zur Laufzeit über den Inducks-Bilddienst (`hr.php`) angezeigt. Sie sind Eigentum von Disney und nicht Teil von Inducks. Die App verteilt die Bilder nicht mit.

## Schriften

Barlow, SIL Open Font License 1.1, liegen lokal im Ordner `fonts/`.

## Kopfgrafik und Kopffigur

Die Kopfgrafik (`img/kopf.svg`: Banner mit Schrift, Strahlen, Sterne, Rasterpunkte, Tintenkante) ist aus dem Musterbild nachgezeichnet (potrace, Skript `tests/kopf_nachzeichnen.py` in der Werkstatt).


Die Entenfigur im Kopf (`img/kopffigur-2x.webp`, `img/kopffigur-3x.webp`) ist eine freigestellte Vorlage, die an eine Disney-Figur angelehnt ist. Der Betreiber trägt dafür selbst die Verantwortung (öffentliche Seite, Urheberrecht).
