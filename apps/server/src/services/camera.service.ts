import crypto from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import {
  cameras,
  connectionHistory,
  type DrizzleDB
} from '@srt/database';
import type { CameraDTO, CameraStatus } from '@srt/shared';
import { conflict, notFound } from '../utils/errors.js';
import type { CredentialService } from './credential.service.js';
import type { LogService } from './log.service.js';

export interface CreateCameraInput {
  name: string;
  username: string;
  description?: string | null;
  defaultResolution?: string;
  defaultFps?: number;
  defaultBitrateKbps?: number;
  latencyMs?: number;
  useDefaultLatency?: boolean;
}

export interface UpdateCameraInput {
  name?: string;
  username?: string;
  description?: string | null;
  status?: CameraStatus;
  defaultResolution?: string;
  defaultFps?: number;
  defaultBitrateKbps?: number;
  latencyMs?: number;
  useDefaultLatency?: boolean;
}

export class CameraService {
  constructor(
    private readonly db: DrizzleDB,
    private readonly credentials: CredentialService,
    private readonly log: LogService
  ) {}

  private nextCameraCode(): string {
    const rows = this.db.select({ cameraCode: cameras.cameraCode }).from(cameras).all();
    let maxNum = 0;
    for (const row of rows) {
      const match = /^CAM-(\d+)$/.exec(row.cameraCode);
      if (match) {
        const n = Number(match[1]);
        if (n > maxNum) maxNum = n;
      }
    }
    return `CAM-${String(maxNum + 1).padStart(4, '0')}`;
  }

  private toDTO(row: typeof cameras.$inferSelect): CameraDTO {
    const credMeta = this.credentials.getLatestMetadata(row.id);
    return {
      id: row.id,
      cameraCode: row.cameraCode,
      name: row.name,
      username: row.username,
      description: row.description,
      status: row.status as CameraStatus,
      defaultResolution: row.defaultResolution,
      defaultFps: row.defaultFps,
      defaultBitrateKbps: row.defaultBitrateKbps,
      latencyMs: row.latencyMs,
      useDefaultLatency: row.useDefaultLatency,
      hasActiveCredential: credMeta.hasActiveCredential,
      credentialRotatedAt: credMeta.credentialRotatedAt,
      credentialRevokedAt: credMeta.credentialRevokedAt,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  }

  list(): CameraDTO[] {
    const rows = this.db.select().from(cameras).orderBy(asc(cameras.cameraCode)).all();
    return rows.map((r) => this.toDTO(r));
  }

  getById(id: string): CameraDTO {
    const row = this.db.select().from(cameras).where(eq(cameras.id, id)).get();
    if (!row) throw notFound(`Camera ${id} not found.`);
    return this.toDTO(row);
  }

  create(input: CreateCameraInput): CameraDTO {
    const existing = this.db
      .select({ id: cameras.id })
      .from(cameras)
      .where(eq(cameras.username, input.username))
      .get();
    if (existing) {
      throw conflict(`Camera username '${input.username}' is already registered.`);
    }

    const id = crypto.randomUUID();
    const cameraCode = this.nextCameraCode();
    const now = new Date().toISOString();

    this.db
      .insert(cameras)
      .values({
        id,
        cameraCode,
        name: input.name,
        username: input.username,
        description: input.description ?? null,
        status: 'enabled',
        defaultResolution: input.defaultResolution ?? '1280x720',
        defaultFps: input.defaultFps ?? 60,
        defaultBitrateKbps: input.defaultBitrateKbps ?? 4000,
        latencyMs: input.latencyMs ?? 120,
        useDefaultLatency: input.useDefaultLatency ?? true,
        lastUsedAt: null,
        createdAt: now,
        updatedAt: now
      })
      .run();

    this.credentials.createForCamera(id, 32);
    this.log.info('cameras', 'Registered physical camera', { cameraId: id, cameraCode });
    return this.getById(id);
  }

  update(id: string, input: UpdateCameraInput): CameraDTO {
    const existing = this.db.select().from(cameras).where(eq(cameras.id, id)).get();
    if (!existing) throw notFound(`Camera ${id} not found.`);

    if (input.username && input.username !== existing.username) {
      const taken = this.db
        .select({ id: cameras.id })
        .from(cameras)
        .where(eq(cameras.username, input.username))
        .get();
      if (taken) {
        throw conflict(`Camera username '${input.username}' is already in use.`);
      }
    }

    this.db
      .update(cameras)
      .set({
        name: input.name ?? existing.name,
        username: input.username ?? existing.username,
        description: input.description !== undefined ? input.description : existing.description,
        status: input.status ?? existing.status,
        defaultResolution: input.defaultResolution ?? existing.defaultResolution,
        defaultFps: input.defaultFps ?? existing.defaultFps,
        defaultBitrateKbps: input.defaultBitrateKbps ?? existing.defaultBitrateKbps,
        latencyMs: input.latencyMs ?? existing.latencyMs,
        useDefaultLatency: input.useDefaultLatency ?? existing.useDefaultLatency,
        updatedAt: new Date().toISOString()
      })
      .where(eq(cameras.id, id))
      .run();

    this.log.info('cameras', 'Updated camera record', { cameraId: id, cameraCode: existing.cameraCode });
    return this.getById(id);
  }

  delete(id: string): void {
    const existing = this.db.select().from(cameras).where(eq(cameras.id, id)).get();
    if (!existing) throw notFound(`Camera ${id} not found.`);
    this.db.delete(cameras).where(eq(cameras.id, id)).run();
    this.log.warn('cameras', 'Deleted camera record', { cameraId: id, cameraCode: existing.cameraCode });
  }

  markUsed(id: string): void {
    const now = new Date().toISOString();
    this.db.update(cameras).set({ lastUsedAt: now, updatedAt: now }).where(eq(cameras.id, id)).run();
  }

  getHistory(cameraId: string, limit = 50) {
    this.getById(cameraId);
    return this.db
      .select()
      .from(connectionHistory)
      .where(eq(connectionHistory.cameraId, cameraId))
      .orderBy(desc(connectionHistory.occurredAt))
      .limit(Math.min(Math.max(limit, 1), 200))
      .all();
  }

  recordHistory(entry: {
    cameraId: string;
    eventId?: string | null;
    networkMode: string;
    destination: string;
    srtPort?: number | null;
    status: string;
    message?: string | null;
  }): void {
    this.db
      .insert(connectionHistory)
      .values({
        id: crypto.randomUUID(),
        cameraId: entry.cameraId,
        eventId: entry.eventId ?? null,
        networkMode: entry.networkMode,
        destination: entry.destination,
        srtPort: entry.srtPort ?? null,
        status: entry.status,
        message: entry.message ? this.log.redactText(entry.message) : null,
        occurredAt: new Date().toISOString()
      })
      .run();
  }
}
