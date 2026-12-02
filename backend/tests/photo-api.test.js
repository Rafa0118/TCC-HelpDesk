const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "core", "photo-api.js");
const source = fs.readFileSync(sourcePath, "utf8");
const apiConfigPath = path.join(__dirname, "..", "..", "js", "core", "api-config.js");
const apiConfigSource = fs.readFileSync(apiConfigPath, "utf8");

function loadApi(fetch) {
  const window = {
    HELPDESK_API_BASE_URL: "https://api.example/",
    FirebaseDB: {
      auth: {
        currentUser: {
          async getIdToken() {
            return "firebase-id-token";
          }
        }
      }
    }
  };
  const context = { window, fetch };
  vm.runInNewContext(apiConfigSource, context, { filename: apiConfigPath });
  vm.runInNewContext(source, context, { filename: sourcePath });
  return window.TicketPhotoApi;
}

test("frontend uploads only the image bytes with a Firebase bearer token", async () => {
  let request;
  const api = loadApi(async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      status: 201,
      async json() {
        return { bucket: "chamados", path: "uid/ticket/uuid.png" };
      }
    };
  });
  const file = { type: "image/png", size: 12, content: "binary" };
  const result = await api.upload("ticket-1", file);

  assert.equal(request.url, "https://api.example/api/storage/tickets/ticket-1/photo");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer firebase-id-token");
  assert.equal(request.options.headers["Content-Type"], "image/png");
  assert.equal(request.options.body, file);
  assert.deepEqual(result, { bucket: "chamados", path: "uid/ticket/uuid.png" });
});

test("frontend rejects unsupported and oversized images before making a request", async () => {
  let requests = 0;
  const api = loadApi(async () => {
    requests += 1;
    throw new Error("Fetch should not run");
  });

  await assert.rejects(api.upload("ticket-1", { type: "image/svg+xml", size: 100 }), /JPEG, PNG ou WebP/);
  await assert.rejects(api.upload("ticket-1", { type: "image/jpeg", size: 5 * 1024 * 1024 + 1 }), /no máximo 5 MB/);
  assert.equal(requests, 0);
});

test("frontend returns the temporary signed URL from the authenticated API", async () => {
  const api = loadApi(async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer firebase-id-token");
    return {
      ok: true,
      status: 200,
      async json() {
        return { url: "https://storage.example/signed", expiresIn: 300 };
      }
    };
  });

  assert.deepEqual(await api.getSignedPhoto("ticket-1"), {
    url: "https://storage.example/signed",
    expiresIn: 300
  });
});
