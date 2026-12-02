const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.resolve(__dirname, "../../js/core/firebase.js");
const source = fs.readFileSync(sourcePath, "utf8");
const apiConfigPath = path.resolve(__dirname, "../../js/core/api-config.js");
const apiConfigSource = fs.readFileSync(apiConfigPath, "utf8");

test("admin reset client preserves the source and retry details of HTTP 429", async () => {
  const app = {
    auth: () => ({
      currentUser: {
        async getIdToken() { return "test-id-token"; }
      }
    }),
    firestore: () => ({})
  };
  const firebase = {
    apps: [],
    initializeApp() { return app; }
  };
  const window = {
    location: {
      hostname: "localhost",
      origin: "http://localhost:5500"
    }
  };
  const fetchCalls = [];
  const fetch = async (url, options) => {
    fetchCalls.push({ url, options });
    return {
      ok: false,
      status: 429,
      headers: { get: (name) => name.toLowerCase() === "retry-after" ? "23" : null },
      async json() {
        return {
          error: "firebase_reset_rate_limited",
          message: "O Firebase limitou temporariamente os envios.",
          source: "firebase-auth",
          firebaseCode: "TOO_MANY_ATTEMPTS_TRY_LATER",
          requestId: "request-123",
          upstreamStatus: 400,
          retryAfter: 23
        };
      }
    };
  };

  const context = {
    firebase,
    fetch,
    window,
    localStorage: { setItem() {} },
    console
  };
  vm.runInNewContext(apiConfigSource, context, { filename: apiConfigPath });
  vm.runInNewContext(source, context, { filename: sourcePath });

  await assert.rejects(
    window.FirebaseDB.sendManagedUserPasswordReset("professor-uid"),
    (error) => {
      assert.equal(error.status, 429);
      assert.equal(error.code, "firebase_reset_rate_limited");
      assert.equal(error.source, "firebase-auth");
      assert.equal(error.firebaseCode, "TOO_MANY_ATTEMPTS_TRY_LATER");
      assert.equal(error.requestId, "request-123");
      assert.equal(error.upstreamStatus, 400);
      assert.equal(error.retryAfter, 23);
      return true;
    }
  );
  assert.equal(fetchCalls.length, 1);
  assert.equal(
    fetchCalls[0].url,
    "http://localhost:3000/api/admin/users/professor-uid/password-reset"
  );
  assert.equal(fetchCalls[0].options.method, "POST");
});
