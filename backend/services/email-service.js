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

function safeErrorCode(error) {
  return typeof error?.code === "string" && /^[A-Z0-9_/-]{1,48}$/i.test(error.code)
    ? error.code
    : "smtp_error";
}

function getServiceErrorCode(emailService, fallback) {
  const code = emailService.getLastErrorCode?.();
  return typeof code === "string" && /^[A-Z0-9_/-]{1,48}$/i.test(code)
    ? code
    : fallback;
}

function unavailableService(status, errorCode) {
  return {
    getStatus() {
      return status;
    },
    getLastErrorCode() {
      return errorCode;
    },
    async verify() {
      if (status === "unconfigured") return false;
      const error = new Error("SMTP transport is unavailable.");
      error.code = errorCode;
      throw error;
    },
    async sendPasswordReset() {
      const error = new Error(status === "unconfigured"
        ? "SMTP is not configured."
        : "SMTP transport is unavailable.");
      error.code = errorCode;
      throw error;
    }
  };
}

async function ensureEmailServiceConnected(emailService) {
  if (!emailService) return { connected: false, errorCode: "SMTP_UNCONFIGURED" };
  if (emailService.getStatus?.() === "connected") return { connected: true, errorCode: null };
  if (emailService.getStatus?.() === "unconfigured") {
    return {
      connected: false,
      errorCode: getServiceErrorCode(emailService, "SMTP_UNCONFIGURED")
    };
  }
  if (typeof emailService.verify !== "function") {
    return {
      connected: false,
      errorCode: getServiceErrorCode(emailService, "SMTP_UNAVAILABLE")
    };
  }

  try {
    await emailService.verify();
  } catch (error) {
    return {
      connected: false,
      errorCode: safeErrorCode(error),
      responseCode: Number.isInteger(error.responseCode) ? error.responseCode : null
    };
  }

  const connected = emailService.getStatus?.() === "connected";
  return {
    connected,
    errorCode: connected ? null : getServiceErrorCode(emailService, "SMTP_UNAVAILABLE")
  };
}

function createEmailService({
  host,
  port,
  user,
  pass,
  from,
  initialStatus = "configured",
  createTransport = nodemailer.createTransport
}) {
  const configValues = [host, port, user, pass, from];
  const missingConfiguration = configValues.some((value) => !value);
  if (missingConfiguration || initialStatus !== "configured") {
    const hasSmtpCredentialsOrIdentity = [host, user, pass, from].some((value) => Boolean(value));
    const status = hasSmtpCredentialsOrIdentity ? "unavailable" : "unconfigured";
    const errorCode = status === "unconfigured"
      ? "SMTP_UNCONFIGURED"
      : "SMTP_CONFIGURATION_INVALID";
    return unavailableService(status, errorCode);
  }

  let transporter;
  try {
    transporter = createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      auth: { user, pass }
    });
  } catch (error) {
    return unavailableService("unavailable", safeErrorCode(error));
  }
  let status = "unavailable";
  let lastErrorCode = "SMTP_NOT_VERIFIED";

  return {
    transporter,
    getStatus() {
      return status;
    },
    getLastErrorCode() {
      return lastErrorCode;
    },
    async verify() {
      try {
        await transporter.verify();
        status = "connected";
        lastErrorCode = null;
        return true;
      } catch (error) {
        status = "unavailable";
        lastErrorCode = safeErrorCode(error);
        throw error;
      }
    },
    async sendPasswordReset(email, resetLink) {
      if (status !== "connected") {
        const error = new Error("SMTP must be verified before sending email.");
        error.code = lastErrorCode || "SMTP_UNAVAILABLE";
        throw error;
      }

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
        const result = await transporter.sendMail({
          from,
          to: email,
          subject: "Redefinição de senha",
          text,
          html,
          disableFileAccess: true,
          disableUrlAccess: true
        });
        if (!Array.isArray(result?.accepted) || result.accepted.length === 0) {
          const error = new Error("SMTP did not accept the reset email recipient.");
          error.code = "SMTP_RECIPIENT_REJECTED";
          throw error;
        }
        status = "connected";
        lastErrorCode = null;
      } catch (error) {
        if (error.code === "SMTP_RECIPIENT_REJECTED") {
          status = "connected";
          lastErrorCode = null;
        } else {
          status = "unavailable";
          lastErrorCode = safeErrorCode(error);
        }
        throw error;
      }
    }
  };
}

module.exports = {
  createEmailService,
  ensureEmailServiceConnected,
  renderPasswordResetEmail
};
