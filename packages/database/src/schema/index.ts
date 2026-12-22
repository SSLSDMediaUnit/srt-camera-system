import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

// 1. cameras — Permanent physical camera identities
export const cameras = sqliteTable(
  'cameras',
  {
    id: text('id').primaryKey(),
    cameraCode: text('camera_code').notNull(), // e.g., CAM-0001
    name: text('name').notNull(),
    username: text('username').notNull(),
    description: text('description'),
    status: text('status').notNull().default('enabled'), // enabled | disabled
    defaultResolution: text('default_resolution').notNull().default('1280x720'),
    defaultFps: integer('default_fps').notNull().default(60),
    defaultBitrateKbps: integer('default_bitrate_kbps').notNull().default(4000),
    latencyMs: integer('latency_ms').notNull().default(120),
    useDefaultLatency: integer('use_default_latency', { mode: 'boolean' }).notNull().default(true),
    lastUsedAt: text('last_used_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    uniqueIndex('idx_cameras_code').on(t.cameraCode),
    uniqueIndex('idx_cameras_username').on(t.username)
  ]
);

// 2. camera_credentials — Encrypted SRT passphrases per camera
export const cameraCredentials = sqliteTable(
  'camera_credentials',
  {
    id: text('id').primaryKey(),
    cameraId: text('camera_id')
      .notNull()
      .references(() => cameras.id, { onDelete: 'cascade' }),
    encryptedPassphrase: text('encrypted_passphrase').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    pbkeylen: integer('pbkeylen').notNull().default(32),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    rotatedAt: text('rotated_at'),
    revokedAt: text('revoked_at'),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_camera_credentials_camera').on(t.cameraId)]
);

// 3. event_profiles — Reusable templates (built-in & custom)
export const eventProfiles = sqliteTable(
  'event_profiles',
  {
    id: text('id').primaryKey(),
    key: text('key'),
    name: text('name').notNull(),
    description: text('description'),
    isBuiltIn: integer('is_built_in', { mode: 'boolean' }).notNull().default(false),
    sceneNameTemplate: text('scene_name_template').notNull().default('EVENT_{NAME}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [uniqueIndex('idx_event_profiles_key').on(t.key)]
);

// 4. profile_cameras — Camera slots belonging to a template profile
export const profileCameras = sqliteTable(
  'profile_cameras',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => eventProfiles.id, { onDelete: 'cascade' }),
    slotIndex: integer('slot_index').notNull(),
    role: text('role').notNull(),
    obsSourceName: text('obs_source_name').notNull(),
    defaultCameraId: text('default_camera_id').references(() => cameras.id, {
      onDelete: 'set null'
    }),
    defaultPort: integer('default_port'),
    resolution: text('resolution').notNull().default('1280x720'),
    fps: integer('fps').notNull().default(60),
    bitrateKbps: integer('bitrate_kbps').notNull().default(4000)
  },
  (t) => [
    index('idx_profile_cameras_profile').on(t.profileId),
    uniqueIndex('idx_profile_cameras_slot').on(t.profileId, t.slotIndex)
  ]
);

// 5. events — Event instances with immutable configuration snapshots
export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    profileId: text('profile_id').references(() => eventProfiles.id, {
      onDelete: 'set null'
    }),
    profileNameSnapshot: text('profile_name_snapshot').notNull(),
    sceneName: text('scene_name').notNull(),
    status: text('status').notNull().default('draft'), // draft | ready | active | stopped | archived
    snapshotJson: text('snapshot_json').notNull(),
    startedAt: text('started_at'),
    stoppedAt: text('stopped_at'),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [index('idx_events_status').on(t.status)]
);

// 6. event_cameras — Camera assignments per event
export const eventCameras = sqliteTable(
  'event_cameras',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    slotIndex: integer('slot_index').notNull(),
    role: text('role').notNull(),
    obsSourceName: text('obs_source_name').notNull(),
    cameraId: text('camera_id').references(() => cameras.id, {
      onDelete: 'set null'
    }),
    srtPort: integer('srt_port'),
    latencyMs: integer('latency_ms').notNull().default(120),
    useDefaultLatency: integer('use_default_latency', { mode: 'boolean' }).notNull().default(true),
    resolution: text('resolution').notNull().default('1280x720'),
    fps: integer('fps').notNull().default(60),
    bitrateKbps: integer('bitrate_kbps').notNull().default(4000),
    feedStatus: text('feed_status').notNull().default('inactive'),
    lastConnectedAt: text('last_connected_at')
  },
  (t) => [
    index('idx_event_cameras_event').on(t.eventId),
    index('idx_event_cameras_camera').on(t.cameraId),
    uniqueIndex('idx_event_cameras_slot').on(t.eventId, t.slotIndex)
  ]
);

// 7. srt_ports — Active & historical SRT UDP port allocations
export const srtPorts = sqliteTable(
  'srt_ports',
  {
    id: text('id').primaryKey(),
    port: integer('port').notNull(),
    cameraId: text('camera_id')
      .notNull()
      .references(() => cameras.id, { onDelete: 'cascade' }),
    eventId: text('event_id').references(() => events.id, {
      onDelete: 'set null'
    }),
    status: text('status').notNull().default('allocated'), // allocated | active | released
    allocatedAt: text('allocated_at').notNull(),
    releasedAt: text('released_at')
  },
  (t) => [
    index('idx_srt_ports_port').on(t.port),
    index('idx_srt_ports_event').on(t.eventId),
    index('idx_srt_ports_status').on(t.status)
  ]
);

// 8. obs_sources — Tracked OBS resources managed by this application
export const obsSources = sqliteTable(
  'obs_sources',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').references(() => events.id, {
      onDelete: 'set null'
    }),
    cameraId: text('camera_id').references(() => cameras.id, {
      onDelete: 'set null'
    }),
    sceneName: text('scene_name').notNull(),
    sourceName: text('source_name').notNull(),
    inputKind: text('input_kind').notNull().default('ffmpeg_source'),
    srtPort: integer('srt_port'),
    managedByApp: integer('managed_by_app', { mode: 'boolean' })
      .notNull()
      .default(true),
    status: text('status').notNull().default('configured'), // configured | active | removed | error
    lastError: text('last_error'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    uniqueIndex('idx_obs_sources_name').on(t.sourceName),
    index('idx_obs_sources_event').on(t.eventId)
  ]
);

// 9. network_profiles — Saved reusable network configuration presets
export const networkProfiles = sqliteTable('network_profiles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  mode: text('mode').notNull(), // lan | tailscale | public_internet | custom
  interfaceName: text('interface_name'),
  destinationHost: text('destination_host').notNull(),
  addressFamily: text('address_family').notNull().default('ipv4'),
  useMagicDns: integer('use_magic_dns', { mode: 'boolean' }).notNull().default(false),
  publicHostname: text('public_hostname'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
});

// 10. event_network_configs — Network mode & destination bound to an event
export const eventNetworkConfigs = sqliteTable(
  'event_network_configs',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull().default('lan'),
    interfaceName: text('interface_name'),
    destinationHost: text('destination_host').notNull().default('127.0.0.1'),
    addressFamily: text('address_family').notNull().default('ipv4'),
    portRangeStart: integer('port_range_start').notNull().default(9001),
    portRangeEnd: integer('port_range_end').notNull().default(9099),
    latencyMs: integer('latency_ms').notNull().default(120),
    useMagicDns: integer('use_magic_dns', { mode: 'boolean' }).notNull().default(false),
    publicHostname: text('public_hostname'),
    notes: text('notes'),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [uniqueIndex('idx_event_network_event').on(t.eventId)]
);

// 11. camera_network_overrides — Per-camera destination override inside an event
export const cameraNetworkOverrides = sqliteTable(
  'camera_network_overrides',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    cameraId: text('camera_id')
      .notNull()
      .references(() => cameras.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    destination: text('destination').notNull(),
    addressFamily: text('address_family').notNull().default('ipv4'),
    port: integer('port'),
    latencyMs: integer('latency_ms'),
    updatedAt: text('updated_at').notNull()
  },
  (t) => [
    uniqueIndex('idx_camera_override_event_cam').on(t.eventId, t.cameraId)
  ]
);

// 12. settings — Application key-value settings (never secrets or master passphrase)
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull()
});

// 13. connection_history — Camera feed connection events
export const connectionHistory = sqliteTable(
  'connection_history',
  {
    id: text('id').primaryKey(),
    cameraId: text('camera_id')
      .notNull()
      .references(() => cameras.id, { onDelete: 'cascade' }),
    eventId: text('event_id').references(() => events.id, {
      onDelete: 'set null'
    }),
    networkMode: text('network_mode').notNull(),
    destination: text('destination').notNull(),
    srtPort: integer('srt_port'),
    status: text('status').notNull(), // connected | connecting | disconnected | error
    message: text('message'),
    occurredAt: text('occurred_at').notNull()
  },
  (t) => [
    index('idx_conn_history_camera').on(t.cameraId),
    index('idx_conn_history_event').on(t.eventId)
  ]
);

// 14. system_logs — Structured redacted diagnostic logs
export const systemLogs = sqliteTable(
  'system_logs',
  {
    id: text('id').primaryKey(),
    level: text('level').notNull(), // debug | info | warn | error
    category: text('category').notNull(),
    message: text('message').notNull(),
    metadataJson: text('metadata_json'),
    createdAt: text('created_at').notNull()
  },
  (t) => [
    index('idx_system_logs_level').on(t.level),
    index('idx_system_logs_category').on(t.category),
    index('idx_system_logs_created').on(t.createdAt)
  ]
);
