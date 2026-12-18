import { useMemo, useState } from 'react';
import { Camera, Clock, EyeOff, Trash2, Upload } from 'lucide-react';
import type { GameSession } from '../core/types/game';
import {
  compressImageFileToDataUrl,
  extractPhotoCaptureMetadata,
  formatCaptureTransparency,
} from '../core/game/photoMetadata';
import { OpenMeteoAdapter } from '../core/adapters/weather/OpenMeteoAdapter';

interface PreparedPhotosPanelProps {
  session: GameSession | null;
  onAddPreparedPhoto: (input: {
    category: string;
    label: string;
    dataUrl: string;
    capturedAt: number;
    captureSource: 'exif' | 'file_mtime' | 'clock';
    weatherNote: string;
  }) => Promise<void>;
  onDeletePreparedPhoto: (photoId: string) => Promise<void>;
}

const PHOTO_CATEGORIES = [
  { id: 'photo_tallest', label: 'Höchstes sichtbares Gebäude' },
  { id: 'photo_station_sign', label: 'Straßen- / Stationsdetail' },
  { id: 'photo_sky_horizon', label: 'Blick gen Himmel / Horizont' },
  { id: 'photo_street_tree', label: 'Nächster Baum / Park' },
  { id: 'photo_custom', label: 'Freies Vorab-Foto' },
];

export function PreparedPhotosPanel({
  session,
  onAddPreparedPhoto,
  onDeletePreparedPhoto,
}: PreparedPhotosPanelProps) {
  const weatherAdapter = useMemo(() => new OpenMeteoAdapter(), []);
  const [category, setCategory] = useState(PHOTO_CATEGORIES[0].id);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return (
      <div className="panel-body">
        <div className="info-banner">
          Bitte zuerst einem Spielraum beitreten, um Vorab-Fotos für Bildfragen anzulegen.
        </div>
      </div>
    );
  }

  const photos = session.myPreparedPhotos ?? [];

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const [meta, dataUrl, weatherSnap] = await Promise.all([
        extractPhotoCaptureMetadata(file),
        compressImageFileToDataUrl(file),
        weatherAdapter.getWeather(session.region.center).catch(() => null),
      ]);

      const weatherNote = weatherSnap
        ? `${weatherSnap.weatherLabel}, ${Math.round(weatherSnap.temperatureC)} °C, ${weatherSnap.isDay ? 'Tageslicht' : 'Dunkelheit'}`
        : 'Wetter beim Upload nicht verfügbar';

      const catTitle =
        PHOTO_CATEGORIES.find((c) => c.id === category)?.label || 'Vorbereitetes Foto';

      await onAddPreparedPhoto({
        category,
        label: label.trim() || catTitle,
        dataUrl,
        capturedAt: meta.capturedAt,
        captureSource: meta.captureSource,
        weatherNote,
      });
      setLabel('');
      e.target.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Foto konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-body">
      <div className="info-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
          <EyeOff size={15} />
          <strong>Privat bis zur Verwendung</strong>
        </div>
        Vorbereitete Bilder bleiben für Sucher unsichtbar. Sobald du ein vorbereitetes Foto als Antwort einsendest, sehen die Sucher automatisch ein deutliches Hinweis-Badge mit exakt wann dieses Bild aufgenommen wurde (inkl. Wetter-/Lichthinweis).
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      <div className="section-box">
        <div className="section-title">
          <Camera size={16} />
          <span>Neues Bild für spätere Antwort vorbereiten</span>
        </div>

        <div className="field-grid">
          <div className="field">
            <label htmlFor="prep-cat">Bildfrage-Kategorie</label>
            <select
              id="prep-cat"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {PHOTO_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="prep-label">Notiz / Motiv (optional)</label>
            <input
              id="prep-label"
              className="input"
              placeholder="Z. B. Turm Richtung Norden"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <label className="btn btn-primary btn-sm" style={{ cursor: busy ? 'wait' : 'pointer' }}>
            <Camera size={15} />
            <span>{busy ? 'Verarbeite...' : 'Foto aufnehmen'}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              disabled={busy}
              onChange={handleFileSelected}
            />
          </label>
          <label className="btn btn-secondary btn-sm" style={{ cursor: busy ? 'wait' : 'pointer' }}>
            <Upload size={15} />
            <span>Aus Galerie wählen</span>
            <input
              type="file"
              accept="image/*"
              hidden
              disabled={busy}
              onChange={handleFileSelected}
            />
          </label>
        </div>
      </div>

      <div className="section-box">
        <div className="section-title">
          <span>Meine vorbereiteten Fotos ({photos.length})</span>
        </div>

        {photos.length === 0 ? (
          <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Noch keine Vorab-Fotos hinterlegt. Nimm vorab Bilder an deinem Versteck auf, um später keine Wege doppelt laufen zu müssen.
          </span>
        ) : (
          <div className="photo-grid">
            {photos.map((photo) => {
              const meta = formatCaptureTransparency(photo.capturedAt);
              return (
                <div key={photo.id} className="prepared-photo-card">
                  <img src={photo.dataUrl} alt={photo.label} className="prepared-thumb" />
                  <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <strong style={{ fontSize: '0.84rem' }}>{photo.label}</strong>
                    <div className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} />
                      <span>{meta.clockText} ({meta.ageText})</span>
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      {photo.weatherNote} · Quelle: {photo.captureSource.toUpperCase()}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                      <span className={`role-badge ${photo.usedInQuestionId ? 'seeker' : 'hider'}`}>
                        {photo.usedInQuestionId ? 'Bereits gesendet' : 'Einsatzbereit'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onDeletePreparedPhoto(photo.id)}
                        title="Vorbereitetes Foto löschen"
                      >
                        <Trash2 size={13} color="#e63946" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
