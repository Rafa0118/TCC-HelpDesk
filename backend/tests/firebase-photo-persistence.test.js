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
    priority: "Média",
    status: "Em espera"
  }, { uid: "professor", name: "Professora" }, file);

  assert.equal(mock.calls[0].operation, "upload");
  assert.equal(mock.calls[0].ticketId, "ticket-42");
  assert.equal(mock.calls[0].file, file);
  assert.equal(mock.savedDocument.photoPath, "");
  assert.equal(mock.savedDocument.photoBucket, "");
  assert.equal(mock.savedDocument.priority, "Média");
  assert.equal(mock.savedDocument.prioridade, "MODERADA");
  assert.equal(Object.values(mock.savedDocument).includes(undefined), false);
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
    priority: "Média",
    status: "Em espera"
  }, { uid: "professor", name: "Professora" }, { type: "image/jpeg", size: 12 });

  assert.deepEqual(mock.calls.map((call) => call.operation), ["upload"]);
  assert.equal(mock.savedDocument.photoPath, "");
  assert.equal(ticket.photoPath, "");
  assert.equal(ticket.photoUploadError, "Supabase indisponível");
});

test("Firestore rejects a missing priority before attempting to save", async () => {
  const mock = createFirebaseDb();

  await assert.rejects(
    mock.FirebaseDB.createTicket({
      title: "Projetor",
      room: "Sala 12",
      description: "Não liga",
      type: "Hardware",
      status: "Em espera"
    }, { uid: "professor", name: "Professora" }),
    /Campo obrigatório ausente: priority/
  );
  assert.equal(mock.savedDocument, undefined);
  assert.deepEqual(mock.calls, []);
});

test("Firestore creates a ticket without a photo and without undefined fields", async () => {
  const mock = createFirebaseDb();
  await mock.FirebaseDB.createTicket({
    title: "Computador sem rede",
    room: "Sala 12",
    description: "Sem conexão",
    type: "Rede",
    priority: "Alta",
    status: "Em espera"
  }, { uid: "professor", name: "Professora" });

  assert.deepEqual(mock.calls, []);
  assert.equal(mock.savedDocument.photoPath, "");
  assert.equal(mock.savedDocument.photoBucket, "");
  assert.equal(mock.savedDocument.priority, "Alta");
  assert.equal(mock.savedDocument.prioridade, "ALTA");
  assert.equal(Object.values(mock.savedDocument).includes(undefined), false);
});

test("Firestore validation catches undefined nested values before saving", async () => {
  const mock = createFirebaseDb();
  await assert.rejects(
    mock.FirebaseDB.createTicket({
      title: "Computador sem rede",
      room: "Sala 12",
      description: "Sem conexão",
      type: "Rede",
      priority: "Alta",
      status: "Em espera",
      history: [{ actor: undefined }]
    }, { uid: "professor", name: "Professora" }),
    /Campo sem valor antes de salvar: chamado\.history\[0\]\.actor/
  );
  assert.equal(mock.savedDocument, undefined);
});

test("ticket creation derives the persisted priority from the selected category", async () => {
  const ticketsSourcePath = path.join(__dirname, "..", "..", "js", "core", "tickets.js");
  const configSourcePath = path.join(__dirname, "..", "..", "js", "core", "ticket-config.js");
  let savedTicket;
  const context = {
    FirebaseDB: {
      async createTicket(ticket) {
        savedTicket = ticket;
        return { ...ticket, id: "ticket-42", dbId: "ticket-42" };
      }
    },
    document: { dispatchEvent() {} },
    CustomEvent: class CustomEvent {}
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(configSourcePath, "utf8"), context, { filename: configSourcePath });
  vm.runInContext(`${fs.readFileSync(ticketsSourcePath, "utf8")}\nglobalThis.testTickets = Tickets;`, context, {
    filename: ticketsSourcePath
  });

  await context.testTickets.create({
    title: "Wi-Fi indisponível",
    room: "Sala 12",
    category: "Rede",
    type: "Rede",
    description: "Sem conexão"
  }, { uid: "professor", name: "Professora", email: "professor@example.com" });

  assert.equal(savedTicket.priority, "Alta");
});
