# Abrechnung Vitroler

Kondominiums-Abrechnung für **Fernwärme**, **Wasser/Abwasser** und **Strom** mit Aufteilung auf EG, 1. OG und 2. OG.

## Funktionen

- Rechnungen erfassen (Datum, Bezugszeitraum, Betrag, optional Datei-Upload)
- Zwei Methoden **pro Scope** (in der Add-on-Konfiguration):
  - **Verbrauchsbasiert** — Fernwärme nach Excel-Logik (WMZ/WW); Wasser und Strom proportional nach Wohnungszählern
  - **Fixe Prozente** — z. B. EG 50 %, 1. OG 25 %, 2. OG 25 %
- Zählerstände aus Home-Assistant-Sensoren oder Helfer-Variablen (`input_number`) über die History-API
- Fehlende Stände: Dialog zur manuellen Eingabe, optional interpolierte Vorschläge

## Installation

### Als Git-Repository (empfohlen)

1. **Einstellungen → Add-ons → Add-on-Store → ⋮ → Repositories**
2. `https://github.com/heilmorgel/Abrechnung-Vitroler` hinzufügen
3. Add-on **Abrechnung Vitroler** installieren und starten
4. Sidebar / „OPEN WEB UI“ (Ingress)

Das Docker-Image baut Backend und Frontend direkt aus diesem Ordner — kein manueller Prepare-Schritt nötig.

### Lokales Add-on

Den Ordner `addon` nach `/addons/abrechnung_vitroler` kopieren, lokale Add-ons neu laden, installieren.

## Konfiguration

### 1. Add-on-Konfiguration (Home Assistant)

Unter **Einstellungen → Add-ons → Abrechnung Vitroler → Konfiguration**:

- Pro Scope **Methode** (`verbrauch` / `fix_prozent`) und Prozentanteile EG / 1. OG / 2. OG
- Option **WW 1. OG als Rest** (Gesamt − EG − 2. OG)

Nach Änderungen Add-on neu starten. Die Prozentanteile eines Scopes müssen zusammen 100 ergeben.

### 2. Zähler in der App

In der Ingress-Oberfläche unter **Zähler**:

1. Entity-Felder ausfüllen (Suche nach Sensor / `input_number` oder manuelle Entity-ID)
2. Speichern

Beispiele:

- `sensor.wmz_eg`, `sensor.wmz_1og`, `sensor.wmz_2og`, `sensor.wmz_gesamt`
- `sensor.ww_eg`, `sensor.ww_2og`, `sensor.ww_gesamt` (1. OG optional bei Restregel)
- Wasser: `sensor.wasser_eg` / `_1og` / `_2og`
- Strom: `sensor.strom_eg` / `_1og` / `_2og`

## Fernwärme-Logik (Kurz)

1. Verbrauch = Stand(Periodenende) − Stand(Periodenanfang)
2. Wärme Heizung = WMZ EG + 1OG + 2OG; Wärme WW = WMZ Gesamt − Heizung
3. WW 1OG = WW Gesamt − EG − 2OG (Standard, abschaltbar)
4. Rechnungsbetrag nach kWh-Anteilen HZ/WW, dann HZ nach WMZ-Wohnung, WW nach m³

## Datenschutz

Rechnungsdateien und die SQLite-Datenbank liegen unter `/data` im Add-on (persistent).
