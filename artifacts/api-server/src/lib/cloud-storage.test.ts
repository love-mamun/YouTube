import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCloudObjectKey,
  defaultCloudStorageConfig,
  extractDriveFolderId,
  isCloudStorageReady,
  maskCloudStorageStatus,
  maskSecretTail,
  normalizeR2Endpoint,
  parseServiceAccountJson,
  validateAndMergeCloudStorageConfig,
  validateCloudEndpointUrl,
} from "./cloud-storage";

test("normalizeR2Endpoint derives R2 endpoint from account ID or validates full URL", () => {
  assert.equal(
    normalizeR2Endpoint("abcdef0123456789abcdef0123456789"),
    "https://abcdef0123456789abcdef0123456789.r2.cloudflarestorage.com"
  );
  assert.equal(
    normalizeR2Endpoint("https://myacct.r2.cloudflarestorage.com/"),
    "https://myacct.r2.cloudflarestorage.com"
  );
  assert.equal(normalizeR2Endpoint("http://127.0.0.1:9000"), "");
});

test("validateCloudEndpointUrl rejects private/loopback SSRF targets and accepts public S3 URLs", () => {
  assert.equal(validateCloudEndpointUrl("https://169.254.169.254/latest").ok, false);
  assert.equal(validateCloudEndpointUrl("http://localhost:9000").ok, false);
  assert.equal(validateCloudEndpointUrl("https://192.168.1.25").ok, false);
  assert.equal(validateCloudEndpointUrl("https://10.0.0.5").ok, false);

  const okRes = validateCloudEndpointUrl("https://s3.us-west-004.backblazeb2.com/");
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.url, "https://s3.us-west-004.backblazeb2.com");
  }
});

test("extractDriveFolderId extracts folder IDs from full Google Drive URLs or raw IDs", () => {
  assert.equal(
    extractDriveFolderId("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWx?usp=sharing"),
    "1AbCdEfGhIjKlMnOpQrStUvWx"
  );
  assert.equal(extractDriveFolderId("1XyZ_0987654321AbCd"), "1XyZ_0987654321AbCd");
  assert.equal(extractDriveFolderId("   "), "");
});

test("parseServiceAccountJson validates Google Service Account keys", () => {
  assert.equal(parseServiceAccountJson("not-json").ok, false);
  assert.equal(parseServiceAccountJson('{"type":"installed"}').ok, false);
  const valid = parseServiceAccountJson(
    JSON.stringify({
      type: "service_account",
      client_email: "n3xus@my-project.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n",
    })
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.clientEmail, "n3xus@my-project.iam.gserviceaccount.com");
  }
});

test("validateAndMergeCloudStorageConfig preserves existing secrets when omitted and masks output", () => {
  const first = validateAndMergeCloudStorageConfig(
    {
      provider: "r2",
      accountId: "acc1234567890",
      bucket: "n3xus-media",
      accessKeyId: "AKIA1234567890ABCD",
      secretAccessKey: "super-secret-r2-key-value",
      offloadAfterProcess: true,
      deleteAfterPublish: false,
    },
    defaultCloudStorageConfig()
  );
  assert.equal(first.ok, true);
  if (!first.ok) return;

  assert.equal(first.config.endpoint, "https://acc1234567890.r2.cloudflarestorage.com");
  assert.equal(first.config.region, "auto");

  // Second save toggles deleteAfterPublish without re-sending secretAccessKey
  const second = validateAndMergeCloudStorageConfig(
    {
      provider: "r2",
      accountId: "acc1234567890",
      bucket: "n3xus-media",
      deleteAfterPublish: true,
    },
    first.config
  );
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.config.secretAccessKey, "super-secret-r2-key-value");
  assert.equal(second.config.deleteAfterPublish, true);

  const masked = maskCloudStorageStatus(second.config, null, false);
  assert.equal(masked.configured, true);
  assert.equal(masked.hasSecretAccessKey, true);
  assert.equal(masked.maskedAccessKeyId, maskSecretTail("AKIA1234567890ABCD"));
  assert.equal(JSON.stringify(masked).includes("super-secret-r2-key-value"), false);
});

test("isCloudStorageReady checks OAuth tokens for Google Drive OAuth mode", () => {
  const cfg = {
    ...defaultCloudStorageConfig(),
    provider: "gdrive" as const,
    gdriveAuthMode: "oauth" as const,
  };
  assert.equal(isCloudStorageReady(cfg, null), false);
  assert.equal(
    isCloudStorageReady(cfg, {
      accessToken: "ya29.test",
      refreshToken: "1//refresh",
      email: "user@gmail.com",
      updatedAt: new Date().toISOString(),
    }),
    true
  );
});

test("buildCloudObjectKey sanitizes prefix and filename", () => {
  const key = buildCloudObjectKey("/my-folder/sub/", 42, "4k test video.mp4");
  assert.match(key, /^my-folder\/sub\/job-42-\d+-4k-test-video\.mp4$/);
});
