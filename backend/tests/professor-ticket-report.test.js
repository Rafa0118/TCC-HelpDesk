const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sourcePath = path.join(__dirname, "..", "..", "js", "pages", "professor.js");
const source = fs.readFileSync(sourcePath, "utf8");

test("professor ticket details show the complete saved completion report read-only", () => {
  const ticketList = {
    innerHTML: "",
    querySelectorAll: () => []
  };
  const context = {
    Auth: {
      getCurrentUser: () => ({ email: "professor@example.com" })
    },
    Tickets: {
      getAll: () => [{
        id: "#ABC123",
        requesterEmail: "professor@example.com",
        requester: "Professora",
        title: "Projetor sem imagem",
        room: "Sala 12",
        status: "Concluído",
        technicianName: "Técnico responsável",
        resolution: {
          category: "Hardware",
          action: "Reparo",
          subcategory: "Troca de cabo",
          timeSpent: "30 minutos",
          parts: "Cabo HDMI",
          details: "Cabo <substituído> e testado.",
          userNote: "Equipamento liberado."
        },
        resolutionCategory: "Hardware",
        resolutionAction: "Reparo",
        resolutionSubcategory: "Troca de cabo",
        resolutionTimeSpent: "30 minutos",
        resolutionParts: "Cabo HDMI",
        resolutionDetails: "Cabo <substituído> e testado.",
        resolutionUserNote: "Equipamento liberado.",
        dataFechamento: "2026-12-01T12:00:00.000Z",
        history: []
      }]
    },
    document: {
      getElementById(id) {
        return id === "professorTicketsList" ? ticketList : null;
      }
    }
  };

  vm.createContext(context);
  vm.runInContext(`${source}\nglobalThis.testProfessorPage = ProfessorPage;`, context, {
    filename: sourcePath
  });
  context.testProfessorPage.renderTickets();

  for (const field of [
    "Responsável:",
    "Relatório do atendimento",
    "Domínio principal:",
    "Ação específica:",
    "Visão detalhada:",
    "Tempo de atendimento:",
    "Peças utilizadas:",
    "Procedimento técnico:",
    "Mensagem ao solicitante:",
    "Concluído em:"
  ]) {
    assert.ok(ticketList.innerHTML.includes(field), `missing report field: ${field}`);
  }
  assert.ok(ticketList.innerHTML.includes("Cabo &lt;substituído&gt; e testado."));
  assert.ok(ticketList.innerHTML.includes("Equipamento liberado."));
  assert.ok(!ticketList.innerHTML.includes("data-ticket-id"));
});
