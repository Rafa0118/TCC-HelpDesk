const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "components", "photo-fullscreen.js");
const source = fs.readFileSync(sourcePath, "utf8");

function createElement(tagName) {
  return {
    tagName,
    children: [],
    listeners: {},
    attributes: {},
    style: {},
    hidden: false,
    isConnected: false,
    append(...children) {
      this.children.push(...children);
    },
    appendChild(child) {
      child.isConnected = true;
      this.children.push(child);
    },
    addEventListener(name, callback) {
      this.listeners[name] = callback;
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

test("photo viewer opens signed photos fullscreen and restores focus and scroll on Escape", () => {
  const documentListeners = {};
  const body = createElement("body");
  body.style.overflow = "auto";
  const document = {
    body,
    createElement,
    addEventListener(name, callback) {
      documentListeners[name] = callback;
    }
  };
  const window = {};
  vm.runInNewContext(source, { document, window }, { filename: sourcePath });
  window.PhotoFullscreenViewer.init();

  const sourceImage = {
    src: "https://storage.example/temporary-photo",
    currentSrc: "https://storage.example/temporary-photo",
    alt: "Chamado",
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
  const viewerImage = overlay.children[1];
  assert.equal(overlay.hidden, false);
  assert.equal(viewerImage.src, sourceImage.src);
  assert.equal(viewerImage.alt, sourceImage.alt);
  assert.equal(closeButton.focused, true);
  assert.equal(body.style.overflow, "hidden");

  documentListeners.keydown({ key: "Escape" });
  assert.equal(overlay.hidden, true);
  assert.equal(viewerImage.src, "");
  assert.equal(body.style.overflow, "auto");
  assert.equal(sourceImage.focused, true);
});
