const fs = require("node:fs");
const path = require("node:path");
const nodemailer = require("nodemailer");

const templatePath = path.join(__dirname, "..", "templates", "password-reset.html");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);
}

function renderPasswordResetEmail(resetLink) {
  const template = fs.readFileSync(templatePath, "utf8");
  return template.replace("{{RESET_LINK}}", escapeHtml(resetLink));
}

function createEmailService({ host, port, user, pass, from, initialStatus = "configured" }) {
  const missingConfiguration = !host || !port || !user || !pass || !from;
  if (missingConfiguration || initialStatus !== "configured") {
    const status = initialStatus === "unavailable"
      ? "unavailable"
      : (missingConfiguration ? "unconfigured" : initialStatus);
    return {
      getStatus() {
        return status;
      },
      async verify() {
        return false;
      },
      async sendPasswordReset() {
        const error = new Error("SMTP is not configured.");
        error.code = "SMTP_UNCONFIGURED";
        throw error;
      }
    };
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: { user, pass }
  });
  let status = "configured";

  return {
    transporter,
    getStatus() {
      return status;
    },
    async verify() {
      try {
        await transporter.verify();
        status = "connected";
        return true;
      } catch (error) {
        status = "unavailable";
        throw error;
      }
    },
    async sendPasswordReset(email, resetLink) {
      const html = renderPasswordResetEmail(resetLink);
      const text = [
        "Redefinição de senha",
        "",
        "Olá!",
        "",
        "Recebemos uma solicitação para redefinir a senha da sua conta no HelpDesk.",
        "Para cadastrar uma nova senha, acesse o link abaixo:",
        resetLink,
        "",
        "Se você não solicitou a redefinição da sua senha, ignore este e-mail. Nenhuma alteração será realizada na sua conta.",
        "",
        "Equipe HelpDesk"
      ].join("\n");

      try {
        await transporter.sendMail({
          from,
          to: email,
          subject: "Redefinição de senha",
          text,
          html,
          disableFileAccess: true,
          disableUrlAccess: true
        });
        status = "connected";
      } catch (error) {
        status = "unavailable";
        throw error;
      }
    }
  };
}

module.exports = { createEmailService, renderPasswordResetEmail };
