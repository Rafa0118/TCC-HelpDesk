const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "core", "firebase.js");
const source = fs.readFileSync(sourcePath, "utf8");

function createFirebaseDb({ role = "DIRECAO", resources = [], tickets = [] } = {}) {
  const resourceStore = new Map(resources.map(({ id, ...data }) => [id, { ...data }]));
  const updates = [];
  const created = [];
  const user = { uid: "direction-1" };
  const profile = { tipo: role, nome: "Direção" };

  function snapshot(id, data) {
    return { id, exists: Boolean(data), data: () => data };
  }

  const db = {
    collection(name) {
      if (name === "usuarios") {
        return {
          doc: () => ({ get: async () => snapshot(user.uid, profile) })
        };
      }
      if (name === "locais") {
        return {
          async get() {
            return {
              docs: [...resourceStore.entries()].map(([id, data]) => ({
                id,
                data: () => data
              }))
            };
          },
          async add(data) {
            const id = `resource-${resourceStore.size + 1}`;
            resourceStore.set(id, { ...data });
            created.push({ id, ...data });
            return { id };
          },
          doc(id) {
            return {
              async get() {
                return snapshot(id, resourceStore.get(id));
              },
              async update(changes) {
                updates.push({ id, changes });
                resourceStore.set(id, { ...resourceStore.get(id), ...changes });
              }
            };
          }
        };
      }
      if (name === "chamados") {
        return {
          where(field, operator, value) {
            assert.equal(operator, "==");
            return {
              async get() {
                return {
                  docs: tickets
                    .filter((ticket) => ticket[field] === value)
                    .map((ticket) => ({ id: ticket.id }))
                };
              }
            };
          }
        };
      }
      throw new Error(`Unexpected collection: ${name}`);
    }
  };
  const app = { auth: () => ({ currentUser: user }), firestore: () => db };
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
  const window = {};
  vm.runInNewContext(source, {
    firebase,
    window,
    localStorage: { setItem() {} },
    console
  }, { filename: sourcePath });

  return {
    FirebaseDB: window.FirebaseDB,
    created,
    updates,
    getResource: (id) => resourceStore.get(id)
  };
}

test("resource creation stores the authenticated creator and active state", async () => {
  const mock = createFirebaseDb();
  const resource = await mock.FirebaseDB.createResource({ name: "Sala 12", type: "Sala" });

  assert.equal(mock.created[0].criadoPorUid, "direction-1");
  assert.equal(mock.created[0].ativo, true);
  assert.equal(resource.createdByUid, "direction-1");
  assert.equal(resource.active, true);
});

test("legacy and other-owner resources cannot be deactivated", async () => {
  const mock = createFirebaseDb({
    resources: [
      { id: "legacy", nome: "Laboratório antigo", tipo: "Laboratório" },
      {
        id: "other-owner",
        name: "Sala de outra direção",
        criadoPorUid: "another-direction",
        ativo: true
      }
    ]
  });

  for (const id of ["legacy", "other-owner"]) {
    await assert.rejects(
      mock.FirebaseDB.deactivateResource(id),
      /só pode excluir espaços cadastrados pela sua própria conta/
    );
  }
  assert.equal(mock.updates.length, 0);
});

test("resource deactivation preserves associated tickets and hides it from active listings", async () => {
  const mock = createFirebaseDb({
    resources: [{
      id: "owned",
      nome: "Sala 12",
      name: "Sala 12",
      tipo: "Sala",
      type: "Sala",
      criadoPorUid: "direction-1",
      ativo: true
    }],
    tickets: [
      { id: "ticket-1", room: "Sala 12" },
      { id: "ticket-1", localNome: "Sala 12" },
      { id: "ticket-2", localNome: "Sala 12" }
    ]
  });

  const result = await mock.FirebaseDB.deactivateResource("owned");
  const activeResources = await mock.FirebaseDB.listResources();
  const allResources = await mock.FirebaseDB.listResources({ includeInactive: true });

  assert.equal(result.associatedTickets, 2);
  assert.equal(mock.updates.length, 1);
  assert.equal(mock.updates[0].id, "owned");
  assert.equal(mock.updates[0].changes.ativo, false);
  assert.equal(mock.getResource("owned").ativo, false);
  assert.equal(activeResources.length, 0);
  assert.equal(allResources[0].active, false);
});

test("non-direction profiles cannot create resources", async () => {
  const mock = createFirebaseDb({ role: "PROFESSOR" });

  await assert.rejects(
    mock.FirebaseDB.createResource({ name: "Sala 12", type: "Sala" }),
    /Somente a direção pode cadastrar espaços/
  );
  assert.equal(mock.created.length, 0);
});
