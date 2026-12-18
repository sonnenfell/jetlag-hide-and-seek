# Jet Lag — Hide & Seek Companion WebApp (`v1.0.0`)

Eine erweiterbare, **FOSS-first** WebApp für **Jet Lag: Hide & Seek**, entwickelt mit konsistentem **Adapter-Pattern** und einem **einheitlichen Plugin-Kernel** für eingebaute Regelsets und Community-Extensions.

## Funktionsübersicht

- **Sessions / Räume & Einladungs-Codes (`v0.1.0`)**
  - Host erstellt Spielräume mit feinjustierbaren Parametern (Regelset, Patches, Overlay-Modus, Draft-Budget, Fahrplan-Reichweite).
  - Mitspieler treten vor Spielstart per **6-stelligem Code** oder **Einladungslink (`?join=CODE`)** bei und wählen ihre Rolle (`Verstecker`, `Sucher`, `Zuschauer`).
  - **Live-Synchronisation** per Server-Sent Events (SSE) und rollenbasierte Privatsphäre (Sucher sehen niemals fremde Kartenhände oder unbenutzte Vorab-Fotos).
- **Regions-Skalierung & Startpunkt-Vorschlag (`v0.1.0`, `v0.4.0`)**
  - Vorkonfigurierte Regionen (Berlin, München, Hamburg, Rhein-Ruhr/NRW, Deutschland, Schweiz, Wien, Tokio, New York) sowie freie Ortssuche per OSM Nominatim.
  - Automatische Skalierung von Versteckzeit, Endspiel-Radius, Radar-Stufen, Thermometer-Distanzen und Tentacles-Parametern inkl. automatischem Startbahnhof-Vorschlag (OpenStreetMap Overpass).
- **Regelsets & modulare Balance-Patches (`v0.1.0`)**
  - **Hide & Seek Classic** & **Hide & Seek Expert** über denselben Plugin-Kernel wie User-Extensions.
  - Konfigurierbare **Patches** (u. a. *Stärkere Vetos* mit Kategorie-Sperre & Bonuskarte, *Schnelleres Verstecken*, *Verstärkte Flüche*, *Nur Schienenverkehr*, *Ohne Fotofragen*, *Automatisches Kartenoverlay*, *High-Stakes Deck*).
- **Dual-Map-Integration & Wetterkarten (`v0.2.0`)**
  - Schnelles Umschalten zwischen **OpenStreetMap / Leaflet** (Standard, Carto Voyager, OpenRailwayMap ÖPNV-Schienennetz, OpenTopoMap) und **Google Maps** (`@vis.gl/react-google-maps` Roadmap & Satellit).
  - Live-Wetter-HUD (**Open-Meteo**) und zuschaltbares Live-Regenradar (**RainViewer**) auf beiden Karten-Providern.
- **Jet-Lag-Spielfeld-Overlay (`v0.2.0`)**
  - Automatische (bei beantworteten Fragen) oder manuelle Zeichnung von **Radar** (Ja/Nein), **Thermometer** (exakte Mittelsenkrechte/Halbebene via `@turf/turf`), **Tentacles** (Voronoi-Zellen), freien Polygonen und Hinweis-Pins mit diagonaler Schraffur und Live-Anzeige *„Suchgebiet übrig (km²) / Ausgeschlossen (%)“*.
- **Kartendeck, Hand & Optionaler Draft-Modus (`v0.3.0`)**
  - Komplette Kartenmechanik (*Ziehe N, behalte M*, Zeitboni, Powerups inkl. Veto/Randomize/Duplizieren/Abwerfen&Ziehen/Handlimit+1 und aktive Flüche mit Restlaufzeit).
  - Optionaler **Draft-Modus**: Verstecker stellen innerhalb der im Raum festgelegten **Maximal-Deckstärke** ihr eigenes Deck zusammen.
- **Vorbereitete Foto-Antworten mit Transparenz (`v0.3.0`)**
  - Verstecker können Bilder vorab aufnehmen/hochladen; Client-EXIF-Parser liest `DateTimeOriginal` aus und speichert einen Wetter-/Tageslicht-Snapshot.
  - Wird ein vorbereitetes Foto als Antwort gesendet, sehen Sucher ein deutliches Transparenz-Badge mit Aufnahmezeit, Alter bei Einsendung und damaligen Wetterbedingungen.
- **Live-Fahrplan & Theoretische Maximal-Reichweite (`v0.4.0`)**
  - Haltestellensuche & Live-Abfahrtstafeln über FOSS `v6.db.transport.rest` (mit weltweitem OpenStreetMap-Overpass-Fallback).
  - Optionale Berechnung der theoretisch maximal abgedeckten Fläche (**Isochrone** über `@turf/turf`, respektiert Raum-Sperren und Patches wie *Nur Schienenverkehr*).
- **User Plugin Studio (`v0.4.0`)**
  - Browser-Editor mit Live-Zod-Validierung, Vorlagen (Patch, Regelset+Karten, Karten-Layer), JSON-Import/Export und sofortiger Raum-Synchronisation.

---

## Architektur & Adapter-Pattern

```
┌──────────────────────────────────────────────────────────┐
│                 React UI + PluginKernel                  │
├──────────────┬──────────────┬──────────────┬─────────────┤
│ IMapProvider │  IGeometry   │   IWeather   │  ITransit   │
│  - Leaflet   │  - Turf.js   │ - OpenMeteo  │ - Transport │
│  - GoogleMaps│              │ - RainViewer │   & Overpass│
└──────┬───────┴──────┬───────┴──────┬───────┴──────┬──────┘
       └──────────────┴──────────────┴──────────────┘
                             │
                Express ESM Backend (server.js)
        + FileJsonSessionRepository (JSON + Live SSE)
```

---

## Schnellstart (Lokal)

```bash
bun install        # oder npm install
bun run typecheck
bun run test       # 21 Tests in 9 Testdateien
bun run build
bun run start      # Startet Server auf http://localhost:8080
```

Für Entwicklung mit Vite Hot-Reload:
```bash
bun run server     # Backend & Proxies auf Port 3001
bun run dev        # Vite Dev-Server auf Port 5173
```

### Optionale Google Maps Konfiguration

Die App ist **komplett ohne API-Key** über den FOSS-Stack (OpenStreetMap, Turf.js, Open-Meteo, RainViewer, Nominatim, transport.rest/Overpass) spielbar.
Um zusätzlich Google Maps & Google Places/Routes zu aktivieren, `.env.example` nach `.env` kopieren und die eigenen Keys eintragen:

```bash
VITE_GOOGLE_MAPS_API_KEY=...
VITE_GOOGLE_MAPS_MAP_ID=DEMO_MAP_ID
GOOGLE_MAPS_API_KEY=...
```

---

## Release-Verlauf

- **`v0.1.0`** — Fundament, `PluginKernel`, Core-Regelsets & Patches, `TurfGeometryAdapter`, Regions-Skalierung & Lobby
- **`v0.2.0`** — Dual-Map (`LeafletOsmAdapter` + `GoogleMapsAdapter`), Open-Meteo/RainViewer Wetter & Spielfeld-Overlay
- **`v0.3.0`** — Kartendeck, Draft-Modus, Fragen-Workflow, *Stärkere Vetos* & vorbereitete Foto-Antworten mit EXIF-Zeitstempel
- **`v0.4.0`** — Live-Fahrplan, Maximal-Reichweiten-Isochrone & User Plugin Studio
- **`v1.0.0`** — End-to-End-Verifikation, UI-Prüfung & finaler Release

Siehe [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) für Details zum Plugin-Schema und den Adaptern.
