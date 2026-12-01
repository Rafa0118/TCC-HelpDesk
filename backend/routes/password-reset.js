const { randomUUID } = require("node:crypto");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { sendFirebasePasswordReset } = require("../services/firebase-password-reset");

const genericResponse = {
  message: "Se uma conta HelpDesk estiver associada a este e-mail, você receberá instruções para redefinir a senha."
};

const CONFIGURATION_ERROR_CODES = new Set([
  "API_KEY_HTTP_REFERRER_BLOCKED",
  "API_KEY_INVALID",
  "API_KEY_SERVICE_BLOCKED",
  "FIREBASE_WEB_API_KEY_MISSING",
  "INVALID_API_KEY",
  "OPERATION_NOT_ALLOWED",
  "PROJECT_NOT_FOUND",
  "PROJECT_NUMBER_MISMATCH",
  "SERVICE_DISABLED",
  "UNAUTHORIZED_DOMAIN"
]);

const RATE_LIMIT_ERROR_CODES = new Set([
  "QUOTA_EXCEEDED",
  "TOO_MANY_ATTEMPTS_TRY_LATER"
]);

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function safeCode(error) {
  return typeof error?.code === "string" && /^[A-Z0-9_/-]{1,48}$/i.test(error.code)
    ? error.code
    : "firebase_auth_request_error";
}

function createPasswordResetRouter({
  firebaseWebApiKey,
  fetchImpl = globalThis.fetch,
  logger = console,
  maxRequests = 5
}) {
  const router = express.Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: "too_many_requests",
        message: "Muitas solicitações. Aguarde antes de tentar novamente."
      });
    }
  });

  router.post("/recuperar-senha", limiter, async (request, response) => {
    const email = typeof request.body?.email === "string"
      ? request.body.email.trim().toLowerCase()
      : "";

    if (!isValidEmail(email)) {
      response.status(400).json({
        error: "invalid_email",
        message: "Informe um endereço de e-mail válido."
      });
      return;
    }

    const requestId = randomUUID();
    try {
      await sendFirebasePasswordReset({
        apiKey: firebaseWebApiKey,
        email,
        fetchImpl,
        allowNoEmailResponse: true
      });
      response.status(202).json(genericResponse);
    } catch (error) {
      const code = safeCode(error);
      logger.error("[password-reset] Firebase Auth request failed", { requestId, code });
      if (code === "EMAIL_NOT_FOUND") {
        response.status(202).json(genericResponse);
        return;
      }
      if (code === "INVALID_EMAIL") {
        response.status(400).json({
          error: "invalid_email",
          message: "Informe um endereço de e-mail válido."
        });
        return;
      }
      if (RATE_LIMIT_ERROR_CODES.has(code) || error?.status === 429) {
        response.status(429).json({
          error: "too_many_requests",
          message: "Muitas solicitações. Aguarde antes de tentar novamente."
        });
        return;
      }
      if (CONFIGURATION_ERROR_CODES.has(code)) {
        response.status(500).json({
          error: "firebase_configuration_invalid",
          message: "O serviço de redefinição está com uma configuração incompleta. Entre em contato com o suporte."
        });
        return;
      }
      if (code === "FIREBASE_AUTH_API_UNAVAILABLE" ||
          (Number.isInteger(error?.status) && error.status >= 500)) {
        response.status(503).json({
          error: "firebase_auth_unavailable",
          message: "Não foi possível enviar as instruções agora. Tente novamente mais tarde."
        });
        return;
      }
      response.status(500).json({
        error: "firebase_reset_internal_error",
        message: "Não foi possível processar a solicitação agora."
      });
    }
  });

  return router;
}

module.exports = { createPasswordResetRouter, isValidEmail };
