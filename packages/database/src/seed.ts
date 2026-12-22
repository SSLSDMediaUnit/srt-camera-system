import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { formatObsSourceName } from '@srt/shared';
import type { DrizzleDB } from './connection.js';
import { eventProfiles, profileCameras, settings } from './schema/index.js';

interface BuiltInProfileSeed {
  key: string;
  name: string;
  description: string;
  sceneNameTemplate: string;
  slots: Array<{
    slotIndex: number;
    role: string;
    defaultPort: number;
    resolution: string;
    fps: number;
    bitrateKbps: number;
  }>;
}

const BUILT_IN_SEEDS: BuiltInProfileSeed[] = [
  {
    key: 'football',
    name: 'Football',
    description: 'Three-camera football production layout (Main, Side, Goal).',
    sceneNameTemplate: 'FOOTBALL_{NAME}',
    slots: [
      { slotIndex: 1, role: 'Main', defaultPort: 9001, resolution: '1280x720', fps: 60, bitrateKbps: 4000 },
      { slotIndex: 2, role: 'Side', defaultPort: 9002, resolution: '1280x720', fps: 60, bitrateKbps: 4000 },
      { slotIndex: 3, role: 'Goal', defaultPort: 9003, resolution: '1280x720', fps: 60, bitrateKbps: 4000 }
    ]
  },
  {
    key: 'cricket',
    name: 'Cricket',
    description: 'Three-camera cricket coverage layout (Main, Pitch, Wide).',
    sceneNameTemplate: 'CRICKET_{NAME}',
    slots: [
      { slotIndex: 1, role: 'Main', defaultPort: 9001, resolution: '1280x720', fps: 60, bitrateKbps: 4000 },
      { slotIndex: 2, role: 'Pitch', defaultPort: 9002, resolution: '1280x720', fps: 60, bitrateKbps: 4000 },
      { slotIndex: 3, role: 'Wide', defaultPort: 9003, resolution: '1280x720', fps: 60, bitrateKbps: 3500 }
    ]
  },
  {
    key: 'volleyball',
    name: 'Volleyball',
    description: 'Two-camera volleyball court coverage (Main, Baseline).',
    sceneNameTemplate: 'VOLLEYBALL_{NAME}',
    slots: [
      { slotIndex: 1, role: 'Main', defaultPort: 9001, resolution: '1280x720', fps: 60, bitrateKbps: 4000 },
      { slotIndex: 2, role: 'Baseline', defaultPort: 9002, resolution: '1280x720', fps: 60, bitrateKbps: 3500 }
    ]
  },
  {
    key: 'basketball',
    name: 'Basketball',
    description: 'Two-camera basketball arena coverage (Main, Hoop).',
    sceneNameTemplate: 'BASKETBALL_{NAME}',
    slots: [
      { slotIndex: 1, role: 'Main', defaultPort: 9001, resolution: '1280x720', fps: 60, bitrateKbps: 4500 },
      { slotIndex: 2, role: 'Hoop', defaultPort: 9002, resolution: '1280x720', fps: 60, bitrateKbps: 4000 }
    ]
  },
  {
    key: 'athletics',
    name: 'Athletics',
    description: 'Two-camera track and field layout (Track, Finish).',
    sceneNameTemplate: 'ATHLETICS_{NAME}',
    slots: [
      { slotIndex: 1, role: 'Track', defaultPort: 9001, resolution: '1280x720', fps: 60, bitrateKbps: 4000 },
      { slotIndex: 2, role: 'Finish', defaultPort: 9002, resolution: '1280x720', fps: 60, bitrateKbps: 4000 }
    ]
  }
];

export function seedBuiltInData(db: DrizzleDB): void {
  const now = new Date().toISOString();

  for (const profile of BUILT_IN_SEEDS) {
    const existing = db
      .select()
      .from(eventProfiles)
      .where(eq(eventProfiles.key, profile.key))
      .get();

    if (!existing) {
      const profileId = crypto.randomUUID();
      db.insert(eventProfiles)
        .values({
          id: profileId,
          key: profile.key,
          name: profile.name,
          description: profile.description,
          isBuiltIn: true,
          sceneNameTemplate: profile.sceneNameTemplate,
          createdAt: now,
          updatedAt: now
        })
        .run();

      for (const slot of profile.slots) {
        db.insert(profileCameras)
          .values({
            id: crypto.randomUUID(),
            profileId,
            slotIndex: slot.slotIndex,
            role: slot.role,
            obsSourceName: formatObsSourceName(slot.slotIndex, slot.role),
            defaultCameraId: null,
            defaultPort: slot.defaultPort,
            resolution: slot.resolution,
            fps: slot.fps,
            bitrateKbps: slot.bitrateKbps
          })
          .run();
      }
    }
  }

  const defaultSettings: Record<string, unknown> = {
    networkConfig: {
      defaultMode: 'lan',
      selectedInterface: null,
      lanHost: null,
      tailscaleManualHost: null,
      tailscaleUseMagicDns: false,
      publicIp: null,
      publicHostname: null,
      customDefaultHost: null,
      portRangeStart: 9001,
      portRangeEnd: 9099,
      defaultLatencyMs: 120,
      externalIpDiscoveryEnabled: false
    },
    backupConfig: {
      retentionCount: 14,
      scheduleHours: 0
    }
  };

  for (const [key, val] of Object.entries(defaultSettings)) {
    const exists = db.select().from(settings).where(eq(settings.key, key)).get();
    if (!exists) {
      db.insert(settings)
        .values({
          key,
          valueJson: JSON.stringify(val),
          updatedAt: now
        })
        .run();
    }
  }
}
