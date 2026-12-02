import { Router, type IRouter } from "express";
import { createOAuth2Client, createYouTubeClient } from "../lib/google-clients";
import { eq, and } from "drizzle-orm";
import { db, apiTokensTable, channelsTable } from "@workspace/db";
import { logger } from "../lib/logger";
import { getConfig } from "../lib/app-config";
import {
  clearGDriveOAuthTokens,
  getGDriveOAuthUrl,
  handleGDriveOAuthCallback,
} from "../lib/cloud-storage";

const router: IRouter = Router();

function getRequestOrigin(req?: {
  protocol?: string;
  get: (name: string) => string | undefined;
}): string | null {
  if (!req) return null;
  const host = req.get("x-forwarded-host") || req.get("host");
  if (!host) return null;
  const proto = (req.get("x-forwarded-proto") || req.protocol || "https")
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

async function getOAuthClient(req?: {
  protocol?: string;
  get: (name: string) => string | undefined;
}) {
  const clientId = (await getConfig("YOUTUBE_CLIENT_ID"))?.trim();
  const clientSecret = (await getConfig("YOUTUBE_CLIENT_SECRET"))?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      "YouTube credentials are not configured. Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in Settings.",
    );
  }

  const configuredAppUrl = (await getConfig("APP_URL"))?.trim();
  const domains = process.env.REPLIT_DOMAINS?.split(",") ?? [];
  const primaryDomain = domains[0];
  const rawBase =
    configuredAppUrl ||
    process.env.RENDER_EXTERNAL_URL ||
    getRequestOrigin(req) ||
    (primaryDomain ? `https://${primaryDomain}` : "http://localhost:3000");
  const redirectBase = rawBase.replace(/\/+$/, "");

  return createOAuth2Client(
    clientId,
    clientSecret,
    `${redirectBase}/api/auth/youtube/callback`,
  );
}

function extractOAuthErrorReason(err: unknown): string {
  const anyErr = err as {
    message?: string;
    response?: {
      data?: {
        error_description?: string;
        error?: string | { message?: string };
      };
    };
  };
  const apiDesc = anyErr?.response?.data?.error_description;
  const apiErr = anyErr?.response?.data?.error;
  const apiMsg = typeof apiErr === "string" ? apiErr : apiErr?.message;
  return apiDesc || apiMsg || anyErr?.message || "Unknown OAuth error";
}

// ── Step 1: Start OAuth flow ─────────────────────────────────────────────────
router.get("/auth/youtube", async (req, res): Promise<void> => {
  try {
    const oauth2Client = await getOAuthClient(req);
    const scopes = [
      "https://www.googleapis.com/auth/youtube",
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
    ];
    const url = oauth2Client.generateAuthUrl({
      access_type: "offline",
      scope: scopes,
      prompt: "consent",
    });
    res.redirect(url);
  } catch (err) {
    logger.error({ err }, "YouTube OAuth init failed");
    res.status(500).json({ error: err instanceof Error ? err.message : "OAuth init failed" });
  }
});

// ── Step 2: OAuth callback — exchange code, store new channel ───────────────
router.get("/auth/youtube/callback", async (req, res): Promise<void> => {
  const oauthError = req.query.error as string | undefined;
  if (oauthError) {
    const reason = String(req.query.error_description || oauthError);
    logger.warn({ oauthError, reason }, "YouTube OAuth denied by Google");
    res.redirect(`/settings?oauth=youtube_error&reason=${encodeURIComponent(reason)}`);
    return;
  }

  const code = req.query.code as string;
  if (!code) {
    res.redirect(
      `/settings?oauth=youtube_error&reason=${encodeURIComponent("Missing OAuth authorization code from Google.")}`,
    );
    return;
  }

  try {
    const oauth2Client = await getOAuthClient(req);
    const { tokens } = await oauth2Client.getToken(code);
    if (!tokens.access_token) {
      throw new Error("Google did not return an access token.");
    }
    oauth2Client.setCredentials(tokens);

    const yt = createYouTubeClient(oauth2Client);
    const channelRes = await yt.channels.list({
      part: ["snippet", "statistics"],
      mine: true,
    });

    const channel = channelRes.data.items?.[0];
    const channelName = channel?.snippet?.title ?? "My YouTube Channel";
    const channelId = channel?.id ?? "";
    const thumbnailUrl = channel?.snippet?.thumbnails?.default?.url ?? null;
    const subscriberCount = channel?.statistics?.subscriberCount
      ? parseInt(channel.statistics.subscriberCount, 10)
      : null;

    // Check if this channel is already connected (match by channelId)
    const existingChannel = channelId
      ? await db
          .select()
          .from(channelsTable)
          .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.channelId, channelId)))
          .limit(1)
      : [];

    let tokenId: number;

    if (existingChannel.length > 0 && existingChannel[0].tokenId) {
      // Update the existing token for this channel
      const [updatedToken] = await db
        .update(apiTokensTable)
        .set({
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? undefined,
          label: channelName,
          isActive: true,
        })
        .where(eq(apiTokensTable.id, existingChannel[0].tokenId))
        .returning();

      if (updatedToken) {
        tokenId = updatedToken.id;
      } else {
        const [newToken] = await db
          .insert(apiTokensTable)
          .values({
            platform: "youtube",
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token ?? null,
            label: channelName,
            isActive: true,
          })
          .returning();
        tokenId = newToken.id;
      }

      await db
        .update(channelsTable)
        .set({ channelName, thumbnailUrl, subscriberCount, tokenId, isActive: true })
        .where(eq(channelsTable.id, existingChannel[0].id));
    } else if (existingChannel.length > 0) {
      const [newToken] = await db
        .insert(apiTokensTable)
        .values({
          platform: "youtube",
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? null,
          label: channelName,
          isActive: true,
        })
        .returning();
      tokenId = newToken.id;

      await db
        .update(channelsTable)
        .set({ channelName, thumbnailUrl, subscriberCount, tokenId, isActive: true })
        .where(eq(channelsTable.id, existingChannel[0].id));
    } else {
      // New channel — insert fresh token + channel row
      const [newToken] = await db
        .insert(apiTokensTable)
        .values({
          platform: "youtube",
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? null,
          label: channelName,
          isActive: true,
        })
        .returning();
      tokenId = newToken.id;

      // First channel added becomes the default
      const existingCount = await db
        .select()
        .from(channelsTable)
        .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.isActive, true)));
      const isFirst = existingCount.length === 0;

      await db.insert(channelsTable).values({
        platform: "youtube",
        channelId,
        channelName,
        thumbnailUrl,
        subscriberCount,
        tokenId,
        isDefault: isFirst,
        isActive: true,
      });
    }

    logger.info({ channelName, channelId }, "YouTube channel connected");
    res.redirect("/settings?oauth=youtube_connected");
  } catch (err) {
    const reason = extractOAuthErrorReason(err);
    logger.error({ err, reason }, "YouTube OAuth callback failed");
    res.redirect(`/settings?oauth=youtube_error&reason=${encodeURIComponent(reason)}`);
  }
});

// ── List all connected YouTube channels ──────────────────────────────────────
router.get("/auth/youtube/channels", async (_req, res): Promise<void> => {
  const channels = await db
    .select()
    .from(channelsTable)
    .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.isActive, true)));
  res.json(channels);
});

// ── Set a channel as default ─────────────────────────────────────────────────
router.post("/auth/youtube/channels/:id/default", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  await db
    .update(channelsTable)
    .set({ isDefault: false })
    .where(eq(channelsTable.platform, "youtube"));

  await db
    .update(channelsTable)
    .set({ isDefault: true })
    .where(eq(channelsTable.id, id));

  res.json({ ok: true });
});

// ── Disconnect a specific channel ────────────────────────────────────────────
router.delete("/auth/youtube/channels/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [ch] = await db
    .select()
    .from(channelsTable)
    .where(eq(channelsTable.id, id))
    .limit(1);

  if (!ch) { res.status(404).json({ error: "Channel not found" }); return; }

  await db.update(channelsTable).set({ isActive: false }).where(eq(channelsTable.id, id));
  if (ch.tokenId) {
    await db.update(apiTokensTable).set({ isActive: false }).where(eq(apiTokensTable.id, ch.tokenId));
  }

  // If this was the default, promote another channel
  if (ch.isDefault) {
    const [next] = await db
      .select()
      .from(channelsTable)
      .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.isActive, true)))
      .limit(1);
    if (next) {
      await db.update(channelsTable).set({ isDefault: true }).where(eq(channelsTable.id, next.id));
    }
  }

  res.sendStatus(204);
});

// ── Status check (backward-compat — returns the default channel) ─────────────
router.get("/auth/youtube/status", async (_req, res): Promise<void> => {
  const channels = await db
    .select()
    .from(channelsTable)
    .where(and(eq(channelsTable.platform, "youtube"), eq(channelsTable.isActive, true)));

  const def = channels.find((c) => c.isDefault) ?? channels[0] ?? null;

  const [token] = def?.tokenId
    ? await db.select().from(apiTokensTable).where(eq(apiTokensTable.id, def.tokenId)).limit(1)
    : [];

  const clientId = await getConfig("YOUTUBE_CLIENT_ID");
  const clientSecret = await getConfig("YOUTUBE_CLIENT_SECRET");

  res.json({
    connected: channels.length > 0,
    channelCount: channels.length,
    credentialsConfigured: !!(clientId && clientSecret),
    channelName: def?.channelName ?? null,
    channelId: def?.channelId ?? null,
    subscriberCount: def?.subscriberCount ?? null,
    thumbnailUrl: def?.thumbnailUrl ?? null,
  });
});

// ── Legacy disconnect all ────────────────────────────────────────────────────
router.delete("/auth/youtube", async (_req, res): Promise<void> => {
  await db.update(apiTokensTable).set({ isActive: false }).where(eq(apiTokensTable.platform, "youtube"));
  await db.update(channelsTable).set({ isActive: false }).where(eq(channelsTable.platform, "youtube"));
  res.sendStatus(204);
});

// ── Google Drive Cloud Storage OAuth ─────────────────────────────────────────
router.get("/auth/gdrive", async (req, res): Promise<void> => {
  try {
    const url = await getGDriveOAuthUrl(req);
    res.redirect(url);
  } catch (err) {
    logger.error({ err }, "Google Drive OAuth init failed");
    res.status(500).json({ error: err instanceof Error ? err.message : "Google Drive OAuth init failed" });
  }
});

router.get("/auth/gdrive/callback", async (req, res): Promise<void> => {
  const oauthError = req.query.error as string | undefined;
  if (oauthError) {
    const reason = String(req.query.error_description || oauthError);
    res.redirect(`/settings?oauth=gdrive_error&reason=${encodeURIComponent(reason)}`);
    return;
  }
  const code = req.query.code as string;
  if (!code) {
    res.redirect(
      `/settings?oauth=gdrive_error&reason=${encodeURIComponent("Missing Google Drive authorization code.")}`
    );
    return;
  }
  try {
    await handleGDriveOAuthCallback(code, req);
    res.redirect("/settings?oauth=gdrive_connected");
  } catch (err) {
    const reason = extractOAuthErrorReason(err);
    logger.error({ err, reason }, "Google Drive OAuth callback failed");
    res.redirect(`/settings?oauth=gdrive_error&reason=${encodeURIComponent(reason)}`);
  }
});

router.delete("/auth/gdrive", async (_req, res): Promise<void> => {
  await clearGDriveOAuthTokens();
  res.sendStatus(204);
});

export default router;
