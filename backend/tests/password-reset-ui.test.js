const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function createElement() {
  const listeners = new Map();
  const attributes = new Map();
  const classes = new Set();
  return {
    listeners,
    attributes,
    dataset: {},
    disabled: false,
    textContent: "",
    isConnected: true,
    classList: {
      add(...names) { names.forEach((name) => classes.add(name)); },
      remove(...names) { names.forEach((name) => classes.delete(name)); },
      contains(name) { return classes.has(name); }
    },
    addEventListener(name, listener) {
      const entries = listeners.get(name) || [];
      entries.push(listener);
      listeners.set(name, entries);
    },
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    focus() {
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
    },
    reset() {},
    querySelector() { return null; }
  };
}

test("direction password reset delegates once and suppresses repeated clicks while pending", async () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, "../../js/pages/direcao.js"),
    "utf8"
  );
  const search = createElement();
  const roleFilter = createElement();
  const tbody = createElement();
  const elements = {
    usersSearchInput: search,
    filterUserRole: roleFilter,
    usersTableBody: tbody
  };
  const document = {
    getElementById(id) { return elements[id] || null; }
  };
  let releaseRequest;
  let requestCount = 0;
  const FirebaseDB = {
    sendManagedUserPasswordReset() {
      requestCount += 1;
      return new Promise((resolve) => {
        releaseRequest = () => resolve({ message: "Link solicitado." });
      });
    }
  };
  const context = {
    document,
    window: {},
    FirebaseDB,
    Toast: { success() {}, error() {} },
    setTimeout,
    console
  };
  vm.runInNewContext(`${source}\nwindow.__DirecaoPage = DirecaoPage;`, context);

  const page = context.window.__DirecaoPage;
  page.bindUserFilters();
  page.bindUserFilters();
  assert.equal(tbody.listeners.get("click").length, 1);
  assert.equal(search.listeners.get("input").length, 1);
  assert.equal(roleFilter.listeners.get("change").length, 1);

  const button = createElement();
  button.dataset.uid = "professor-uid";
  button.textContent = "Enviar link";
  tbody.contains = (element) => element === button;
  const event = {
    target: {
      closest(selector) {
        return selector === ".reset-password-btn" ? button : null;
      }
    }
  };
  const clickHandler = tbody.listeners.get("click")[0];
  const firstClick = clickHandler(event);
  const repeatedClick = clickHandler(event);

  assert.equal(requestCount, 1);
  assert.equal(button.disabled, true);
  assert.equal(button.attributes.get("aria-busy"), "true");

  releaseRequest();
  await Promise.all([firstClick, repeatedClick]);
  assert.equal(button.disabled, false);
  assert.equal(button.attributes.has("aria-busy"), false);
  assert.equal(button.textContent, "Enviar link");
});

test("closing the password modal restores focus before hiding it from assistive technology", () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, "../../js/components/profile.js"),
    "utf8"
  );
  const modal = createElement();
  const opener = createElement();
  const closeButton = createElement();
  const cancelButton = createElement();
  const form = createElement();
  const feedback = createElement();
  const strength = createElement();
  const order = [];
  modal.ownerDocument = { activeElement: null };
  opener.ownerDocument = modal.ownerDocument;
  closeButton.ownerDocument = modal.ownerDocument;
  modal.setAttribute = (name, value) => {
    modal.attributes.set(name, value);
    if (name === "aria-hidden" && value === "true") order.push("hide");
  };
  opener.focus = () => {
    modal.ownerDocument.activeElement = opener;
    order.push("focus-opener");
  };
  const elements = {
    passwordModalOverlay: modal,
    openPasswordModalBtn: opener,
    closePasswordModalBtn: closeButton,
    cancelPasswordBtn: cancelButton,
    changePasswordForm: form,
    passwordFeedback: feedback,
    passwordStrength: strength
  };
  const document = {
    body: { style: {} },
    activeElement: null,
    getElementById(id) {
      const element = elements[id] || null;
      if (element) element.ownerDocument = document;
      return element;
    }
  };
  const context = {
    document,
    window: {},
    setTimeout,
    console
  };
  vm.runInNewContext(`${source}\nwindow.__ProfilePage = ProfilePage;`, context);
  context.window.__ProfilePage.bindPasswordModal();

  document.activeElement = opener;
  opener.listeners.get("click")[0]({ preventDefault() {} });
  assert.equal(modal.inert, false);
  assert.equal(modal.attributes.get("aria-hidden"), "false");
  assert.equal(document.activeElement, closeButton);

  document.activeElement = closeButton;
  closeButton.listeners.get("click")[0]();
  assert.equal(document.activeElement, opener);
  assert.equal(modal.inert, true);
  assert.equal(modal.attributes.get("aria-hidden"), "true");
  assert.ok(order.indexOf("focus-opener") < order.indexOf("hide"));
});
