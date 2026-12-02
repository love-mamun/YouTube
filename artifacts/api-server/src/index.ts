import app from "./app";
import { ensureSchema } from "@workspace/db";
import { logger } from "./lib/logger";
import { startCleanupScheduler } from "./lib/cleanup-scheduler";
import { startScheduledPublishLoop } from "./lib/publish-scheduler";
import { resumeStuckJobs } from "./lib/video-processor";
import { seedSettingsPassword } from "./routes/auth";
import { syncCookiesFromDb, syncVideoStoreDirFromDb } from "./lib/ytdlp-config";
import { startRenderKeepAliveScheduler } from "./lib/render-keepalive";
import { startDirectPublishSchedulers } from "./lib/direct-publisher";
import {
  resumeAutoStartLiveBroadcasts,
  startLiveAutoRefreshScheduler,
} from "./lib/youtube-live";

const rawPort = process.env["PORT"] || "3000";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function startServer() {
  try {
    await ensureSchema();
    await syncCookiesFromDb().catch((err) =>
      logger.warn({ err }, "syncCookiesFromDb failed on startup")
    );
    await syncVideoStoreDirFromDb().catch((err) =>
      logger.warn({ err }, "syncVideoStoreDirFromDb failed on startup")
    );
    await seedSettingsPassword().catch((err) =>
      logger.error({ err }, "seedSettingsPassword failed on startup")
    );
  } catch (err) {
    logger.error({ err }, "ensureSchema failed on startup");
  }

  app.listen(port, "0.0.0.0", (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
    startCleanupScheduler();
    startScheduledPublishLoop();
    startRenderKeepAliveScheduler().catch((err) =>
      logger.error({ err }, "startRenderKeepAliveScheduler failed on startup")
    );
    startDirectPublishSchedulers().catch((err) =>
      logger.error({ err }, "startDirectPublishSchedulers failed on startup")
    );
    resumeStuckJobs().catch((err) =>
      logger.error({ err }, "resumeStuckJobs failed on startup")
    );
    startLiveAutoRefreshScheduler();
    setTimeout(() => {
      resumeAutoStartLiveBroadcasts().catch((err) =>
        logger.warn({ err }, "resumeAutoStartLiveBroadcasts failed on startup")
      );
    }, 6000);
  });
}

void startServer();
