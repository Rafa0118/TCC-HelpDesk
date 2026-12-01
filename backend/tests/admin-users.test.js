const assert = require("node:assert/strict");
const { afterEach, beforeEach, test } = require("node:test");
const { createApp } = require("../server");

let server;
let baseUrl;
let users;
let removedAccounts;
let emailService;
let auth;
let firebaseAuthRequests;
let firebaseAuthResponse;
let firebaseAuthFailure;
let firebaseAuthRetryAfter;
let firebaseAuthGate;
let logEntries;

beforeEach(async () => {
  users = {
    director: { tipo: "DIRECAO", email: "director@example.com" },
    professor: { tipo: "PROFESSOR", email: "professor@example.com" },
    technician: { role: "tecnico", email: "technician@example.com" }
  };
  removedAccounts = [];
  firebaseAuthRequests = [];
  firebaseAuthResponse = {
    ok: true,
    status: 200,
    body: { email: "professor@example.com" }
  };
  firebaseAuthFailure = null;
  firebaseAuthRetryAfter = null;
  firebaseAuthGate = null;
  logEntries = [];
  emailService = {
    getStatus: () => "unavailable",
    async sendPasswordReset() {
      throw new Error("SMTP must not be used by native password reset.");
    }
  };
  auth = {
    async verifyIdToken(token) {
      if (!["director-token", "professor-token", "technician-token"].includes(token)) {
        throw Object.assign(new Error("invalid token"), { code: "auth/invalid-id-token" });
      }
      return {
        uid: token === "director-token" ? "director" : (token === "professor-token" ? "professor" : "technician")
      };
    },
    async deleteUser(uid) {
      removedAccounts.push(uid);
    },
    async getUser(uid) {
      auth.lastLookedUpUid = uid;
      if (!users[uid]) throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
      return { uid, email: users[uid].email };
    }
  };
  const db = {
    collection(name) {
      assert.equal(name, "usuarios");
      return {
        doc(uid) {
          return {
            id: uid,
            async get() {
              return { exists: Boolean(users[uid]), data: () => users[uid] };
            },
            async delete() {
              delete users[uid];
            }
          };
        },
        async get() {
          return {
            docs: Object.entries(users).map(([id, profile]) => ({
              id,
              data: () => profile
            }))
          };
        }
      };
    }
  };
  server = createApp({
    auth,
    db,
    emailService,
    firebaseWebApiKey: "test-web-api-key",
    fetchImpl: async (url, options) => {
      firebaseAuthRequests.push({ url, options });
      if (firebaseAuthGate) await firebaseAuthGate;
      if (firebaseAuthFailure) throw firebaseAuthFailure;
      return {
        ok: firebaseAuthResponse.ok,
        status: firebaseAuthResponse.status,
        headers: {
          get(name) {
            return name.toLowerCase() === "retry-after" ? firebaseAuthRetryAfter : null;
          }
        },
        async json() {
          return firebaseAuthResponse.body;
        }
      };
    },
    allowedOrigins: new Set(["http://localhost:5500"]),
    logger: {
      error(...entry) { logEntries.push({ level: "error", entry }); },
      warn(...entry) { logEntries.push({ level: "warn", entry }); }
    }
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

function headers(token) {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    Origin: "http://localhost:5500"
  };
}

test("user removal requires an authenticated director", async () => {
  const anonymous = await fetch(`${baseUrl}/api/admin/users/professor`, {
    method: "DELETE",
    headers: headers()
  });
  assert.equal(anonymous.status, 401);

  const professor = await fetch(`${baseUrl}/api/admin/users/technician`, {
    method: "DELETE",
    headers: headers("professor-token")
  });
  assert.equal(professor.status, 403);
  assert.deepEqual(removedAccounts, []);

  const reset = await fetch(`${baseUrl}/api/admin/users/technician/password-reset`, {
    method: "POST",
    headers: headers("professor-token")
  });
  assert.equal(reset.status, 403);
  assert.equal(firebaseAuthRequests.length, 0);

  const unauthenticatedReset = await fetch(`${baseUrl}/api/admin/users/technician/password-reset`, {
    method: "POST",
    headers: headers()
  });
  assert.equal(unauthenticatedReset.status, 401);

  const invalidTokenReset = await fetch(`${baseUrl}/api/admin/users/technician/password-reset`, {
    method: "POST",
    headers: headers("invalid-token")
  });
  assert.equal(invalidTokenReset.status, 401);

  const technicianReset = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("technician-token")
  });
  assert.equal(technicianReset.status, 403);
  assert.equal(firebaseAuthRequests.length, 0);
});

test("director removes a Firebase account and its Firestore profile", async () => {
  const response = await fetch(`${baseUrl}/api/admin/users/professor`, {
    method: "DELETE",
    headers: headers("director-token")
  });
  assert.equal(response.status, 200);
  assert.deepEqual(removedAccounts, ["professor"]);
  assert.equal(users.professor, undefined);
});

test("a director cannot remove their own account", async () => {
  users = {
    director: { tipo: "DIRECAO" }
  };
  const response = await fetch(`${baseUrl}/api/admin/users/director`, {
    method: "DELETE",
    headers: headers("director-token")
  });
  assert.equal(response.status, 400);
  assert.deepEqual(removedAccounts, []);
});

test("director reset uses the Admin-verified recipient email and native Firebase Auth", async () => {
  const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: { ...headers("director-token"), "Content-Type": "application/json" },
    body: JSON.stringify({ email: "attacker@example.com" })
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.message, "Link de redefinição enviado ao e-mail cadastrado.");
  assert.match(result.requestId, /^[0-9a-f-]{36}$/i);
  assert.equal(auth.lastLookedUpUid, "professor");
  assert.equal(firebaseAuthRequests.length, 1);
  const [request] = firebaseAuthRequests;
  assert.equal(request.url, "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=test-web-api-key");
  assert.equal(request.options.method, "POST");
  assert.deepEqual(JSON.parse(request.options.body), {
    requestType: "PASSWORD_RESET",
    email: "professor@example.com"
  });
  assert.equal(emailService.lastCall, undefined);
});

test("native Firebase reset succeeds when SMTP is unavailable", async () => {
  const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).message, "Link de redefinição enviado ao e-mail cadastrado.");
  assert.equal(emailService.lastCall, undefined);
});

test("native Firebase reset maps a rejected API key to a configuration error", async () => {
  firebaseAuthResponse = {
    ok: false,
    status: 400,
    body: { error: { message: "API_KEY_INVALID" } }
  };
  const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, "firebase_reset_configuration_invalid");
});

test("native Firebase rate limits return HTTP 429", async () => {
  firebaseAuthRetryAfter = "42";
  firebaseAuthResponse = {
    ok: false,
    status: 400,
    body: { error: { message: "TOO_MANY_ATTEMPTS_TRY_LATER" } }
  };
  const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "42");
  const result = await response.json();
  assert.equal(result.error, "firebase_reset_rate_limited");
  assert.equal(result.source, "firebase-auth");
  assert.equal(result.firebaseCode, "TOO_MANY_ATTEMPTS_TRY_LATER");
  assert.equal(result.upstreamStatus, 400);
  assert.equal(result.retryAfter, 42);
  assert.match(result.requestId, /^[0-9a-f-]{36}$/i);
  assert.equal(logEntries.at(-1).entry[1].service, "firebase-auth");
  assert.equal(logEntries.at(-1).entry[1].status, 400);
});

test("backend IP limit identifies its own 429 source and retry window", async () => {
  for (let count = 0; count < 10; count += 1) {
    const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
      method: "POST",
      headers: headers()
    });
    assert.equal(response.status, 401);
  }

  const limited = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers()
  });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  const result = await limited.json();
  assert.equal(result.error, "too_many_requests");
  assert.equal(result.source, "backend-ip-limit");
  assert.equal(result.retryAfter, Number(limited.headers.get("Retry-After")));
  assert.equal(logEntries.at(-1).entry[1].service, "express-rate-limit");
  assert.equal(logEntries.at(-1).entry[1].scope, "ip");
});

test("director-recipient limit is applied after authorization", async () => {
  for (let count = 0; count < 5; count += 1) {
    const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
      method: "POST",
      headers: headers("director-token")
    });
    assert.equal(response.status, 200);
  }

  const limited = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(limited.status, 429);
  const result = await limited.json();
  assert.equal(result.error, "director_recipient_rate_limited");
  assert.equal(result.source, "backend-director-recipient-limit");
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  assert.equal(firebaseAuthRequests.length, 5);
  assert.equal(logEntries.at(-1).entry[1].scope, "director-recipient");
});

test("simultaneous duplicate reset requests only send one Firebase request", async () => {
  let releaseFirebaseRequest;
  firebaseAuthGate = new Promise((resolve) => {
    releaseFirebaseRequest = resolve;
  });

  const firstRequest = fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  while (firebaseAuthRequests.length === 0) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  const duplicate = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).source, "duplicate-request");
  assert.equal(firebaseAuthRequests.length, 1);

  releaseFirebaseRequest();
  const completed = await firstRequest;
  assert.equal(completed.status, 200);
});

test("native Firebase network failures return HTTP 503", async () => {
  firebaseAuthFailure = new Error("network details are not returned");
  const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "firebase_auth_unavailable");
});

test("native Firebase reports missing recipients without claiming success", async () => {
  firebaseAuthResponse = {
    ok: false,
    status: 400,
    body: { error: { message: "EMAIL_NOT_FOUND" } }
  };
  const response = await fetch(`${baseUrl}/api/admin/users/professor/password-reset`, {
    method: "POST",
    headers: headers("director-token")
  });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "user_not_found");
});
