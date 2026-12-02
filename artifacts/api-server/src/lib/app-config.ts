import { eq } from "drizzle-orm";
import { db, appConfigTable } from "@workspace/db";

export type ConfigSource = "db" | "env" | "none";

export interface ConfigLookupResult {
  value: string | undefined;
  source: ConfigSource;
  updatedAt: string | null;
}

/**
 * Get a config value — DB-stored Settings credential takes priority so users can
 * manage or override all secrets from Settings even when only DATABASE_URL is in env;
 * falls back cleanly to process.env[key] if unset in DB.
 */
export async function getConfig(key: string): Promise<string | undefined> {
  try {
    const [row] = await db
      .select({ value: appConfigTable.value })
      .from(appConfigTable)
      .where(eq(appConfigTable.key, key))
      .limit(1);
    const dbVal = row?.value?.trim();
    if (dbVal) return dbVal;
  } catch {
    /* ignore DB read failure during early boot or unit tests and fall back to env */
  }
  const envVal = process.env[key]?.trim();
  return envVal || undefined;
}

export async function getConfigWithSource(key: string): Promise<ConfigLookupResult> {
  try {
    const [row] = await db
      .select({ value: appConfigTable.value, updatedAt: appConfigTable.updatedAt })
      .from(appConfigTable)
      .where(eq(appConfigTable.key, key))
      .limit(1);
    const dbVal = row?.value?.trim();
    if (dbVal) {
      return {
        value: dbVal,
        source: "db",
        updatedAt:
          row.updatedAt instanceof Date
            ? row.updatedAt.toISOString()
            : typeof row.updatedAt === "string"
              ? row.updatedAt
              : null,
      };
    }
  } catch {
    /* ignore */
  }

  const envVal = process.env[key]?.trim();
  if (envVal) {
    return { value: envVal, source: "env", updatedAt: null };
  }

  return { value: undefined, source: "none", updatedAt: null };
}

export async function setConfig(key: string, value: string): Promise<void> {
  const trimmed = value.trim();
  if (!trimmed) return;
  const now = new Date();
  await db
    .insert(appConfigTable)
    .values({ key, value: trimmed, updatedAt: now })
    .onConflictDoUpdate({
      target: appConfigTable.key,
      set: { value: trimmed, updatedAt: now },
    });
}

export async function deleteConfig(key: string): Promise<void> {
  await db.delete(appConfigTable).where(eq(appConfigTable.key, key));
}
