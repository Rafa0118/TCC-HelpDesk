const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "core", "firebase.js");
const source = fs.readFileSync(sourcePath, "utf8");

function createFirebaseDb({ uploadError = null } = {}) {
  let savedDocument;
  const uploadedPhoto = { bucket: "chamados", path: "professor/ticket-42/123e4567-e89b-42d3-a456-426614174000.jpg" };
  const calls = [];
  const reference = {
    id: "ticket-42",
    async set(document) {
      savedDocument = document;
    }
  };
  const db = {
    collection(name) {
      assert.equal(name, "chamados");
      return { doc: () => reference };
    }
  };
  const app = {
    auth: () => ({}),
    firestore: () => db
  };
  const firebase = {
    apps: [],
    initializeApp() {
      this.apps.push(app);
      return app;
    },
    firestore: {
      FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" }
    }
  };
  const window = {
    TicketPhotoApi: {
      async upload(ticketId, file) {
        calls.push({ operation: "upload", ticketId, file });
        if (uploadError) throw uploadError;
        return uploadedPhoto;
      }
    }
  };
  vm.runInNewContext(source, {
    firebase,
    window,
    localStorage: { setItem() {} },
    console
  }, { filename: sourcePath });

  return {
    FirebaseDB: window.FirebaseDB,
    calls,
    get savedDocument() { return savedDocument; },
    uploadedPhoto
  };
}

test("Firestore creates the ticket without a public URL and returns private Storage coordinates", async () => {
  const mock = createFirebaseDb();
  const file = { type: "image/jpeg", size: 12 };
  const ticket = await mock.FirebaseDB.createTicket({
    title: "Projetor",
    room: "Sala 12",
    description: "Não liga",
    type: "Hardware",
    status: "Em espera"
  }, { uid: "professor", name: "Professora" }, file);

  assert.equal(mock.calls[0].operation, "upload");
  assert.equal(mock.calls[0].ticketId, "ticket-42");
  assert.equal(mock.calls[0].file, file);
  assert.equal(mock.savedDocument.photoPath, "");
  assert.equal(mock.savedDocument.photoBucket, "");
  assert.equal(Object.hasOwn(mock.savedDocument, "photo"), false);
  assert.equal(ticket.photoPath, mock.uploadedPhoto.path);
  assert.equal(ticket.photoBucket, "chamados");
  assert.equal(ticket.photoUploadError, "");
});

test("failed photo upload leaves a valid ticket and returns a user-visible warning", async () => {
  const mock = createFirebaseDb({ uploadError: new Error("Supabase indisponível") });

  const ticket = await mock.FirebaseDB.createTicket({
    title: "Projetor",
    room: "Sala 12",
    description: "Não liga",
    type: "Hardware",
    status: "Em espera"
  }, { uid: "professor", name: "Professora" }, { type: "image/jpeg", size: 12 });

  assert.deepEqual(mock.calls.map((call) => call.operation), ["upload"]);
  assert.equal(mock.savedDocument.photoPath, "");
  assert.equal(ticket.photoPath, "");
  assert.equal(ticket.photoUploadError, "Supabase indisponível");
});
