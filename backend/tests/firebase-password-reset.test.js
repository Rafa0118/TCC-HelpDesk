const assert = require("node:assert/strict");
const { test } = require("node:test");
const { sendFirebasePasswordReset } = require("../services/firebase-password-reset");

test("native reset posts the required request to Firebase Auth", async () => {
  let request;
  const email = await sendFirebasePasswordReset({
    apiKey: "test-web-api-key",
    email: "person@example.com",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        status: 200,
        async json() {
          return { email: "person@example.com" };
        }
      };
    }
  });

  assert.equal(email, "person@example.com");
  assert.equal(
    request.url,
    "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=test-web-api-key"
  );
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers["Content-Type"], "application/json");
  assert.equal(request.options.headers["X-Firebase-Locale"], "pt-BR");
  assert.deepEqual(JSON.parse(request.options.body), {
    requestType: "PASSWORD_RESET",
    email: "person@example.com"
  });
});

test("native reset fails clearly when the Web API key is missing", async () => {
  await assert.rejects(
    sendFirebasePasswordReset({
      apiKey: "",
      email: "person@example.com",
      fetchImpl: async () => {
        throw new Error("Fetch should not run without an API key.");
      }
    }),
    { code: "FIREBASE_WEB_API_KEY_MISSING" }
  );
});

test("native reset preserves safe Firebase API error codes", async () => {
  await assert.rejects(
    sendFirebasePasswordReset({
      apiKey: "test-web-api-key",
      email: "person@example.com",
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        async json() {
          return { error: { message: "API_KEY_INVALID:private details" } };
        }
      })
    }),
    { code: "API_KEY_INVALID", status: 400 }
  );
});

test("native reset preserves Firebase Retry-After on rate-limit errors", async () => {
  await assert.rejects(
    sendFirebasePasswordReset({
      apiKey: "test-web-api-key",
      email: "person@example.com",
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        headers: { get: (name) => name.toLowerCase() === "retry-after" ? "37" : null },
        async json() {
          return { error: { message: "TOO_MANY_ATTEMPTS_TRY_LATER" } };
        }
      })
    }),
    (error) => {
      assert.equal(error.code, "TOO_MANY_ATTEMPTS_TRY_LATER");
      assert.equal(error.status, 429);
      assert.equal(error.service, "firebase-auth");
      assert.equal(error.retryAfter, 37);
      return true;
    }
  );
});

test("native reset maps network failures without exposing the underlying error", async () => {
  await assert.rejects(
    sendFirebasePasswordReset({
      apiKey: "test-web-api-key",
      email: "person@example.com",
      fetchImpl: async () => {
        throw new Error("secret-bearing connection details");
      }
    }),
    (error) => {
      assert.equal(error.code, "FIREBASE_AUTH_API_UNAVAILABLE");
      assert.equal(error.message.includes("secret-bearing"), false);
      return true;
    }
  );
});

test("native reset rejects a success response that does not confirm the requested email", async () => {
  await assert.rejects(
    sendFirebasePasswordReset({
      apiKey: "test-web-api-key",
      email: "person@example.com",
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() {
          return { email: "other@example.com" };
        }
      })
    }),
    { code: "FIREBASE_AUTH_INVALID_RESPONSE", status: 200 }
  );
});
