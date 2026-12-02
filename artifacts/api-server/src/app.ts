import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import session from "express-session";
import router from "./routes";
import { logger } from "./lib/logger";
import { existsSync } from "fs";
import * as crypto from "crypto";
import * as path from "path";
import * as url from "url";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    autoLogging: {
      ignore: (req) => {
        const pathname = req.url?.split("?")[0] || "";
        return (
          pathname.startsWith("/assets/") ||
          pathname === "/favicon.svg" ||
          pathname === "/_aistudio-iframe.js"
        );
      },
    },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.set("trust proxy", 1);

const allowedOrigins = [
  ...(process.env.REPLIT_DEV_DOMAIN
    ? [`https://${process.env.REPLIT_DEV_DOMAIN}`]
    : []),
  ...(process.env.APP_URL ? [process.env.APP_URL] : []),
  ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5000",
  "http://localhost:3001",
];
app.use(
  cors((req, callback) => {
    const origin = req.header("Origin");
    const host = req.header("X-Forwarded-Host") || req.header("Host");
    const proto =
      (req.header("X-Forwarded-Proto") || req.protocol || "https")
        .split(",")[0]
        .trim();
    const isSameOrigin = Boolean(
      origin &&
        host &&
        (origin === `${proto}://${host}` ||
          origin === `https://${host}` ||
          origin === `http://${host}`),
    );

    if (
      !origin ||
      isSameOrigin ||
      allowedOrigins.includes(origin) ||
      /^https:\/\/[a-z0-9.-]+\.(?:run\.app|onrender\.com)$/i.test(origin)
    ) {
      callback(null, { origin: true, credentials: true });
    } else {
      callback(new Error(`CORS: origin not allowed — ${origin}`));
    }
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session — used for settings auth gate
const sessionSecret =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
app.use(
  session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: "auto",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      sameSite: "lax",
    },
  }),
);
app.use((req, _res, next) => {
  const forwardedProto = req.header("X-Forwarded-Proto")?.split(",")[0]?.trim().toLowerCase();
  if (req.session && (req.secure || forwardedProto === "https")) {
    req.session.cookie.secure = true;
    req.session.cookie.sameSite = "none";
  }
  next();
});

app.use("/api", router);

app.use(
  "/api",
  (
    err: any,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    const causeMsg =
      err?.cause instanceof Error ? err.cause.message : undefined;
    logger.error({ err, causeMsg }, "Unhandled API route error");
    if (res.headersSent) return;
    res.status(err?.status || 500).json({
      error: causeMsg ? `${err.message}: ${causeMsg}` : (err?.message || "Internal server error"),
    });
  },
);

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const assetsDir = existsSync(path.resolve(process.cwd(), "artifacts/api-server/assets"))
  ? path.resolve(process.cwd(), "artifacts/api-server/assets")
  : path.resolve(__dirname, "..", "assets");

// Serve watermark logo and other assets so the frontend can preview them
app.use("/api/assets", express.static(assetsDir));

if (process.env.VITE_DEV_PROXY === "true") {
  // Optional dev proxy to separate Vite server
  const { createProxyMiddleware } = await import("http-proxy-middleware");
  const vitePort = process.env.VITE_PORT || "5000";
  const viteProxy = createProxyMiddleware({
    target: `http://localhost:${vitePort}`,
    changeOrigin: true,
    ws: true,
    logger: console,
  });
  app.use(viteProxy);
} else {
  const candidates = [
    path.resolve(process.cwd(), "artifacts/n3xus/dist/public"),
    path.resolve(__dirname, "..", "..", "n3xus", "dist", "public"),
  ];
  const frontendDir = candidates.find((dir) => existsSync(dir)) ?? candidates[0];

  if (existsSync(frontendDir)) {
    logger.info({ frontendDir }, "Serving frontend static files");
    app.use(
      express.static(frontendDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      }),
    );
    app.use("/assets", (_req, res) => {
      res.status(404).type("text/plain").send("Asset not found");
    });
    app.get("/{*splat}", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.sendFile(path.join(frontendDir, "index.html"));
    });
  } else {
    logger.warn({ frontendDir }, "Frontend dist not found — skipping static serving");
  }
}

export default app;
