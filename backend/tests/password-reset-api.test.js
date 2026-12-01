const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "core", "password-reset-api.js");
const source = fs.readFileSync(sourcePath, "utf8");

function loadApi(sendPasswordResetEmail) {
  const window = {
    FirebaseDB: { sendPasswordResetEmail }
  };
  vm.runInNewContext(source, { window, console }, { filename: sourcePath });
  return window.PasswordResetAPI;
}

test("public recovery sends directly through Firebase Authentication", async () => {
  let firebaseEmail;
  const api = loadApi(async (email) => {
    firebaseEmail = email;
  });

  const result = await api.request("teacher@example.com");
  assert.equal(firebaseEmail, "teacher@example.com");
  assert.match(result.message, /Se uma conta HelpDesk/);
});

test("unknown accounts receive a generic public recovery response", async () => {
  const api = loadApi(async () => {
    throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
  });

  const result = await api.request("unknown@example.com");
  assert.match(result.message, /Se uma conta HelpDesk/);
});

test("public recovery does not report success when Firebase cannot send", async () => {
  const api = loadApi(async () => {
    throw Object.assign(new Error("network error"), { code: "auth/network-request-failed" });
  });

  await assert.rejects(api.request("teacher@example.com"));
});
