import type {
  CreateSessionInput,
  ISessionRepositoryAdapter,
  JoinSessionInput,
  SessionJoinCredentials,
} from '../types';
import type { GameSession, PlayerRole } from '../../types/game';
import type { PluginManifest, StoredPluginRecord } from '../../plugins/schema';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Serverfehler (${res.status})`);
  }
  return data as T;
}

export class RestSseSessionAdapter implements ISessionRepositoryAdapter {
  readonly id = 'rest-sse-session-adapter';

  private authHeaders(playerToken?: string): HeadersInit {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (playerToken) headers['X-Player-Token'] = playerToken;
    return headers;
  }

  async createSession(
    input: CreateSessionInput
  ): Promise<{ session: GameSession; credentials: SessionJoinCredentials }> {
    return apiJson('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  }

  async joinSession(
    input: JoinSessionInput
  ): Promise<{ session: GameSession; credentials: SessionJoinCredentials }> {
    return apiJson('/api/sessions/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  }

  async getSession(sessionId: string, playerToken?: string): Promise<GameSession> {
    return apiJson(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      headers: playerToken ? { 'X-Player-Token': playerToken } : undefined,
    });
  }

  async updateSession(
    sessionId: string,
    playerToken: string,
    patch: Partial<Pick<GameSession, 'name' | 'rulesetId' | 'activePatchIds' | 'activePluginIds' | 'region' | 'settings'>>
  ): Promise<GameSession> {
    return apiJson(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify(patch),
    });
  }

  async updatePlayerState(
    sessionId: string,
    playerToken: string,
    update: { role?: PlayerRole; ready?: boolean }
  ): Promise<GameSession> {
    return apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/role`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify(update),
    });
  }

  async transitionStatus(
    sessionId: string,
    playerToken: string,
    nextStatus: GameSession['status']
  ): Promise<GameSession> {
    return apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/status`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify({ status: nextStatus }),
    });
  }

  subscribeSession(
    sessionId: string,
    playerToken: string | undefined,
    onUpdate: (session: GameSession) => void,
    onError?: (err: Error) => void
  ): () => void {
    const query = playerToken ? `?token=${encodeURIComponent(playerToken)}` : '';
    const source = new EventSource(
      `/api/sessions/${encodeURIComponent(sessionId)}/events${query}`
    );

    source.addEventListener('session', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as GameSession;
        onUpdate(parsed);
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error('SSE Parse-Fehler'));
      }
    });

    source.onerror = () => {
      onError?.(new Error('Live-Verbindung zum Raum unterbrochen – automatischer Reconnect läuft.'));
    };

    return () => {
      source.close();
    };
  }

  async listPlugins(): Promise<StoredPluginRecord[]> {
    const data = await apiJson<{ plugins: StoredPluginRecord[] }>('/api/plugins');
    return data.plugins;
  }

  async savePlugin(
    manifest: PluginManifest,
    playerToken?: string,
    authorName?: string
  ): Promise<StoredPluginRecord> {
    const data = await apiJson<{ plugin: StoredPluginRecord }>('/api/plugins', {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify({ manifest, authorName, isPublic: true }),
    });
    return data.plugin;
  }

  async addOverlay(
    sessionId: string,
    playerToken: string,
    input: {
      type: string;
      label: string;
      source: 'auto' | 'manual';
      questionId?: string;
      geoJsonString: string;
      style: { color: string; hatch?: boolean; opacity?: number };
    }
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/overlays`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify(input),
    });
  }

  async updateOverlay(
    sessionId: string,
    playerToken: string,
    overlayId: string,
    patch: { visible?: boolean; label?: string }
  ): Promise<void> {
    await apiJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/overlays/${encodeURIComponent(overlayId)}`,
      {
        method: 'PATCH',
        headers: this.authHeaders(playerToken),
        body: JSON.stringify(patch),
      }
    );
  }

  async deleteOverlay(sessionId: string, playerToken: string, overlayId: string): Promise<void> {
    await apiJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/overlays/${encodeURIComponent(overlayId)}`,
      {
        method: 'DELETE',
        headers: this.authHeaders(playerToken),
      }
    );
  }

  async askQuestion(
    sessionId: string,
    playerToken: string,
    input: {
      category: string;
      prompt: string;
      paramsJson?: string;
      costDraw: number;
      costKeep: number;
    }
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/questions`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify(input),
    });
  }

  async answerQuestion(
    sessionId: string,
    playerToken: string,
    questionId: string,
    input: {
      answerText?: string;
      answerBoolean?: boolean;
      answerPhotoDataUrl?: string;
      answerPhotoIsPrepared?: boolean;
      answerPhotoCapturedAt?: number;
      answerPhotoWeatherNote?: string;
      preparedPhotoId?: string;
      fallbackPool?: unknown[];
      autoOverlay?: {
        type: string;
        label: string;
        geoJsonString: string;
        style: { color: string; hatch?: boolean; opacity?: number };
      };
    }
  ): Promise<void> {
    await apiJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/answer`,
      {
        method: 'POST',
        headers: this.authHeaders(playerToken),
        body: JSON.stringify(input),
      }
    );
  }

  async vetoQuestion(
    sessionId: string,
    playerToken: string,
    questionId: string,
    fallbackPool: unknown[] = []
  ): Promise<void> {
    await apiJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/veto`,
      {
        method: 'POST',
        headers: this.authHeaders(playerToken),
        body: JSON.stringify({ fallbackPool }),
      }
    );
  }

  async randomizeQuestion(
    sessionId: string,
    playerToken: string,
    questionId: string,
    nextPrompt?: string
  ): Promise<void> {
    await apiJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/randomize`,
      {
        method: 'POST',
        headers: this.authHeaders(playerToken),
        body: JSON.stringify({ nextPrompt }),
      }
    );
  }

  async submitDeckDraft(
    sessionId: string,
    playerToken: string,
    cards: unknown[],
    draftSubmitted = true
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/deck/draft`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify({ cards, draftSubmitted }),
    });
  }

  async drawCards(
    sessionId: string,
    playerToken: string,
    count: number,
    keepCount: number,
    fallbackPool: unknown[] = []
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/deck/draw`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify({ count, keepCount, fallbackPool }),
    });
  }

  async keepPendingCards(
    sessionId: string,
    playerToken: string,
    instanceIds: string[]
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/deck/keep`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify({ instanceIds }),
    });
  }

  async playCard(
    sessionId: string,
    playerToken: string,
    input: { instanceId: string; discardIds?: string[]; duplicateCardId?: string }
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/deck/play`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify(input),
    });
  }

  async discardCards(
    sessionId: string,
    playerToken: string,
    instanceIds: string[]
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/deck/discard`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify({ instanceIds }),
    });
  }

  async addPreparedPhoto(
    sessionId: string,
    playerToken: string,
    input: {
      category: string;
      label: string;
      dataUrl: string;
      capturedAt: number;
      captureSource: 'exif' | 'file_mtime' | 'clock';
      weatherNote: string;
    }
  ): Promise<void> {
    await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/prepared-photos`, {
      method: 'POST',
      headers: this.authHeaders(playerToken),
      body: JSON.stringify(input),
    });
  }

  async deletePreparedPhoto(
    sessionId: string,
    playerToken: string,
    photoId: string
  ): Promise<void> {
    await apiJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/prepared-photos/${encodeURIComponent(photoId)}`,
      {
        method: 'DELETE',
        headers: this.authHeaders(playerToken),
      }
    );
  }
}
