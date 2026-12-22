import crypto from 'node:crypto';
import OBSWebSocket from 'obs-websocket-js';
import { eq } from 'drizzle-orm';
import { obsSources, type DrizzleDB } from '@srt/database';
import type { OBSSceneDTO, OBSSourceDTO, OBSStatusDTO } from '@srt/shared';
import type { LogService } from './log.service.js';

export interface OBSConnectOptions {
  host: string;
  port: number;
  password: string;
}

/**
 * OBS Studio WebSocket v5 integration.
 * Strictly tracks resources created by this app inside `obs_sources`.
 * Never blindly overwrites or deletes unrelated OBS scenes/sources.
 */
export interface DetectedSrtSource {
  inputName: string;
  srtPort: number | null;
  matchesPassphrase: (passphrase: string) => boolean;
  mediaState: 'playing' | 'buffering' | 'stopped' | 'error' | 'unknown';
}

export function extractSrtPortFromUrl(rawUrl: string): number | null {
  const match = /^srt:\/\/(?:\[[^\]]+\]|[^:/?#]+):(\d+)/i.exec(rawUrl.trim());
  if (!match) return null;
  const port = Number(match[1]);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

export class OBSService {
  private client: OBSWebSocket | null = null;
  private connected = false;
  private connecting = false;
  private host: string;
  private port: number;
  private password: string;
  private obsVersion: string | null = null;
  private obsWebSocketVersion: string | null = null;
  private lastError: string | null = null;
  private lastConnectedAt: string | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private shouldStayConnected = false;

  constructor(
    private readonly db: DrizzleDB,
    private readonly log: LogService,
    defaults: OBSConnectOptions
  ) {
    this.host = defaults.host;
    this.port = defaults.port;
    this.password = defaults.password;
    this.log.registerSecret(defaults.password);
  }

  getStatus(): OBSStatusDTO {
    const managedSourcesCount = this.db
      .select({ id: obsSources.id })
      .from(obsSources)
      .where(eq(obsSources.managedByApp, true))
      .all().length;

    return {
      connected: this.connected,
      connecting: this.connecting,
      host: this.host,
      port: this.port,
      obsVersion: this.obsVersion,
      obsWebSocketVersion: this.obsWebSocketVersion,
      lastError: this.lastError,
      lastConnectedAt: this.lastConnectedAt,
      managedSourcesCount
    };
  }

  async connect(override?: Partial<OBSConnectOptions>): Promise<OBSStatusDTO> {
    if (override?.host) this.host = override.host;
    if (override?.port) this.port = override.port;
    if (override?.password !== undefined) {
      this.password = override.password;
      this.log.registerSecret(override.password);
    }

    this.shouldStayConnected = true;
    this.clearReconnectTimer();

    if (this.connected && this.client) {
      return this.getStatus();
    }

    this.connecting = true;
    this.lastError = null;

    const obs = new OBSWebSocket();
    obs.on('ConnectionClosed', () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.connecting = false;
      if (wasConnected) {
        this.log.warn('obs', 'OBS WebSocket connection closed');
      }
      if (this.shouldStayConnected) {
        this.scheduleReconnect();
      }
    });

    try {
      const url = `ws://${this.host}:${this.port}`;
      const info = await obs.connect(url, this.password || undefined);
      this.client = obs;
      this.connected = true;
      this.connecting = false;
      this.lastConnectedAt = new Date().toISOString();
      this.obsWebSocketVersion = info.obsWebSocketVersion ?? null;

      try {
        const version = await obs.call('GetVersion');
        this.obsVersion = version.obsVersion;
        this.obsWebSocketVersion = version.obsWebSocketVersion;
      } catch {
        // non-fatal
      }

      this.log.info('obs', 'Connected to OBS WebSocket v5', {
        host: this.host,
        port: this.port,
        obsVersion: this.obsVersion
      });
      return this.getStatus();
    } catch (err) {
      this.connected = false;
      this.connecting = false;
      this.client = null;
      const msg = this.log.redactText(err instanceof Error ? err.message : String(err));
      this.lastError = msg || 'Unable to connect to OBS WebSocket.';
      this.log.warn('obs', 'Failed to connect to OBS WebSocket', {
        host: this.host,
        port: this.port,
        error: this.lastError
      });
      return this.getStatus();
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      if (!this.shouldStayConnected || this.connected) return;
      void this.connect();
    }, 8000);
    this.reconnectTimer.unref?.();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  async disconnect(): Promise<OBSStatusDTO> {
    this.shouldStayConnected = false;
    this.clearReconnectTimer();
    if (this.client) {
      try {
        await this.client.disconnect();
      } catch {
        // ignore
      }
      this.client = null;
    }
    this.connected = false;
    this.connecting = false;
    this.log.info('obs', 'Disconnected from OBS WebSocket');
    return this.getStatus();
  }

  async getScenes(): Promise<OBSSceneDTO[]> {
    if (!this.connected || !this.client) return [];
    const res = await this.client.call('GetSceneList');
    const managedScenes = new Set(
      this.db
        .select({ sceneName: obsSources.sceneName })
        .from(obsSources)
        .where(eq(obsSources.managedByApp, true))
        .all()
        .map((r) => r.sceneName)
    );

    return (res.scenes as Array<{ sceneName: string; sceneIndex: number }>).map((s) => ({
      sceneName: s.sceneName,
      sceneIndex: s.sceneIndex,
      isManaged: managedScenes.has(s.sceneName)
    }));
  }

  async getSources(): Promise<OBSSourceDTO[]> {
    const managedRows = this.db
      .select()
      .from(obsSources)
      .where(eq(obsSources.managedByApp, true))
      .all();
    const managedMap = new Map(managedRows.map((r) => [r.sourceName, r]));

    if (!this.connected || !this.client) {
      return managedRows.map((r) => ({
        inputName: r.sourceName,
        inputKind: r.inputKind,
        isManaged: true,
        managedCameraId: r.cameraId,
        managedEventId: r.eventId,
        srtPort: r.srtPort
      }));
    }

    const res = await this.client.call('GetInputList');
    return (
      res.inputs as Array<{ inputName: string; inputKind: string; inputUuid?: string }>
    ).map((i) => {
      const managed = managedMap.get(i.inputName);
      return {
        inputName: i.inputName,
        inputKind: i.inputKind,
        inputUuid: i.inputUuid,
        isManaged: Boolean(managed),
        managedCameraId: managed?.cameraId ?? null,
        managedEventId: managed?.eventId ?? null,
        srtPort: managed?.srtPort ?? null
      };
    });
  }

  async ensureScene(sceneName: string): Promise<boolean> {
    if (!this.connected || !this.client) return false;
    const list = await this.client.call('GetSceneList');
    const exists = (list.scenes as Array<{ sceneName: string }>).some(
      (s) => s.sceneName === sceneName
    );
    if (!exists) {
      await this.client.call('CreateScene', { sceneName });
      this.log.info('obs', 'Created event scene in OBS', { sceneName });
    }
    return true;
  }

  async configureSrtListenerSource(params: {
    eventId: string;
    cameraId: string;
    sceneName: string;
    sourceName: string;
    listenerUrl: string;
    srtPort: number;
  }): Promise<{ applied: boolean; reason?: string }> {
    const now = new Date().toISOString();
    const existingRecord = this.db
      .select()
      .from(obsSources)
      .where(eq(obsSources.sourceName, params.sourceName))
      .get();

    // Refuse to hijack an unmanaged OBS input that already exists with the same name
    if (!this.connected || !this.client) {
      this.upsertManagedRecord({
        existingId: existingRecord?.id,
        eventId: params.eventId,
        cameraId: params.cameraId,
        sceneName: params.sceneName,
        sourceName: params.sourceName,
        srtPort: params.srtPort,
        status: 'configured',
        lastError: 'OBS WebSocket not connected; will apply when OBS connects.',
        now
      });
      return { applied: false, reason: 'OBS WebSocket is not connected.' };
    }

    try {
      await this.ensureScene(params.sceneName);
      const inputsRes = await this.client.call('GetInputList');
      const obsInputExists = (inputsRes.inputs as Array<{ inputName: string }>).some(
        (i) => i.inputName === params.sourceName
      );

      if (obsInputExists && !existingRecord?.managedByApp) {
        const reason = `OBS already has an unmanaged source named '${params.sourceName}'. Refusing to overwrite.`;
        this.log.warn('obs', reason, { sourceName: params.sourceName });
        return { applied: false, reason };
      }

      const inputSettings = {
        is_local_file: false,
        input: params.listenerUrl,
        input_format: 'mpegts',
        reconnect_delay_sec: 3,
        restart_on_activate: true,
        clear_on_media_end: false,
        close_when_inactive: false
      };

      if (!obsInputExists) {
        await this.client.call('CreateInput', {
          sceneName: params.sceneName,
          inputName: params.sourceName,
          inputKind: 'ffmpeg_source',
          inputSettings,
          sceneItemEnabled: true
        });
      } else {
        await this.client.call('SetInputSettings', {
          inputName: params.sourceName,
          inputSettings,
          overlay: true
        });
      }

      this.upsertManagedRecord({
        existingId: existingRecord?.id,
        eventId: params.eventId,
        cameraId: params.cameraId,
        sceneName: params.sceneName,
        sourceName: params.sourceName,
        srtPort: params.srtPort,
        status: 'active',
        lastError: null,
        now
      });

      // Never log listenerUrl because it carries the SRT passphrase!
      this.log.info('obs', 'Configured managed SRT listener source in OBS', {
        sourceName: params.sourceName,
        sceneName: params.sceneName,
        srtPort: params.srtPort
      });
      return { applied: true };
    } catch (err) {
      const safeError = this.log.redactText(err instanceof Error ? err.message : String(err));
      this.upsertManagedRecord({
        existingId: existingRecord?.id,
        eventId: params.eventId,
        cameraId: params.cameraId,
        sceneName: params.sceneName,
        sourceName: params.sourceName,
        srtPort: params.srtPort,
        status: 'error',
        lastError: safeError,
        now
      });
      this.log.error('obs', 'Failed to configure OBS SRT listener source', {
        sourceName: params.sourceName,
        error: safeError
      });
      return { applied: false, reason: safeError };
    }
  }

  async removeManagedSourcesForEvent(eventId: string): Promise<number> {
    const records = this.db
      .select()
      .from(obsSources)
      .where(eq(obsSources.eventId, eventId))
      .all()
      .filter((r) => r.managedByApp);

    let removed = 0;
    for (const rec of records) {
      if (this.connected && this.client) {
        try {
          await this.client.call('RemoveInput', { inputName: rec.sourceName });
        } catch {
          // Source may already have been deleted manually in OBS
        }
      }
      this.db
        .update(obsSources)
        .set({ status: 'removed', updatedAt: new Date().toISOString() })
        .where(eq(obsSources.id, rec.id))
        .run();
      removed += 1;
    }

    if (removed > 0) {
      this.log.info('obs', 'Removed managed temporary OBS sources for event', {
        eventId,
        removed
      });
    }
    return removed;
  }

  async setSourceEnabled(sourceName: string, enabled: boolean): Promise<{ updated: boolean; reason?: string }> {
    const rec = this.db
      .select()
      .from(obsSources)
      .where(eq(obsSources.sourceName, sourceName))
      .get();
    if (!rec || !rec.managedByApp) {
      return { updated: false, reason: `Source '${sourceName}' is not managed by this application.` };
    }
    if (!this.connected || !this.client) {
      return { updated: false, reason: 'OBS WebSocket is not connected.' };
    }
    try {
      const idRes = await this.client.call('GetSceneItemId', {
        sceneName: rec.sceneName,
        sourceName: rec.sourceName
      });
      await this.client.call('SetSceneItemEnabled', {
        sceneName: rec.sceneName,
        sceneItemId: idRes.sceneItemId,
        sceneItemEnabled: enabled
      });
      this.log.info('obs', `${enabled ? 'Enabled' : 'Disabled'} managed OBS source`, {
        sourceName: rec.sourceName,
        sceneName: rec.sceneName
      });
      return { updated: true };
    } catch (err) {
      const msg = this.log.redactText(err instanceof Error ? err.message : String(err));
      return { updated: false, reason: msg };
    }
  }

  async reconcileOnStartup(): Promise<{ checked: number; missingInObs: number }> {
    const managed = this.db
      .select()
      .from(obsSources)
      .where(eq(obsSources.managedByApp, true))
      .all()
      .filter((r) => r.status !== 'removed');

    if (!this.connected || !this.client || managed.length === 0) {
      return { checked: managed.length, missingInObs: 0 };
    }

    const inputs = await this.client.call('GetInputList');
    const names = new Set((inputs.inputs as Array<{ inputName: string }>).map((i) => i.inputName));
    let missingInObs = 0;

    for (const rec of managed) {
      if (!names.has(rec.sourceName)) {
        missingInObs += 1;
        this.db
          .update(obsSources)
          .set({
            status: 'configured',
            lastError: 'Source not currently present in OBS; will be recreated on event start.',
            updatedAt: new Date().toISOString()
          })
          .where(eq(obsSources.id, rec.id))
          .run();
      }
    }

    this.log.info('obs', 'Reconciled managed OBS sources on startup', {
      checked: managed.length,
      missingInObs
    });
    return { checked: managed.length, missingInObs };
  }

  async getMediaInputState(sourceName: string): Promise<'playing' | 'buffering' | 'stopped' | 'error' | 'unknown'> {
    if (!this.connected || !this.client) return 'unknown';
    try {
      const res = await this.client.call('GetMediaInputStatus', { inputName: sourceName });
      const s = res.mediaState;
      if (s === 'OBS_MEDIA_STATE_PLAYING') return 'playing';
      if (s === 'OBS_MEDIA_STATE_BUFFERING' || s === 'OBS_MEDIA_STATE_OPENING') return 'buffering';
      if (s === 'OBS_MEDIA_STATE_ERROR') return 'error';
      return 'stopped';
    } catch {
      return 'unknown';
    }
  }

  /**
   * Discovers any SRT Media Source (`ffmpeg_source`) currently configured in OBS,
   * including sources added manually by an operator outside of an active event.
   * Never logs or returns raw SRT URLs or passphrases.
   */
  async detectSrtMediaSources(): Promise<DetectedSrtSource[]> {
    if (!this.connected || !this.client) return [];
    try {
      const list = await this.client.call('GetInputList', { inputKind: 'ffmpeg_source' });
      const inputs = list.inputs as Array<{ inputName: string }>;
      const detected: DetectedSrtSource[] = [];

      for (const inp of inputs) {
        try {
          const settingsRes = await this.client.call('GetInputSettings', {
            inputName: inp.inputName
          });
          const rawInput = (settingsRes.inputSettings as { input?: unknown } | undefined)?.input;
          if (typeof rawInput !== 'string' || !rawInput.trim().toLowerCase().startsWith('srt://')) {
            continue;
          }
          const trimmed = rawInput.trim();
          const srtPort = extractSrtPortFromUrl(trimmed);
          // Parse query passphrase in memory only; never return or log it
          let sourcePassphrase: string | null = null;
          try {
            const parsed = new URL(trimmed);
            sourcePassphrase = parsed.searchParams.get('passphrase');
          } catch {
            const m = /[?&]passphrase=([^&\s]+)/i.exec(trimmed);
            sourcePassphrase = m ? decodeURIComponent(m[1]) : null;
          }
          if (sourcePassphrase) {
            this.log.registerSecret(sourcePassphrase);
          }

          const mediaState = await this.getMediaInputState(inp.inputName);
          detected.push({
            inputName: inp.inputName,
            srtPort,
            matchesPassphrase: (candidate: string) =>
              Boolean(sourcePassphrase && candidate && sourcePassphrase === candidate),
            mediaState
          });
        } catch {
          // Skip inputs whose settings or media status cannot be read
        }
      }

      return detected;
    } catch {
      return [];
    }
  }

  private upsertManagedRecord(params: {
    existingId?: string;
    eventId: string;
    cameraId: string;
    sceneName: string;
    sourceName: string;
    srtPort: number;
    status: string;
    lastError: string | null;
    now: string;
  }): void {
    if (params.existingId) {
      this.db
        .update(obsSources)
        .set({
          eventId: params.eventId,
          cameraId: params.cameraId,
          sceneName: params.sceneName,
          srtPort: params.srtPort,
          status: params.status,
          lastError: params.lastError,
          updatedAt: params.now
        })
        .where(eq(obsSources.id, params.existingId))
        .run();
    } else {
      this.db
        .insert(obsSources)
        .values({
          id: crypto.randomUUID(),
          eventId: params.eventId,
          cameraId: params.cameraId,
          sceneName: params.sceneName,
          sourceName: params.sourceName,
          inputKind: 'ffmpeg_source',
          srtPort: params.srtPort,
          managedByApp: true,
          status: params.status,
          lastError: params.lastError,
          createdAt: params.now,
          updatedAt: params.now
        })
        .run();
    }
  }
}
