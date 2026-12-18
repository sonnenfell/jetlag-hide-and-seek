# Implementationsplan: Jet Lag — Hide & Seek Companion WebApp

> **Architektur-Leitsatz:** FOSS-first, konsequent über das Adapter-Pattern entkoppelt und durchgängig über ein einheitliches Plugin-System (`PluginKernel`) erweiterbar.

---

## 1. Kernarchitektur & Adapter-Pattern

Alle komplexen externen Fähigkeiten sind hinter schlanken TypeScript- bzw. Server-Interfaces gekapselt und in einer zentralen `AdapterRegistry` registriert:

| Adapter-Interface | Standard-Implementierung (FOSS / Open Data) | Optionale Erweiterung / Austauschbarkeit |
| :--- | :--- | :--- |
| `IMapProviderAdapter` | `LeafletOsmAdapter` (`leaflet`, OSM Standard, Carto Voyager, OpenRailwayMap, OpenTopoMap, SVG-Schraffuren) | `GoogleMapsAdapter` (`@vis.gl/react-google-maps`, `<APIProvider>`, `<AdvancedMarker>`, `ImageMapType` Radar) |
| `IGeometryAdapter` | `TurfGeometryAdapter` (`@turf/turf` — Kreise, Halbebenen/Thermometer, Voronoi/Tentacles, Flächen-Diff, Isochronen) | Austauschbar durch beliebige Geo-Engine (z. B. GEOS/PostGIS) |
| `IWeatherAdapter` | `OpenMeteoRainViewerAdapter` (Open-Meteo Vorhersage + RainViewer Live-Radar über `/api/weather`) | Austauschbar durch eigene Wetterdienste |
| `ITransitAdapter` | `TransportRestOverpassAdapter` (`v6.db.transport.rest` + OpenStreetMap Overpass API über `/api/transit/*`) | Google Routes API (`TRANSIT` via `/api/routes`) |
| `IGeocodingAdapter` | `NominatimGeocodingAdapter` (OSM Nominatim über `/api/geocode?provider=osm`) | Google Geocoding v4 & Places (New) über Server-Proxy |
| `ISessionRepositoryAdapter` | `RestSseSessionAdapter` (Frontend) + `FileJsonSessionRepository` (Backend JSON-Store + SSE) | `InMemorySessionRepository` (Tests), Firestore / PostgreSQL Adapter |

---

## 2. Einheitliches Plugin-System (`PluginKernel`)

Sowohl eingebaute Kerninhalte als auch **User Extensions (Plugins)** verwenden dasselbe Zod-validierte `PluginManifest`-Schema:

* **`rulesets`**: Spielregeln (Versteck-Multiplikator, Handlimit, erlaubte Verkehrsmittel, Fragekosten & Zeitstrafen, Endspiel-Zonen).
* **`patches`**: Regel-Modifikatoren mit gezielten Balance-Eingriffen (z. B. *Stärkere Vetos*, *Schnelleres Verstecken*, *Verstärkte Flüche*, *Nur Schienenverkehr*, *Automatisches Kartenoverlay*, *Ohne Fotofragen*).
* **`cards`**: Spielkarten (Zeitboni, Powerups, Flüche) inkl. `powerCost` für den optionalen **Draft-Modus**.
* **`questionTypes`**: Fragekategorien & Vorlagen (Radar, Thermometer, Tentacles, Matching, Measuring, Foto + Custom-Fragen).
* **`mapLayers`**: Zusätzliche XYZ-Kartenlayer (FOSS/OpenData oder eigene Tile-Server).
* **`regions`**: Vorgefertigte Spielregionen mit automatischer Skalen-Berechnung.

---

## 3. Meilensteine & Versionierung

| Version | Meilenstein | Kernfunktionen |
| :--- | :--- | :--- |
| **`v0.1.0`** | Fundament, Plugin-Kernel & Lobby | Projektstruktur, `PluginKernel` + Core-Plugins (*Classic*, *Expert*, Patches), `TurfGeometryAdapter`, automatische Regions-Skalierung & Startpunkt-Vorschlag, Sessions/Räume mit Code & Echtzeit-SSE, rollengetrennte Privatsphäre |
| **`v0.2.0`** | Dual-Map, Wetter & Spielfeld-Overlay | OSM/Leaflet + Google Maps Adapter mit Toggles, Open-Meteo Wetter + RainViewer Regenradar, automatische & manuelle Jet-Lag-Overlays (Radar, Thermometer-Halbebene, Voronoi, freie Formen), Live-Restflächen-Anzeige |
| **`v0.3.0`** | Kartendeck, Draft-Modus & Vorab-Fotos | Kartenhand, *Ziehe N behalte M*, Flüche & Zeitboni, optionaler Draft-Modus mit Stärkebudget, Fragen-Workflow + **Vorbereitete Foto-Antworten** inkl. EXIF-/Aufnahmezeitpunkt & Sucher-Transparenz-Badge |
| **`v0.4.0`** | Fahrplan, Maximal-Reichweite & Plugin Studio | Live-Abfahrten (`v6.db.transport.rest` + Overpass), schaltbare **Maximal-Reichweiten-Isochrone**, interaktives **User Plugin Studio** (JSON-Editor, Live-Validierung, Vorlagen, Import/Export) |
| **`v1.0.0`** | Integration, UI-Check & Release | End-to-End-Verifikation, Browser-UI-Check, vollständige Dokumentation & finaler Release |
