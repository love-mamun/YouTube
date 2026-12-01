import { createRequire } from "node:module";
import * as path from "node:path";
import type { Auth, drive_v3, youtube_v3 } from "googleapis";

const require = createRequire(import.meta.url);

let cachedCommon: {
  OAuth2Client: typeof Auth.OAuth2Client;
  JWT: typeof Auth.JWT;
} | null = null;
let cachedYoutubeCtor: (new (options: Record<string, unknown>) => youtube_v3.Youtube) | null = null;
let cachedDriveCtor: (new (options: Record<string, unknown>) => drive_v3.Drive) | null = null;

function getGoogleApisPackageDir(): string {
  return path.dirname(require.resolve("googleapis/package.json"));
}

function getCommonAuth() {
  if (!cachedCommon) {
    const gpDir = getGoogleApisPackageDir();
    const commonPath = require.resolve("googleapis-common", { paths: [gpDir] });
    cachedCommon = require(commonPath) as {
      OAuth2Client: typeof Auth.OAuth2Client;
      JWT: typeof Auth.JWT;
    };
  }
  return cachedCommon;
}

export function createOAuth2Client(
  clientId: string,
  clientSecret: string,
  redirectUri?: string
): Auth.OAuth2Client {
  const { OAuth2Client } = getCommonAuth();
  return redirectUri
    ? new OAuth2Client(clientId, clientSecret, redirectUri)
    : new OAuth2Client(clientId, clientSecret);
}

export function createJwtClient(opts: {
  email: string;
  key: string;
  scopes: string[];
}): Auth.JWT {
  const { JWT } = getCommonAuth();
  return new JWT({
    email: opts.email,
    key: opts.key,
    scopes: opts.scopes,
  });
}

export function createYouTubeClient(auth: Auth.OAuth2Client | Auth.JWT | string): youtube_v3.Youtube {
  if (!cachedYoutubeCtor) {
    const gpDir = getGoogleApisPackageDir();
    const mod = require(path.join(gpDir, "build/src/apis/youtube/v3.js")) as {
      youtube_v3: { Youtube: new (options: Record<string, unknown>) => youtube_v3.Youtube };
    };
    cachedYoutubeCtor = mod.youtube_v3.Youtube;
  }
  return new cachedYoutubeCtor({ auth });
}

export function createDriveClient(auth: Auth.OAuth2Client | Auth.JWT | string): drive_v3.Drive {
  if (!cachedDriveCtor) {
    const gpDir = getGoogleApisPackageDir();
    const mod = require(path.join(gpDir, "build/src/apis/drive/v3.js")) as {
      drive_v3: { Drive: new (options: Record<string, unknown>) => drive_v3.Drive };
    };
    cachedDriveCtor = mod.drive_v3.Drive;
  }
  return new cachedDriveCtor({ auth });
}
