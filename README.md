# Jet Lag — Hide & Seek Companion WebApp

Eine erweiterbare, FOSS-first WebApp für **Jet Lag: The Game — Hide & Seek** (inspiriert von *Jet Lag: The Game*), mit Live-Kartenoverlay, Dual-Map-Integration (OpenStreetMap + optional Google Maps), Wetter- & Regenradar, Live-Fahrplan inkl. optionaler Maximal-Reichweiten-Berechnung, Kartendeck mit optionalem Draft-Modus, vorbereiteten Foto-Antworten mit Zeitstempel-Transparenz und einem einheitlichen Plugin-System.

## Features (geplant & schrittweise nach Version veröffentlicht)

- **Sessions / Räume & Einladungs-Codes (`v0.1.0`)**: Host erstellt Räume mit feinjustierbaren Parametern; Mitspieler treten per 6-stelligem Code oder Einladungslink vor Spielstart bei. Live-Sync per Server-Sent Events (SSE) und rollenbasierter Privatsphäre (Sucher sehen keine geheimen Verstecker-Karten oder unbenutzten Vorab-Fotos).
- **Regions-Skalierung & Startpunkt-Vorschlag (`v0.1.0` / `v0.2.0`)**: Automatische Anpassung von Versteckzeit, Endspiel-Radius, Radar-Radien und Thermometer-Distanzen anhand der gewählten Region + Vorschlag für einen zentralen Startbahnhof.
- **Regelsets & Balance-Patches (`v0.1.0`)**: *Hide & Seek Classic*, *Hide & Seek Expert* sowie zuschaltbare Patches (z. B. *Stärkere Vetos*, *Schnelleres Verstecken*, *Verstärkte Flüche*, *Nur Schienenverkehr*, *Automatisches Kartenoverlay*).
- **Dual-Map & Wetterkarten (`v0.2.0`)**: Nahtloses Umschalten zwischen **OpenStreetMap / Leaflet** (Standard, Carto Voyager, OpenRailwayMap ÖPNV, OpenTopoMap) und **Google Maps** (`@vis.gl/react-google-maps`) sowie RainViewer Live-Regenradar & Open-Meteo Wetter-HUD.
- **Jet-Lag-Spielfeld-Overlay (`v0.2.0`)**: Automatische oder manuelle Eliminierungszonen (Radar, Thermometer-Mittelsenkrechte, Tentacles-Voronoi, freie Polygone/Kreise/Pins) mit diagonaler Schraffur und Live-Telemetrie der verbleibenden Suchfläche.
- **Kartendeck, Hand & Draft-Modus (`v0.3.0`)**: *Ziehe N, behalte M*, Zeitboni, Powerups, Flüche und ein optionaler **Draft-Modus**, in dem Verstecker innerhalb eines konfigurierbaren Stärkebudgets ein eigenes Deck zusammenstellen.
- **Vorbereitete Foto-Antworten (`v0.3.0`)**: Verstecker können Bilder im Voraus aufnehmen und später einsenden — Sucher sehen automatisch einen deutlichen Hinweis, dass ein vorbereitetes Foto verwendet wurde, samt exaktem Aufnahmezeitpunkt und damaligen Wetter-/Lichtdaten.
- **Live-Fahrplan & Maximal-Reichweite (`v0.4.0`)**: Abfahrtstafeln (FOSS `v6.db.transport.rest` + Overpass) und optionale Berechnung der theoretisch maximal erreichbaren Fläche (Isochrone) unter Berücksichtigung erlaubter Verkehrsmittel.
- **Einheitliches Plugin-System (`v0.1.0` & `v0.4.0`)**: Core-Regelsets, Patches, Karten, Fragetypen und Map-Layer laufen über denselben Zod-validierten `PluginKernel` wie User-Extensions.

## Lokaler Start

```bash
bun install        # oder npm install
bun run build
bun run start      # Startet Express-Server auf http://localhost:8080
```

Für Entwicklung mit Vite Hot-Reload:
```bash
# Terminal 1: Backend + SSE + Proxies auf Port 3001
bun run server
# Terminal 2: Vite Dev-Server
bun run dev
```

### Optionale Google-Maps-Aktivierung

Die App funktioniert standardmäßig komplett kostenfrei mit **OpenStreetMap / Leaflet**, **Open-Meteo**, **RainViewer**, **Nominatim** und **v6.db.transport.rest**.
Wer zusätzlich **Google Maps** im Map-Toggle aktivieren möchte, kopiert `.env.example` nach `.env` und hinterlegt:
- `VITE_GOOGLE_MAPS_API_KEY` (Browser-Client-Key mit HTTP-Referrer-Restriktion)
- `VITE_GOOGLE_MAPS_MAP_ID` (z. B. `DEMO_MAP_ID` oder eigene Cloud Map ID)
- `GOOGLE_MAPS_API_KEY` (Server-Key für `/api/geocode`, `/api/places/*`, `/api/routes`)

## Lizenz & Architektur

Siehe [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) für die vollständige Adapter- und Plugin-Dokumentation.
