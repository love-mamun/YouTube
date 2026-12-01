import pg from "pg";

const { Pool } = pg;

function sanitizeDatabaseUrl(raw) {
  let s = raw.trim();
  if (!s) return "";

  while (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }

  if (/^DATABASE_URL\s*=/i.test(s)) {
    s = s.replace(/^DATABASE_URL\s*=\s*/i, "").trim();
    while (
      (s.startsWith('"') && s.endsWith('"')) ||
      (s.startsWith("'") && s.endsWith("'"))
    ) {
      s = s.slice(1, -1).trim();
    }
  }

  if (!/^(?:postgres|postgresql):\/\//i.test(s)) {
    const pgMatch = s.match(/(?:postgres|postgresql):\/\/[^\s'"]+/i);
    if (pgMatch) {
      s = pgMatch[0];
    } else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && /@/.test(s)) {
      s = `postgresql://${s}`;
    }
  }

  return s;
}

const rawDatabaseUrl = process.env.DATABASE_URL;
const databaseUrl = rawDatabaseUrl ? sanitizeDatabaseUrl(rawDatabaseUrl) : "";
if (!databaseUrl) {
  console.log("[DB] DATABASE_URL not set — skipping schema sync.");
  process.exit(0);
}

try {
  const checkUrl = new URL(databaseUrl);
  if (!checkUrl.hostname || checkUrl.hostname === "base") {
    throw new Error(`Resolved invalid hostname "${checkUrl.hostname}"`);
  }
} catch (err) {
  const hasScheme = /^(?:postgres|postgresql):\/\//i.test(databaseUrl);
  console.error(
    `[DB] Invalid DATABASE_URL format (hasScheme=${hasScheme}, hasAt=${databaseUrl.includes("@")}, length=${databaseUrl.length}): ${err.message}. Check your Render DATABASE_URL environment variable (it should look like postgresql://user:password@host:5432/dbname).`
  );
  process.exit(1);
}

function getSslConfig(connectionString) {
  const lower = connectionString.toLowerCase();
  if (lower.includes("sslmode=disable")) return false;
  if (
    lower.includes("localhost") ||
    lower.includes("127.0.0.1") ||
    lower.includes("::1")
  ) {
    return lower.includes("sslmode=require") ? { rejectUnauthorized: false } : false;
  }
  return { rejectUnauthorized: false };
}

function normalizePoolConfig(connectionString) {
  const ssl = getSslConfig(connectionString);
  let normalizedUrl = connectionString;
  try {
    const parsed = new URL(connectionString);
    const mode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (mode && mode !== "disable" && mode !== "verify-full") {
      parsed.searchParams.delete("sslmode");
      normalizedUrl = parsed.toString();
    }
  } catch {
    // Keep raw connection string if URL parsing fails
  }
  return {
    connectionString: normalizedUrl,
    ssl,
    connectionTimeoutMillis: 15000,
  };
}

const pool = new Pool(normalizePoolConfig(databaseUrl));

const statements = [
  `CREATE TABLE IF NOT EXISTS video_jobs (
    id SERIAL PRIMARY KEY,
    youtube_url TEXT,
    title TEXT,
    original_title TEXT,
    original_description TEXT,
    description TEXT,
    tags TEXT,
    hashtags TEXT,
    thumbnail_url TEXT,
    selected_thumbnail_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    publish_mode TEXT DEFAULT 'manual',
    scheduled_at TEXT,
    platforms TEXT,
    error_message TEXT,
    progress INTEGER DEFAULT 0,
    video_path TEXT,
    duration INTEGER,
    quality TEXT,
    codec TEXT,
    mission_type TEXT DEFAULT 'normal',
    aspect_mode TEXT,
    clip_start_secs INTEGER,
    clip_max_secs INTEGER,
    audio_normalize TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP
  );`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS original_description TEXT;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS quality TEXT;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS codec TEXT;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS mission_type TEXT DEFAULT 'normal';`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS aspect_mode TEXT;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS clip_start_secs INTEGER;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS clip_max_secs INTEGER;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS audio_normalize TEXT;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS video_path TEXT;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS duration INTEGER;`,
  `ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS hashtags TEXT;`,

  `CREATE TABLE IF NOT EXISTS thumbnails (
    id SERIAL PRIMARY KEY,
    job_id INTEGER NOT NULL,
    variant_index INTEGER NOT NULL DEFAULT 0,
    image_url TEXT NOT NULL,
    label TEXT,
    is_selected BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,

  `CREATE TABLE IF NOT EXISTS api_tokens (
    id SERIAL PRIMARY KEY,
    platform TEXT NOT NULL,
    access_token TEXT NOT NULL,
    refresh_token TEXT,
    label TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,

  `CREATE TABLE IF NOT EXISTS channels (
    id SERIAL PRIMARY KEY,
    platform TEXT NOT NULL,
    channel_name TEXT NOT NULL,
    channel_id TEXT,
    thumbnail_url TEXT,
    subscriber_count INTEGER,
    token_id INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE channels ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;`,

  `CREATE TABLE IF NOT EXISTS publish_logs (
    id SERIAL PRIMARY KEY,
    job_id INTEGER NOT NULL,
    platform TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    platform_video_id TEXT,
    platform_url TEXT,
    error_message TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,

  `CREATE TABLE IF NOT EXISTS app_config (
    id SERIAL PRIMARY KEY,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS app_config_key_unique ON app_config (key);`,

  `CREATE TABLE IF NOT EXISTS live_broadcasts (
    id SERIAL PRIMARY KEY,
    channel_id INTEGER,
    youtube_broadcast_id TEXT,
    youtube_stream_id TEXT,
    title TEXT NOT NULL,
    description TEXT,
    privacy_status TEXT NOT NULL DEFAULT 'unlisted',
    latency_preference TEXT NOT NULL DEFAULT 'normal',
    enable_dvr BOOLEAN NOT NULL DEFAULT TRUE,
    made_for_kids BOOLEAN NOT NULL DEFAULT FALSE,
    scheduled_start_at TEXT,
    rtmp_url TEXT,
    stream_key TEXT,
    source_mode TEXT NOT NULL DEFAULT 'external',
    source_job_id INTEGER,
    source_url TEXT,
    loop_stream BOOLEAN NOT NULL DEFAULT FALSE,
    ffmpeg_mode TEXT NOT NULL DEFAULT 'copy',
    auto_thumbnail BOOLEAN NOT NULL DEFAULT FALSE,
    thumbnail_offset_secs INTEGER NOT NULL DEFAULT 10,
    thumbnail_status TEXT NOT NULL DEFAULT 'none',
    thumbnail_data_url TEXT,
    playlist_items_json TEXT,
    world_clock_config_json TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    feeder_status TEXT NOT NULL DEFAULT 'idle',
    auto_resume BOOLEAN NOT NULL DEFAULT FALSE,
    started_at TIMESTAMP,
    ended_at TIMESTAMP,
    error_message TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
  );`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS auto_thumbnail BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS thumbnail_offset_secs INTEGER NOT NULL DEFAULT 10;`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS thumbnail_status TEXT NOT NULL DEFAULT 'none';`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS thumbnail_data_url TEXT;`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS playlist_items_json TEXT;`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS world_clock_config_json TEXT;`,
  `ALTER TABLE live_broadcasts ADD COLUMN IF NOT EXISTS auto_resume BOOLEAN NOT NULL DEFAULT FALSE;`,
];

async function main() {
  console.log("[DB] Syncing PostgreSQL schema (non-interactive)...");
  const client = await pool.connect();
  try {
    for (const sql of statements) {
      await client.query(sql);
    }
    console.log("[DB] Schema sync complete.");
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[DB] Schema sync failed:", err);
  process.exit(1);
});
