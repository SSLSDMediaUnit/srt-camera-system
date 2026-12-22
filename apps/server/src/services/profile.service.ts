import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { eventProfiles, profileCameras, type DrizzleDB } from '@srt/database';
import { formatObsSourceName, type EventProfileDTO } from '@srt/shared';
import { forbidden, notFound } from '../utils/errors.js';
import type { LogService } from './log.service.js';

export interface ProfileSlotInput {
  slotIndex: number;
  role: string;
  obsSourceName?: string;
  defaultCameraId?: string | null;
  defaultPort?: number | null;
  resolution?: string;
  fps?: number;
  bitrateKbps?: number;
}

export class ProfileService {
  constructor(
    private readonly db: DrizzleDB,
    private readonly log: LogService
  ) {}

  private hydrate(profile: typeof eventProfiles.$inferSelect): EventProfileDTO {
    const slots = this.db
      .select()
      .from(profileCameras)
      .where(eq(profileCameras.profileId, profile.id))
      .orderBy(asc(profileCameras.slotIndex))
      .all();

    return {
      id: profile.id,
      key: profile.key,
      name: profile.name,
      description: profile.description,
      isBuiltIn: profile.isBuiltIn,
      sceneNameTemplate: profile.sceneNameTemplate,
      slots,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt
    };
  }

  list(): EventProfileDTO[] {
    const rows = this.db
      .select()
      .from(eventProfiles)
      .orderBy(asc(eventProfiles.isBuiltIn), asc(eventProfiles.name))
      .all();
    return rows.map((r) => this.hydrate(r)).sort((a, b) => {
      if (a.isBuiltIn !== b.isBuiltIn) return a.isBuiltIn ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  getById(id: string): EventProfileDTO {
    const row = this.db.select().from(eventProfiles).where(eq(eventProfiles.id, id)).get();
    if (!row) throw notFound(`Event profile ${id} not found.`);
    return this.hydrate(row);
  }

  create(input: {
    name: string;
    description?: string | null;
    sceneNameTemplate?: string;
    slots: ProfileSlotInput[];
  }): EventProfileDTO {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .insert(eventProfiles)
      .values({
        id,
        key: null,
        name: input.name,
        description: input.description ?? null,
        isBuiltIn: false,
        sceneNameTemplate: input.sceneNameTemplate ?? 'EVENT_{NAME}',
        createdAt: now,
        updatedAt: now
      })
      .run();

    for (const slot of input.slots) {
      this.db
        .insert(profileCameras)
        .values({
          id: crypto.randomUUID(),
          profileId: id,
          slotIndex: slot.slotIndex,
          role: slot.role,
          obsSourceName: slot.obsSourceName ?? formatObsSourceName(slot.slotIndex, slot.role),
          defaultCameraId: slot.defaultCameraId ?? null,
          defaultPort: slot.defaultPort ?? null,
          resolution: slot.resolution ?? '1280x720',
          fps: slot.fps ?? 60,
          bitrateKbps: slot.bitrateKbps ?? 4000
        })
        .run();
    }

    this.log.info('profiles', 'Created custom event profile', { profileId: id, name: input.name });
    return this.getById(id);
  }

  update(
    id: string,
    input: {
      name?: string;
      description?: string | null;
      sceneNameTemplate?: string;
      slots?: ProfileSlotInput[];
    }
  ): EventProfileDTO {
    const existing = this.db.select().from(eventProfiles).where(eq(eventProfiles.id, id)).get();
    if (!existing) throw notFound(`Event profile ${id} not found.`);

    const now = new Date().toISOString();
    this.db
      .update(eventProfiles)
      .set({
        name: input.name ?? existing.name,
        description: input.description !== undefined ? input.description : existing.description,
        sceneNameTemplate: input.sceneNameTemplate ?? existing.sceneNameTemplate,
        updatedAt: now
      })
      .where(eq(eventProfiles.id, id))
      .run();

    if (input.slots) {
      this.db.delete(profileCameras).where(eq(profileCameras.profileId, id)).run();
      for (const slot of input.slots) {
        this.db
          .insert(profileCameras)
          .values({
            id: crypto.randomUUID(),
            profileId: id,
            slotIndex: slot.slotIndex,
            role: slot.role,
            obsSourceName: slot.obsSourceName ?? formatObsSourceName(slot.slotIndex, slot.role),
            defaultCameraId: slot.defaultCameraId ?? null,
            defaultPort: slot.defaultPort ?? null,
            resolution: slot.resolution ?? '1280x720',
            fps: slot.fps ?? 60,
            bitrateKbps: slot.bitrateKbps ?? 4000
          })
          .run();
      }
    }

    this.log.info('profiles', 'Updated event profile (existing event snapshots unchanged)', {
      profileId: id
    });
    return this.getById(id);
  }

  delete(id: string): void {
    const existing = this.db.select().from(eventProfiles).where(eq(eventProfiles.id, id)).get();
    if (!existing) throw notFound(`Event profile ${id} not found.`);
    if (existing.isBuiltIn) {
      throw forbidden('Built-in event profiles cannot be deleted. Duplicate it to customize.');
    }
    this.db.delete(eventProfiles).where(eq(eventProfiles.id, id)).run();
    this.log.info('profiles', 'Deleted custom event profile', { profileId: id });
  }

  duplicate(id: string): EventProfileDTO {
    const source = this.getById(id);
    return this.create({
      name: `${source.name} Copy`,
      description: source.description,
      sceneNameTemplate: source.sceneNameTemplate,
      slots: source.slots.map((s) => ({
        slotIndex: s.slotIndex,
        role: s.role,
        obsSourceName: s.obsSourceName,
        defaultCameraId: s.defaultCameraId,
        defaultPort: s.defaultPort,
        resolution: s.resolution,
        fps: s.fps,
        bitrateKbps: s.bitrateKbps
      }))
    });
  }
}
