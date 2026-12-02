const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, beforeEach, test } = require("node:test");
const { createApp, getStartupDiagnostic, readConfig } = require("../server");
const {
  assertFirebaseProject,
  resolveServiceAccountPath,
  parseServiceAccountBase64
} = require("../config/firebase-admin");
const {
  createEmailService,
  ensureEmailServiceConnected,
  renderPasswordResetEmail
} = require("../services/email-service");
const { cert, initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

const continueUrl = "http://localhost:5500/login.html";
const allowedOrigins = new Set(["http://localhost:5500"]);
let server;
let baseUrl;
let auth;
let emailService;
let logger;
let firebaseAuthRequests;
let firebaseAuthResponse;
let firebaseAuthFailure;

beforeEach(async () => {
  resetMocks();
  server = createApp({
    auth,
    emailService,
    continueUrl,
    firebaseWebApiKey: "test-web-api-key",
    fetchImpl: async (url, options) => {
      firebaseAuthRequests.push({ url, options });
      if (firebaseAuthFailure) throw firebaseAuthFailure;
      const requestEmail = JSON.parse(options.body).email;
      return {
        ok: firebaseAuthResponse.ok,
        status: firebaseAuthResponse.status,
        async json() {
          return firebaseAuthResponse.body || { email: requestEmail };
        }
      };
    },
    allowedOrigins,
    logger
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

function resetMocks() {
  auth = {};
  firebaseAuthRequests = [];
  firebaseAuthResponse = {
    ok: true,
    status: 200,
    body: null
  };
  firebaseAuthFailure = null;
  emailService = {
    status: "connected",
    getStatus() {
      return emailService.status;
    },
    async sendPasswordReset(email, link) {
      emailService.lastCall = { email, link };
    }
  };
  logger = { error() {} };
}

async function post(body, origin = "http://localhost:5500") {
  return fetch(`${baseUrl}/api/recuperar-senha`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin
    },
    body: JSON.stringify(body)
  });
}

test("valid email is sent through the native Firebase Auth REST API", async () => {
  const response = await post({ email: " Person@Example.com " });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), {
    message: "Se uma conta HelpDesk estiver associada a este e-mail, você receberá instruções para redefinir a senha."
  });
  assert.equal(firebaseAuthRequests.length, 1);
  assert.equal(firebaseAuthRequests[0].url, "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=test-web-api-key");
  assert.deepEqual(JSON.parse(firebaseAuthRequests[0].options.body), {
    requestType: "PASSWORD_RESET",
    email: "person@example.com"
  });
  assert.equal(emailService.lastCall, undefined);
});

test("invalid emails are rejected before calling Firebase", async () => {
  const response = await post({ email: "not-an-email" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "invalid_email");
  assert.equal(firebaseAuthRequests.length, 0);
});

test("unknown accounts receive the same generic response", async () => {
  firebaseAuthResponse = {
    ok: false,
    status: 400,
    body: { error: { message: "EMAIL_NOT_FOUND" } }
  };

  const response = await post({ email: "unknown@example.com" });
  assert.equal(response.status, 202);
  assert.equal((await response.json()).message, "Se uma conta HelpDesk estiver associada a este e-mail, você receberá instruções para redefinir a senha.");
  assert.equal(emailService.lastCall, undefined);
});

test("public reset keeps a generic response when Firebase protects account enumeration", async () => {
  firebaseAuthResponse.body = {};
  const response = await post({ email: "private@example.com" });

  assert.equal(response.status, 202);
  assert.equal((await response.json()).message, "Se uma conta HelpDesk estiver associada a este e-mail, você receberá instruções para redefinir a senha.");
});

test("Firebase errors return an error instead of success and do not log the email", async () => {
  const errors = [];
  logger.error = (...args) => errors.push(args);
  firebaseAuthResponse = {
    ok: false,
    status: 500,
    body: { error: { message: "INTERNAL_ERROR" } }
  };
  const response = await post({ email: "person@example.com" });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "firebase_auth_unavailable");
  assert.equal(errors[0][1].code, "INTERNAL_ERROR");
  assert.equal(JSON.stringify(errors).includes("person@example.com"), false);
});

test("public reset does not depend on SMTP", async () => {
  emailService.status = "unavailable";
  const response = await post({ email: "person@example.com" });
  assert.equal(response.status, 202);
  assert.equal(firebaseAuthRequests.length, 1);
  assert.equal(emailService.lastCall, undefined);
});

test("CORS rejects origins outside the configured frontend", async () => {
  const response = await post({ email: "person@example.com" }, "https://attacker.example");
  assert.equal(response.status, 403);
});

test("rate limit blocks requests after five attempts", async () => {
  const responses = [];
  for (let index = 0; index < 6; index += 1) {
    responses.push(await post({ email: `person${index}@example.com` }));
  }
  assert.deepEqual(responses.map((response) => response.status), [202, 202, 202, 202, 202, 429]);
});

test("configuration parses frontend origins and Firebase continuation URL", () => {
  const config = readConfig({
    PORT: "3000",
    SMTP_PORT: "465",
    SMTP_HOST: "smtp.gmail.com",
    SMTP_USER: "sender@example.com",
    SMTP_PASS: "local-test-secret",
    EMAIL_FROM: "HelpDesk <sender@example.com>",
    FIREBASE_PROJECT_ID: "helpdesktcc10",
    FIREBASE_WEB_API_KEY: "test-web-api-key",
    FRONTEND_URL: "http://localhost:5500",
    CONTINUE_URL: "http://localhost:5500/login.html",
    CORS_ORIGINS: "http://127.0.0.1:5500"
  });

  assert.equal(config.port, 3000);
  assert.equal(config.firebaseWebApiKey, "test-web-api-key");
  assert.equal(config.continueUrl, "http://localhost:5500/login.html");
  assert.deepEqual([...config.allowedOrigins], [
    "http://localhost:5500",
    "https://fabulous-nasturtium-5550ba.netlify.app",
    "http://127.0.0.1:5500"
  ]);
});

test("configuration defaults to Cloud Run's port when PORT is unset", () => {
  const config = readConfig({
    FIREBASE_PROJECT_ID: "helpdesktcc10",
    FRONTEND_URL: "https://ihelpy.web.app",
    CONTINUE_URL: "https://ihelpy.web.app/login.html"
  });

  assert.equal(config.port, 8080);
});

test("configuration reports missing environment variables clearly", () => {
  assert.throws(
    () => readConfig({}),
    /Missing required environment variables: FRONTEND_URL, CONTINUE_URL/
  );
});

test("SMTP is optional and invalid SMTP config does not prevent server configuration", () => {
  const config = readConfig({
    FIREBASE_PROJECT_ID: "helpdesktcc10",
    FRONTEND_URL: "http://localhost:5500",
    CONTINUE_URL: "http://localhost:5500/login.html"
  });
  assert.equal(config.smtpConfigured, false);
  assert.equal(config.firebaseWebApiKey, "");
  assert.equal(config.supabaseConfigured, false);
  assert.equal(createEmailService({}).getStatus(), "unconfigured");
  assert.equal(createEmailService({ port: 465 }).getStatus(), "unconfigured");

  const invalidSmtp = readConfig({
    FIREBASE_PROJECT_ID: "helpdesktcc10",
    FRONTEND_URL: "http://localhost:5500",
    CONTINUE_URL: "http://localhost:5500/login.html",
    SMTP_HOST: "smtp.example.com",
    SMTP_USER: "sender@example.com",
    SMTP_PASS: "not-logged",
    EMAIL_FROM: "sender@example.com",
    SMTP_PORT: "invalid"
  });
  assert.equal(invalidSmtp.smtpPortValid, false);
  assert.equal(createEmailService({
    host: invalidSmtp.smtpHost,
    port: invalidSmtp.smtpPort,
    user: invalidSmtp.smtpUser,
    pass: invalidSmtp.smtpPass,
    from: invalidSmtp.emailFrom,
    initialStatus: "unavailable"
  }).getStatus(), "unavailable");
});

test("Firebase service account is checked against the configured project", () => {
  const serviceAccount = {
    type: "service_account",
    project_id: "helpdesktcc10",
    client_email: "firebase-admin@example.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\nvalid-key-material\n-----END PRIVATE KEY-----\n"
  };
  assert.equal(assertFirebaseProject(serviceAccount, "helpdesktcc10"), undefined);
  assert.throws(
    () => assertFirebaseProject(serviceAccount, "another-project"),
    { code: "FIREBASE_PROJECT_MISMATCH" }
  );
  assert.throws(
    () => assertFirebaseProject({ type: "service_account" }, "helpdesktcc10"),
    { code: "FIREBASE_SERVICE_ACCOUNT_INVALID" }
  );
  assert.throws(
    () => assertFirebaseProject({ ...serviceAccount, private_key: "not-a-pem" }, "helpdesktcc10"),
    { code: "FIREBASE_SERVICE_ACCOUNT_KEY_INVALID" }
  );
  assert.throws(
    () => assertFirebaseProject({ ...serviceAccount, client_email: "" }, "helpdesktcc10"),
    { code: "FIREBASE_SERVICE_ACCOUNT_EMAIL_MISSING" }
  );
});

test("Firebase service account Base64 is decoded and malformed input is rejected", () => {
  const serviceAccount = {
    type: "service_account",
    project_id: "helpdesktcc10",
    client_email: "firebase-admin@example.iam.gserviceaccount.com"
  };
  const encoded = Buffer.from(JSON.stringify(serviceAccount)).toString("base64");

  assert.deepEqual(parseServiceAccountBase64(encoded), serviceAccount);
  assert.deepEqual(parseServiceAccountBase64(`${encoded.slice(0, 12)}\n${encoded.slice(12)}`), serviceAccount);
  assert.throws(() => parseServiceAccountBase64("not base64!"), {
    code: "FIREBASE_SERVICE_ACCOUNT_BASE64_INVALID"
  });
  assert.throws(() => parseServiceAccountBase64(Buffer.from("not JSON").toString("base64")), {
    code: "FIREBASE_SERVICE_ACCOUNT_JSON_INVALID"
  });
});

test("relative Firebase service account paths do not depend on process.cwd()", () => {
  const backendDirectory = path.resolve(__dirname, "..");
  const expected = path.join(backendDirectory, "serviceAccountKey.json");

  assert.equal(resolveServiceAccountPath("serviceAccountKey.json", backendDirectory), expected);
  assert.equal(resolveServiceAccountPath("backend/serviceAccountKey.json", backendDirectory), expected);
  assert.equal(
    resolveServiceAccountPath(expected, backendDirectory),
    expected
  );
});

test("Firebase Admin v14 uses the modular app and auth credential APIs", () => {
  assert.equal(typeof cert, "function");
  assert.equal(typeof initializeApp, "function");
  assert.equal(typeof getApps, "function");
  assert.equal(typeof getAuth, "function");
});

test("startup diagnostics identify Gmail authentication without exposing SMTP secrets", () => {
  const diagnostic = getStartupDiagnostic("smtp-connectivity", Object.assign(
    new Error("535 credentials must never appear in the terminal"),
    { code: "EAUTH", responseCode: 535 }
  ));
  assert.equal(diagnostic.stage, "smtp-connectivity");
  assert.match(diagnostic.message, /Gmail recusou a autenticação SMTP/);
  assert.equal(JSON.stringify(diagnostic).includes("credentials must never appear"), false);
});

test("startup diagnostics identify Firebase permission failures", () => {
  const diagnostic = getStartupDiagnostic("firebase-connectivity", Object.assign(
    new Error("permission details"),
    { code: "auth/insufficient-permission" }
  ));
  assert.match(diagnostic.message, /permissões de administrador do Firebase Authentication/);
});

test("email template inserts only the escaped Firebase link and required copy", () => {
  const html = renderPasswordResetEmail("https://example.com/?a=1&b=<script>");
  assert.match(html, /Redefinição de senha/);
  assert.match(html, /Redefinir minha senha/);
  assert.match(html, /Se você não solicitou a redefinição da sua senha, ignore este e-mail/);
  assert.match(html, /https:\/\/example\.com\/\?a=1&amp;b=&lt;script&gt;/);
  assert.match(html, /Equipe HelpDesk/);
});

test("SMTP delivery succeeds only when Nodemailer accepts the recipient", async () => {
  let transportOptions;
  const service = createEmailService({
    host: "smtp.example.com",
    port: 587,
    user: "sender@example.com",
    pass: "test-only",
    from: "HelpDesk <sender@example.com>",
    createTransport: (options) => {
      transportOptions = options;
      return {
        async verify() {
          return true;
        },
        async sendMail(message) {
          return { accepted: [message.to], rejected: [] };
        }
      };
    }
  });

  assert.equal(service.getStatus(), "unavailable");
  assert.deepEqual(await ensureEmailServiceConnected(service), { connected: true, errorCode: null });
  assert.equal(transportOptions.secure, false);
  assert.equal(transportOptions.requireTLS, true);
  await service.sendPasswordReset("person@example.com", "https://example.com/reset");
  assert.equal(service.getStatus(), "connected");
});

test("SMTP recipient rejection is surfaced as a delivery failure", async () => {
  const service = createEmailService({
    host: "smtp.example.com",
    port: 587,
    user: "sender@example.com",
    pass: "test-only",
    from: "HelpDesk <sender@example.com>",
    createTransport: () => ({
      async verify() {
        return true;
      },
      async sendMail() {
        return { accepted: [], rejected: ["person@example.com"] };
      }
    })
  });

  await service.verify();
  await assert.rejects(
    service.sendPasswordReset("person@example.com", "https://example.com/reset"),
    { code: "SMTP_RECIPIENT_REJECTED" }
  );
  assert.equal(service.getStatus(), "connected");
});

test("SMTP authentication failure reports unavailable without exposing credentials", async () => {
  const service = createEmailService({
    host: "smtp.gmail.com",
    port: 465,
    user: "sender@example.com",
    pass: "test-only",
    from: "HelpDesk <sender@example.com>",
    createTransport: (options) => {
      assert.equal(options.secure, true);
      assert.equal(options.requireTLS, false);
      return {
        async verify() {
          throw Object.assign(new Error("authentication rejected"), {
            code: "EAUTH",
            responseCode: 535
          });
        }
      };
    }
  });

  const result = await ensureEmailServiceConnected(service);
  assert.equal(result.connected, false);
  assert.equal(result.errorCode, "EAUTH");
  assert.equal(result.responseCode, 535);
  assert.equal(service.getStatus(), "unavailable");
  assert.equal(service.getLastErrorCode(), "EAUTH");
});
