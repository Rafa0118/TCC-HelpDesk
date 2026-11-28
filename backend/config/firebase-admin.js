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

  const keyPath = resolveServiceAccountPath(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);

  let credential;
  let projectId = expectedProjectId;
  if (fs.existsSync(keyPath)) {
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
  } else if (process.env.K_SERVICE) {
    credential = applicationDefault();
  } else {
    const error = new Error("The configured Firebase service account file does not exist.");
    error.code = "FIREBASE_SERVICE_ACCOUNT_NOT_FOUND";
    throw error;
  }

  const app = initializeApp({ credential, projectId });
  return getAuth(app);
}

module.exports = { initializeFirebaseAdmin, assertFirebaseProject, resolveServiceAccountPath };
