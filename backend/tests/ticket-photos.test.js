const assert = require("node:assert/strict");
const { afterEach, beforeEach, test } = require("node:test");
const { createApp } = require("../server");

const allowedOrigins = new Set(["http://localhost:5500"]);
let server;
let baseUrl;
let profiles;
let tickets;
let storageCalls;
let logger;
let bucketPublic;

beforeEach(async () => {
  profiles = {
    professor: { tipo: "PROFESSOR" },
    otherProfessor: { role: "professor" },
    technician: { tipo: "TECNICO" },
    director: { tipo: "DIRECAO" }
  };
  tickets = {
    ticket1: {
      usuarioId: "professor",
      photoBucket: "chamados",
      photoPath: "professor/ticket1/123e4567-e89b-42d3-a456-426614174000.jpg"
    },
    ticket2: { usuarioId: "otherProfessor", photoPath: "" }
  };
  storageCalls = [];
  bucketPublic = false;
  logger = { error() {}, warn() {} };
  const auth = {
    async verifyIdToken(token) {
      const users = {
        "professor-token": "professor",
        "other-professor-token": "otherProfessor",
        "technician-token": "technician",
        "director-token": "director"
      };
      if (!users[token]) throw Object.assign(new Error("invalid token"), { code: "auth/invalid-id-token" });
      return { uid: users[token] };
    }
  };
  const db = {
    collection(name) {
      const collection = {
        doc(id) {
          return {
            id,
            async get() {
              const record = (name === "usuarios" ? profiles : tickets)[id];
              return { exists: Boolean(record), data: () => record };
            }
          };
        }
      };
      collection.limit = () => ({
        async get() {
          return { docs: [] };
        }
      });
      return collection;
    },
    async runTransaction(callback) {
      return callback({
        async get(reference) {
          const record = tickets[reference.id];
          return { exists: Boolean(record), data: () => record };
        },
        update(reference, changes) {
          tickets[reference.id] = { ...tickets[reference.id], ...changes };
        }
      });
    }
  };
  const storage = {
    storage: {
      from(bucket) {
        return {
          async upload(path, file, options) {
            storageCalls.push({ operation: "upload", bucket, path, size: file.length, options });
            return { data: { path }, error: null };
          },
          async remove(paths) {
            storageCalls.push({ operation: "remove", bucket, paths });
            return { data: paths, error: null };
          },
          async createSignedUrl(path, expiresIn) {
            storageCalls.push({ operation: "sign", bucket, path, expiresIn });
            return { data: { signedUrl: "https://storage.example/signed?token=temporary" }, error: null };
          }
        };
      },
      async getBucket(bucket) {
        assert.equal(bucket, "chamados");
        return { data: { public: bucketPublic }, error: null };
      }
    }
  };
  server = createApp({
    auth,
    db,
    emailService: { getStatus: () => "unconfigured", sendPasswordReset: async () => {} },
    storage,
    bucket: "chamados",
    continueUrl: "http://localhost:5500/login.html",
    allowedOrigins,
    supabaseStatus: "configured",
    logger
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

function headers(token, extra = {}) {
  return {
    Authorization: token ? `Bearer ${token}` : "",
    Origin: "http://localhost:5500",
    ...extra
  };
}

test("professor uploads validated image to a server-generated private path", async () => {
  tickets.ticket1.photoPath = "";
  tickets.ticket1.photoBucket = "";
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const response = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    method: "POST",
    headers: headers("professor-token", { "Content-Type": "image/png" }),
    body: png
  });

  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.bucket, "chamados");
  assert.match(result.path, /^professor\/ticket1\/[0-9a-f-]{36}\.png$/);
  assert.equal(storageCalls[0].operation, "upload");
  assert.equal(storageCalls[0].options.upsert, false);
  assert.equal(storageCalls[0].options.contentType, "image/png");
  assert.equal(tickets.ticket1.photoPath, result.path);
  assert.equal(tickets.ticket1.photoBucket, "chamados");
});

test("upload rejects unsupported content and non-professor roles", async () => {
  const badImage = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    method: "POST",
    headers: headers("professor-token", { "Content-Type": "image/png" }),
    body: Buffer.alloc(20, 1)
  });
  assert.equal(badImage.status, 400);

  const validPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const technicianUpload = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    method: "POST",
    headers: headers("technician-token", { "Content-Type": "image/png" }),
    body: validPng
  });
  assert.equal(technicianUpload.status, 403);
  assert.equal(storageCalls.length, 0);
});

test("upload refuses to use a bucket configured as public", async () => {
  tickets.ticket1.photoPath = "";
  tickets.ticket1.photoBucket = "";
  bucketPublic = true;
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const response = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    method: "POST",
    headers: headers("professor-token", { "Content-Type": "image/png" }),
    body: png
  });

  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "bucket_not_private");
  assert.equal(storageCalls.length, 0);
});

test("professor cannot upload a photo to another user's ticket", async () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const response = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    method: "POST",
    headers: headers("other-professor-token", { "Content-Type": "image/png" }),
    body: png
  });

  assert.equal(response.status, 403);
  assert.equal(storageCalls.length, 0);
});

test("photo read requires a verified token and blocks professors from other users' tickets", async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`);
  assert.equal(unauthenticated.status, 401);

  const denied = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    headers: headers("other-professor-token")
  });
  assert.equal(denied.status, 403);
  assert.equal(storageCalls.length, 0);
});

test("CORS allows the Firebase authorization preflight for photo uploads", async () => {
  const response = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:5500",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type"
    }
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5500");
  assert.match(response.headers.get("access-control-allow-headers"), /authorization/i);
});

test("professor can request a signed URL for their own photo", async () => {
  const response = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    headers: headers("professor-token")
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).expiresIn, 300);
});

test("authorized technician receives a five-minute signed URL", async () => {
  const response = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    headers: headers("technician-token")
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    url: "https://storage.example/signed?token=temporary",
    expiresIn: 300
  });
  assert.deepEqual(storageCalls[0], {
    operation: "sign",
    bucket: "chamados",
    path: "professor/ticket1/123e4567-e89b-42d3-a456-426614174000.jpg",
    expiresIn: 300
  });
});

test("director may view an authorized ticket photo and a missing photo is distinct", async () => {
  const allowed = await fetch(`${baseUrl}/api/storage/tickets/ticket1/photo`, {
    headers: headers("director-token")
  });
  assert.equal(allowed.status, 200);

  const missing = await fetch(`${baseUrl}/api/storage/tickets/ticket2/photo`, {
    headers: headers("director-token")
  });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error, "photo_not_found");
});

test("health endpoint verifies private Supabase bucket access without exposing credentials", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.status, "degraded");
  assert.deepEqual(health.services, {
    firebase: "available",
    firestore: "available",
    smtp: "unconfigured",
    supabase: "available"
  });

  bucketPublic = true;
  const publicBucketResponse = await fetch(`${baseUrl}/api/health`);
  assert.equal((await publicBucketResponse.json()).services.supabase, "unavailable");
});
