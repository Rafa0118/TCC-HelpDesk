const fs = require("node:fs");
const path = require("node:path");
const { applicationDefault, cert, getApps, getApp, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

function assertFirebaseProject(serviceAccount, expectedProjectId) {
  if (serviceAccount.type !== "service_account" ||
      typeof serviceAccount.project_id !== "string" ||
      !serviceAccount.project_id) {
    const error = new Error("The Firebase service account is missing its project metadata.");
    error.code = "FIREBASE_SERVICE_ACCOUNT_INVALID";
    throw error;
  }

  if (typeof serviceAccount.client_email !== "string" || !serviceAccount.client_email.trim()) {
    const error = new Error("The Firebase service account is missing its client email.");
    error.code = "FIREBASE_SERVICE_ACCOUNT_EMAIL_MISSING";
    throw error;
  }

  if (typeof serviceAccount.private_key !== "string" ||
      !/^-----BEGIN PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END PRIVATE KEY-----\r?\n?$/.test(serviceAccount.private_key)) {
    const error = new Error("The Firebase service account private key is missing or malformed.");
    error.code = "FIREBASE_SERVICE_ACCOUNT_KEY_INVALID";
    throw error;
  }

  if (expectedProjectId && serviceAccount.project_id !== expectedProjectId) {
    const error = new Error("The Firebase service account belongs to a different project.");
    error.code = "FIREBASE_PROJECT_MISMATCH";
    throw error;
  }
}

function resolveServiceAccountPath(configuredPath, backendDirectory = path.resolve(__dirname, "..")) {
  if (!configuredPath) {
    return path.join(backendDirectory, "serviceAccountKey.json");
  }
  if (path.isAbsolute(configuredPath)) {
    return path.normalize(configuredPath);
  }

  const backendRelativePath = path.resolve(backendDirectory, configuredPath);
  if (fs.existsSync(backendRelativePath)) {
    return backendRelativePath;
  }

  return path.resolve(backendDirectory, "..", configuredPath);
}

function parseServiceAccountBase64(encoded) {
  const normalized = typeof encoded === "string" ? encoded.replace(/\s+/g, "") : "";
  const invalidError = new Error("The Firebase service account Base64 value is invalid.");
  invalidError.code = "FIREBASE_SERVICE_ACCOUNT_BASE64_INVALID";

  if (!normalized ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) ||
      normalized.length % 4 === 1 ||
      (normalized.includes("=") && normalized.length % 4 !== 0)) {
    throw invalidError;
  }

  const contents = Buffer.from(normalized, "base64");
  if (contents.toString("base64").replace(/=+$/, "") !== normalized.replace(/=+$/, "")) {
    throw invalidError;
  }

  try {
    return JSON.parse(contents.toString("utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) {
      error.code = "FIREBASE_SERVICE_ACCOUNT_JSON_INVALID";
    }
    throw error;
  }
}

function initializeFirebaseAdmin(expectedProjectId = process.env.FIREBASE_PROJECT_ID) {
  const apps = getApps();
  if (apps.length) {
    const app = getApp();
    const configuredProjectId = app.options.projectId;
    if (expectedProjectId && configuredProjectId !== expectedProjectId) {
      const error = new Error("Firebase Admin is already initialized for a different project.");
      error.code = "FIREBASE_PROJECT_MISMATCH";
      throw error;
    }
    return getAuth(app);
  }

  let credential;
  let projectId = expectedProjectId;
  const encodedServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (encodedServiceAccount) {
    const serviceAccount = parseServiceAccountBase64(encodedServiceAccount);
    assertFirebaseProject(serviceAccount, expectedProjectId);
    projectId = projectId || serviceAccount.project_id;
    credential = cert(serviceAccount);
  } else if (process.env.K_SERVICE) {
    credential = applicationDefault();
  } else if (process.env.NODE_ENV !== "production") {
    const keyPath = resolveServiceAccountPath(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
    if (!fs.existsSync(keyPath)) {
      const error = new Error("The configured Firebase service account file does not exist.");
      error.code = "FIREBASE_SERVICE_ACCOUNT_NOT_FOUND";
      throw error;
    }
    let serviceAccount;
    try {
      const contents = fs.readFileSync(keyPath, "utf8").replace(/^\uFEFF/, "");
      serviceAccount = JSON.parse(contents);
    } catch (error) {
      if (error instanceof SyntaxError) {
        error.code = "FIREBASE_SERVICE_ACCOUNT_JSON_INVALID";
      }
      throw error;
    }
    assertFirebaseProject(serviceAccount, expectedProjectId);
    projectId = projectId || serviceAccount.project_id;
    credential = cert(serviceAccount);
  } else {
    const error = new Error("Firebase Admin credentials are not configured.");
    error.code = "FIREBASE_SERVICE_ACCOUNT_NOT_FOUND";
    throw error;
  }

  const app = initializeApp({ credential, projectId });
  return getAuth(app);
}

module.exports = {
  initializeFirebaseAdmin,
  assertFirebaseProject,
  resolveServiceAccountPath,
  parseServiceAccountBase64
};
