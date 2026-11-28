const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "js", "components", "photo-fullscreen.js");
const source = fs.readFileSync(sourcePath, "utf8");

function createElement(tagName) {
  return {
    tagName,
    children: [],
    listeners: {},
    attributes: {},
    style: {},
    hidden: false,
    append(...children) {
      this.children.push(...children);
    },
    addEventListener(name, callback) {
      this.listeners[name] = callback;
    },
    appendChild(child) {
      this.children.push(child);
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
      if (name === "src") this.src = "";
    },
    focus() {
      this.focused = true;
    }
  };
}

test("photo viewer opens the signed image fullscreen and closes with Escape", () => {
  const documentListeners = {};
  const body = createElement("body");
  body.style.overflow = "auto";
  const browser = {
    document: {
      body,
      createElement,
      addEventListener(name, callback) {
        documentListeners[name] = callback;
      }
    },
    window: {}
  };
  vm.runInNewContext(source, browser, { filename: sourcePath });
  browser.window.PhotoFullscreenViewer.init();

  const sourceImage = {
    src: "https://storage.example/temporary-photo",
    currentSrc: "https://storage.example/temporary-photo",
    alt: "Chamado",
    hidden: false,
    isConnected: true,
    focus() {
      this.focused = true;
    }
  };
  documentListeners.click({
    target: {
      closest(selector) {
        return selector === "[data-photo-fullscreen]" ? sourceImage : null;
      }
    }
  });

  const overlay = body.children[0];
  const closeButton = overlay.children[0];
  const image = overlay.children[1];
  assert.equal(overlay.hidden, false);
  assert.equal(image.src, sourceImage.src);
  assert.equal(image.alt, sourceImage.alt);
  assert.equal(closeButton.focused, true);
  assert.equal(body.style.overflow, "hidden");

  documentListeners.keydown({ key: "Escape" });
  assert.equal(overlay.hidden, true);
  assert.equal(image.src, "");
  assert.equal(body.style.overflow, "auto");
  assert.equal(sourceImage.focused, true);
});
