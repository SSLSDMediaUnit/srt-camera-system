import type Database from 'better-sqlite3';

const MIGRATION_001_SQL = `
CREATE TABLE IF NOT EXISTS _migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cameras (
  id TEXT PRIMARY KEY,
  camera_code TEXT NOT NULL,
  name TEXT NOT NULL,
  username TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'enabled',
  default_resolution TEXT NOT NULL DEFAULT '1280x720',
  default_fps INTEGER NOT NULL DEFAULT 60,
  default_bitrate_kbps INTEGER NOT NULL DEFAULT 4000,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cameras_code ON cameras(camera_code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cameras_username ON cameras(username);

CREATE TABLE IF NOT EXISTS camera_credentials (
  id TEXT PRIMARY KEY,
  camera_id TEXT NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  encrypted_passphrase TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  pbkeylen INTEGER NOT NULL DEFAULT 32,
  is_active INTEGER NOT NULL DEFAULT 1,
  rotated_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_camera_credentials_camera ON camera_credentials(camera_id);

CREATE TABLE IF NOT EXISTS event_profiles (
  id TEXT PRIMARY KEY,
  key TEXT,
  name TEXT NOT NULL,
  description TEXT,
  is_built_in INTEGER NOT NULL DEFAULT 0,
  scene_name_template TEXT NOT NULL DEFAULT 'EVENT_{NAME}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_profiles_key ON event_profiles(key);

CREATE TABLE IF NOT EXISTS profile_cameras (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES event_profiles(id) ON DELETE CASCADE,
  slot_index INTEGER NOT NULL,
  role TEXT NOT NULL,
  obs_source_name TEXT NOT NULL,
  default_camera_id TEXT REFERENCES cameras(id) ON DELETE SET NULL,
  default_port INTEGER,
  resolution TEXT NOT NULL DEFAULT '1280x720',
  fps INTEGER NOT NULL DEFAULT 60,
  bitrate_kbps INTEGER NOT NULL DEFAULT 4000
);
CREATE INDEX IF NOT EXISTS idx_profile_cameras_profile ON profile_cameras(profile_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_cameras_slot ON profile_cameras(profile_id, slot_index);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  profile_id TEXT REFERENCES event_profiles(id) ON DELETE SET NULL,
  profile_name_snapshot TEXT NOT NULL,
  scene_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  snapshot_json TEXT NOT NULL,
  started_at TEXT,
  stopped_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);

CREATE TABLE IF NOT EXISTS event_cameras (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  slot_index INTEGER NOT NULL,
  role TEXT NOT NULL,
  obs_source_name TEXT NOT NULL,
  camera_id TEXT REFERENCES cameras(id) ON DELETE SET NULL,
  srt_port INTEGER,
  latency_ms INTEGER NOT NULL DEFAULT 120,
  resolution TEXT NOT NULL DEFAULT '1280x720',
  fps INTEGER NOT NULL DEFAULT 60,
  bitrate_kbps INTEGER NOT NULL DEFAULT 4000,
  feed_status TEXT NOT NULL DEFAULT 'inactive',
  last_connected_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_cameras_event ON event_cameras(event_id);
CREATE INDEX IF NOT EXISTS idx_event_cameras_camera ON event_cameras(camera_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_cameras_slot ON event_cameras(event_id, slot_index);

CREATE TABLE IF NOT EXISTS srt_ports (
  id TEXT PRIMARY KEY,
  port INTEGER NOT NULL,
  camera_id TEXT NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'allocated',
  allocated_at TEXT NOT NULL,
  released_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_srt_ports_port ON srt_ports(port);
CREATE INDEX IF NOT EXISTS idx_srt_ports_event ON srt_ports(event_id);
CREATE INDEX IF NOT EXISTS idx_srt_ports_status ON srt_ports(status);

CREATE TABLE IF NOT EXISTS obs_sources (
  id TEXT PRIMARY KEY,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  camera_id TEXT REFERENCES cameras(id) ON DELETE SET NULL,
  scene_name TEXT NOT NULL,
  source_name TEXT NOT NULL,
  input_kind TEXT NOT NULL DEFAULT 'ffmpeg_source',
  srt_port INTEGER,
  managed_by_app INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'configured',
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_obs_sources_name ON obs_sources(source_name);
CREATE INDEX IF NOT EXISTS idx_obs_sources_event ON obs_sources(event_id);

CREATE TABLE IF NOT EXISTS network_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  interface_name TEXT,
  destination_host TEXT NOT NULL,
  address_family TEXT NOT NULL DEFAULT 'ipv4',
  use_magic_dns INTEGER NOT NULL DEFAULT 0,
  public_hostname TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_network_configs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'lan',
  interface_name TEXT,
  destination_host TEXT NOT NULL DEFAULT '127.0.0.1',
  address_family TEXT NOT NULL DEFAULT 'ipv4',
  port_range_start INTEGER NOT NULL DEFAULT 9001,
  port_range_end INTEGER NOT NULL DEFAULT 9099,
  latency_ms INTEGER NOT NULL DEFAULT 120,
  use_magic_dns INTEGER NOT NULL DEFAULT 0,
  public_hostname TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_network_event ON event_network_configs(event_id);

CREATE TABLE IF NOT EXISTS camera_network_overrides (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  camera_id TEXT NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  destination TEXT NOT NULL,
  address_family TEXT NOT NULL DEFAULT 'ipv4',
  port INTEGER,
  latency_ms INTEGER,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_camera_override_event_cam ON camera_network_overrides(event_id, camera_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS connection_history (
  id TEXT PRIMARY KEY,
  camera_id TEXT NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  network_mode TEXT NOT NULL,
  destination TEXT NOT NULL,
  srt_port INTEGER,
  status TEXT NOT NULL,
  message TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conn_history_camera ON connection_history(camera_id);
CREATE INDEX IF NOT EXISTS idx_conn_history_event ON connection_history(event_id);

CREATE TABLE IF NOT EXISTS system_logs (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_system_logs_level ON system_logs(level);
CREATE INDEX IF NOT EXISTS idx_system_logs_category ON system_logs(category);
CREATE INDEX IF NOT EXISTS idx_system_logs_created ON system_logs(created_at);
`;

const MIGRATIONS: Array<{ id: string; sql: string }> = [
  { id: '001_initial_schema', sql: MIGRATION_001_SQL },
  {
    id: '002_camera_default_latency',
    sql: 'ALTER TABLE event_cameras ADD COLUMN use_default_latency INTEGER NOT NULL DEFAULT 1;'
  },
  {
    id: '003_camera_registry_latency',
    sql: `ALTER TABLE cameras ADD COLUMN latency_ms INTEGER NOT NULL DEFAULT 120;
ALTER TABLE cameras ADD COLUMN use_default_latency INTEGER NOT NULL DEFAULT 1;`
  }
];

export function runMigrations(sqlite: Database.Database): string[] {
  sqlite.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL);`
  );

  const appliedRows = sqlite
    .prepare('SELECT id FROM _migrations')
    .all() as Array<{ id: string }>;
  const applied = new Set(appliedRows.map((r) => r.id));
  const newlyApplied: string[] = [];

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    const tx = sqlite.transaction(() => {
      sqlite.exec(migration.sql);
      sqlite
        .prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)')
        .run(migration.id, new Date().toISOString());
    });
    tx();
    newlyApplied.push(migration.id);
  }

  return newlyApplied;
}
