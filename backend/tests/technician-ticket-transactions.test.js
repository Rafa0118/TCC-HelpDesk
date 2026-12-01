const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "core", "firebase.js");
const source = fs.readFileSync(sourcePath, "utf8");

function createFirebaseDb(ticketData) {
  const auth = { currentUser: { uid: "technician-1" } };
  const attendanceRecords = [];
  let transactionCount = 0;
  const ticketReference = {
    id: "ticket-1",
    async get() {
      return { id: this.id, exists: true, data: () => ({ ...ticketData }) };
    }
  };
  const db = {
    collection(name) {
      if (name === "usuarios") {
        return {
          doc: () => ({
            async get() {
              return {
                exists: true,
                data: () => ({
                  tipo: "TECNICO",
                  nome: "Técnico de teste",
                  email: "technician@example.com"
                })
              };
            }
          })
        };
      }
      if (name === "chamados") {
        return { doc: () => ticketReference };
      }
      if (name === "atendimentos") {
        return {
          doc: () => ({ id: `attendance-${attendanceRecords.length + 1}` })
        };
      }
      throw new Error(`Unexpected collection: ${name}`);
    },
    async runTransaction(callback) {
      transactionCount += 1;
      const writes = [];
      const transaction = {
        async get() {
          return {
            exists: true,
            data: () => ({ ...ticketData })
          };
        },
        update(reference, update) {
          writes.push({ type: "update", reference, data: update });
        },
        set(reference, data) {
          writes.push({ type: "set", reference, data });
        }
      };
      await callback(transaction);
      for (const write of writes) {
        if (write.type === "update") Object.assign(ticketData, write.data);
        else attendanceRecords.push(write.data);
      }
    }
  };
  const app = { auth: () => auth, firestore: () => db };
  class FieldValueSentinel {
    constructor(name) {
      this.name = name;
    }
  }
  const firebase = {
    apps: [],
    initializeApp() {
      this.apps.push(app);
      return app;
    },
    firestore: {
      FieldValue: {
        serverTimestamp: () => new FieldValueSentinel("serverTimestamp"),
        delete: () => new FieldValueSentinel("delete")
      }
    }
  };
  const window = {};
  vm.runInNewContext(source, {
    firebase,
    window,
    localStorage: { setItem() {} },
    console
  }, { filename: sourcePath });

  return {
    FirebaseDB: window.FirebaseDB,
    ticketData,
    attendanceRecords,
    get transactionCount() {
      return transactionCount;
    }
  };
}

test("claim transaction assigns an available ticket and records attendance atomically", async () => {
  const mock = createFirebaseDb({
    id: "#ABC123",
    status: "PENDENTE",
    tecnicoId: null,
    tecnicoNome: null,
    assigneeEmail: "",
    history: []
  });

  const claimed = await mock.FirebaseDB.claimTicket("ticket-1");

  assert.equal(mock.transactionCount, 1);
  assert.equal(mock.ticketData.status, "EM_ATENDIMENTO");
  assert.equal(mock.ticketData.tecnicoId, "technician-1");
  assert.equal(mock.ticketData.tecnicoNome, "Técnico de teste");
  assert.equal(mock.ticketData.history[0].type, "assigned");
  assert.equal(mock.attendanceRecords.length, 1);
  assert.equal(mock.attendanceRecords[0].chamadoId, "ticket-1");
  assert.equal(mock.attendanceRecords[0].tecnicoId, "technician-1");
  assert.equal(mock.attendanceRecords[0].dataRegistro.name, "serverTimestamp");
  assert.equal(claimed.status, "Em andamento");
});

test("claim transaction rejects a ticket already assigned to another technician", async () => {
  const mock = createFirebaseDb({
    status: "PENDENTE",
    tecnicoId: "technician-2",
    tecnicoNome: "Outro técnico",
    assigneeEmail: "",
    history: []
  });

  await assert.rejects(
    mock.FirebaseDB.claimTicket("ticket-1"),
    /já foi assumido/
  );
  assert.equal(mock.transactionCount, 1);
  assert.equal(mock.ticketData.tecnicoId, "technician-2");
  assert.equal(mock.attendanceRecords.length, 0);
});

test("assigned technician can complete a ticket with resolution data in a transaction", async () => {
  const mock = createFirebaseDb({
    id: "#ABC123",
    status: "EM_ATENDIMENTO",
    tecnicoId: "technician-1",
    tecnicoNome: "Técnico de teste",
    assigneeEmail: "",
    history: [{ id: "previous", type: "created" }, { id: "concurrent", type: "comment" }]
  });

  // The local cache lacks an event written after it was loaded.
  await mock.FirebaseDB.updateTicket(
    { dbId: "ticket-1", id: "#ABC123", history: [{ id: "previous", type: "created" }] },
    {
      status: "Concluído",
      resolutionCategory: "Hardware",
      resolutionAction: "Reparo",
      resolutionSubcategory: "Componente",
      resolutionDetails: "Componente substituído e testado.",
      resolutionTimeSpent: "30 minutos",
      resolutionParts: "",
      resolutionUserNote: "",
      resolvedAt: "19/05/2026 10:00",
      resolution: {
        category: "Hardware",
        action: "Reparo",
        subcategory: "Componente",
        timeSpent: "30 minutos",
        parts: "",
        details: "Componente substituído e testado.",
        userNote: ""
      },
      history: [
        { id: "previous", type: "created" },
        { id: "resolved", type: "resolved" }
      ]
    },
    { uid: "technician-1", role: "tecnico" }
  );

  assert.equal(mock.transactionCount, 1);
  assert.equal(mock.ticketData.status, "CONCLUIDO");
  assert.equal(mock.ticketData.tecnicoId, "technician-1");
  assert.equal(mock.ticketData.resolution.details, "Componente substituído e testado.");
  assert.equal(mock.ticketData.dataFechamento.name, "serverTimestamp");
  assert.deepEqual(
    Array.from(mock.ticketData.history, (event) => event.id),
    ["previous", "concurrent", "resolved"]
  );
  assert.equal(mock.attendanceRecords.length, 1);
  assert.equal(mock.attendanceRecords[0].status, "CONCLUIDO");
  assert.equal(mock.attendanceRecords[0].categoriaResolucao, "Hardware");
  assert.equal(mock.attendanceRecords[0].acaoResolucao, "Reparo");
  assert.equal(mock.attendanceRecords[0].observacao, "Componente substituído e testado.");
  await assert.rejects(
    mock.FirebaseDB.updateTicket(
      { dbId: "ticket-1", id: "#ABC123" },
      { status: "Concluído" },
      { uid: "technician-1", role: "tecnico" }
    ),
    /já foi encerrado/
  );
  assert.equal(mock.attendanceRecords.length, 1);
});

test("completion rejects missing required report fields before writing", async () => {
  const mock = createFirebaseDb({
    status: "EM_ATENDIMENTO",
    tecnicoId: "technician-1",
    tecnicoNome: "Técnico de teste",
    assigneeEmail: "",
    history: []
  });

  await assert.rejects(
    mock.FirebaseDB.updateTicket(
      { dbId: "ticket-1", id: "#ABC123", history: [] },
      {
        status: "Concluído",
        resolutionCategory: "Hardware",
        resolutionAction: "",
        resolutionSubcategory: "Componente",
        resolutionDetails: "Testado"
      },
      { uid: "technician-1", role: "tecnico" }
    ),
    /dados da resolução/
  );
  assert.equal(mock.ticketData.status, "EM_ATENDIMENTO");
  assert.equal(mock.attendanceRecords.length, 0);
});

test("completion rejects tickets that are not in progress", async () => {
  const mock = createFirebaseDb({
    status: "PENDENTE",
    tecnicoId: "technician-1",
    tecnicoNome: "Técnico de teste",
    assigneeEmail: "",
    history: []
  });

  await assert.rejects(
    mock.FirebaseDB.updateTicket(
      { dbId: "ticket-1", id: "#ABC123", history: [] },
      {
        status: "Concluído",
        resolutionCategory: "Hardware",
        resolutionAction: "Reparo",
        resolutionSubcategory: "Componente",
        resolutionDetails: "Testado"
      },
      { uid: "technician-1", role: "tecnico" }
    ),
    /precisa estar em andamento/
  );
  assert.equal(mock.ticketData.status, "PENDENTE");
  assert.equal(mock.attendanceRecords.length, 0);
});

test("assigned ticket updates reject a technician other than the recorded owner", async () => {
  const mock = createFirebaseDb({
    status: "EM_ATENDIMENTO",
    tecnicoId: "technician-2",
    tecnicoNome: "Outro técnico",
    assigneeEmail: "",
    history: []
  });

  await assert.rejects(
    mock.FirebaseDB.updateTicket(
      { dbId: "ticket-1", id: "#ABC123" },
      { status: "Concluído" },
      { uid: "technician-1", role: "tecnico" }
    ),
    /não está atribuído a você/
  );
  assert.equal(mock.attendanceRecords.length, 0);
  assert.equal(mock.ticketData.status, "EM_ATENDIMENTO");
});
