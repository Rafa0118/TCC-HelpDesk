const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "core", "api-config.js");
const source = fs.readFileSync(sourcePath, "utf8");

function getApiBaseUrl(location, configuredBaseUrl) {
  const window = {
    location,
    HELPDESK_API_BASE_URL: configuredBaseUrl
  };
  vm.runInNewContext(source, { window }, { filename: sourcePath });
  return window.HelpdeskApiConfig.getBaseUrl();
}

test("API base URL targets the local backend during development", () => {
  assert.equal(getApiBaseUrl({
    hostname: "localhost",
    origin: "http://localhost:5500"
  }), "http://localhost:3000/api");
});

test("API base URL uses the site origin in production", () => {
  assert.equal(getApiBaseUrl({
    hostname: "ihelpy.web.app",
    origin: "https://ihelpy.web.app"
  }), "https://ihelpy.web.app/api");
});

test("configured API URLs do not duplicate the API prefix", () => {
  assert.equal(getApiBaseUrl({
    hostname: "localhost",
    origin: "http://localhost:5500"
  }, "https://api.example/api/"), "https://api.example/api");
});
