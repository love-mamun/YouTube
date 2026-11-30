import test from "node:test";
import assert from "node:assert/strict";
import { validateKeepAliveUrl } from "./render-keepalive";

test("validateKeepAliveUrl normalizes public root Render URLs to /api/healthz", () => {
  const root = validateKeepAliveUrl("https://n3xus-studio.onrender.com");
  assert.equal(root.ok, true);
  if (root.ok) {
    assert.equal(root.normalizedUrl, "https://n3xus-studio.onrender.com/api/healthz");
  }

  const slash = validateKeepAliveUrl("https://n3xus-studio.onrender.com/");
  assert.equal(slash.ok, true);
  if (slash.ok) {
    assert.equal(slash.normalizedUrl, "https://n3xus-studio.onrender.com/api/healthz");
  }

  const explicit = validateKeepAliveUrl("https://n3xus-studio.onrender.com/custom/health");
  assert.equal(explicit.ok, true);
  if (explicit.ok) {
    assert.equal(explicit.normalizedUrl, "https://n3xus-studio.onrender.com/custom/health");
  }
});

test("validateKeepAliveUrl rejects localhost, private IPs, embedded credentials, and non-HTTP protocols", () => {
  assert.equal(validateKeepAliveUrl("").ok, false);
  assert.equal(validateKeepAliveUrl("http://localhost:3000").ok, false);
  assert.equal(validateKeepAliveUrl("http://127.0.0.1:3000/api/healthz").ok, false);
  assert.equal(validateKeepAliveUrl("https://192.168.1.50/api/healthz").ok, false);
  assert.equal(validateKeepAliveUrl("https://10.0.0.5/api/healthz").ok, false);
  assert.equal(validateKeepAliveUrl("https://user:pass@n3xus.onrender.com").ok, false);
  assert.equal(validateKeepAliveUrl("ftp://n3xus.onrender.com/api/healthz").ok, false);
  assert.equal(validateKeepAliveUrl("not-a-valid-url").ok, false);
});
