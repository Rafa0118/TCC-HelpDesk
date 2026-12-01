const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { randomUUID } = require("node:crypto");
const { sendFirebasePasswordReset } = require("../services/firebase-password-reset");

function normalizedRole(profile = {}) {
  return String(profile.tipo || profile.role || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function safeCode(error) {
  return typeof error?.code === "string" && /^[A-Z0-9_/-]{1,48}$/i.test(error.code)
    ? error.code
    : "admin_user_error";
}

function retryAfterFor(request, windowMs) {
  const resetTime = request.rateLimit?.resetTime;
  const resetAt = resetTime ? new Date(resetTime).getTime() : NaN;
  return Math.max(1, Number.isFinite(resetAt)
    ? Math.ceil((resetAt - Date.now()) / 1000)
    : Math.ceil(windowMs / 1000));
}

function setRetryAfter(response, seconds) {
  response.set("Retry-After", String(seconds));
  return seconds;
}

function retryWaitMessage(seconds) {
  const wait = seconds >= 60
    ? `${Math.ceil(seconds / 60)} minuto(s)`
    : `${seconds} segundo(s)`;
  return `Aguarde ${wait} antes de tentar novamente.`;
}

const INVALID_TOKEN_CODES = new Set([
  "auth/argument-error",
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/invalid-id-token",
  "auth/user-disabled"
]);

const TEMPORARY_SERVICE_CODES = new Set([
  "auth/internal-error",
  "auth/network-request-failed",
  "auth/too-many-requests",
  "4",
  "8",
  "14",
  "eai_again",
  "econnaborted",
  "econnrefused",
  "econnreset",
  "econnection",
  "etimedout",
  "enotfound",
  "esocket",
  "deadline_exceeded",
  "deadline-exceeded",
  "resource_exhausted",
  "resource-exhausted",
  "unavailable"
]);

const FIREBASE_RESET_CONFIGURATION_CODES = new Set([
  "API_KEY_HTTP_REFERRER_BLOCKED",
  "API_KEY_INVALID",
  "API_KEY_SERVICE_BLOCKED",
  "INVALID_API_KEY",
  "OPERATION_NOT_ALLOWED",
  "PROJECT_NOT_FOUND",
  "PROJECT_NUMBER_MISMATCH",
  "SERVICE_DISABLED",
  "UNAUTHORIZED_DOMAIN",
  "FIREBASE_WEB_API_KEY_MISSING"
]);

const FIREBASE_RESET_RATE_LIMIT_CODES = new Set([
  "QUOTA_EXCEEDED",
  "TOO_MANY_ATTEMPTS_TRY_LATER"
]);

function isTemporaryServiceError(error) {
  const code = String(error?.code || "").toLowerCase();
  return TEMPORARY_SERVICE_CODES.has(code) || [4, 8, 14].includes(error?.code);
}

function sendDependencyFailure(response, error, { unavailableError, internalError, message }) {
  const unavailable = isTemporaryServiceError(error);
  response.status(unavailable ? 503 : 500).json({
    error: unavailable ? unavailableError : internalError,
    message
  });
}

function sendFirebaseResetFailure(response, error, requestId) {
  const code = error?.code;
  if (code === "EMAIL_NOT_FOUND") {
    response.status(404).json({
      error: "user_not_found",
      source: "firebase-auth",
      requestId,
      firebaseCode: safeCode(error),
      message: "O usuário selecionado não foi encontrado no Firebase Authentication."
    });
    return;
  }
  if (code === "INVALID_EMAIL") {
    response.status(409).json({
      error: "user_email_unavailable",
      source: "firebase-auth",
      requestId,
      firebaseCode: safeCode(error),
      message: "O Firebase não reconheceu um e-mail válido para esta conta."
    });
    return;
  }
  if (FIREBASE_RESET_RATE_LIMIT_CODES.has(code) || error?.status === 429) {
    if (Number.isInteger(error?.retryAfter)) {
      response.set("Retry-After", String(error.retryAfter));
    }
    response.status(429).json({
      error: "firebase_reset_rate_limited",
      source: "firebase-auth",
      requestId,
      firebaseCode: safeCode(error),
      upstreamStatus: Number.isInteger(error?.status) ? error.status : undefined,
      retryAfter: Number.isInteger(error?.retryAfter) ? error.retryAfter : undefined,
      message: "O Firebase limitou temporariamente os envios. Aguarde antes de tentar novamente."
    });
    return;
  }
  if (FIREBASE_RESET_CONFIGURATION_CODES.has(code)) {
    response.status(500).json({
      error: "firebase_reset_configuration_invalid",
      source: "firebase-auth",
      requestId,
      firebaseCode: safeCode(error),
      upstreamStatus: Number.isInteger(error?.status) ? error.status : undefined,
      message: "A configuração da Firebase Web API Key ou do Firebase Authentication precisa ser revisada."
    });
    return;
  }
  if (code === "FIREBASE_AUTH_API_UNAVAILABLE" ||
      (Number.isInteger(error?.status) && error.status >= 500)) {
    response.status(503).json({
      error: "firebase_auth_unavailable",
      source: "firebase-auth",
      requestId,
      firebaseCode: safeCode(error),
      upstreamStatus: Number.isInteger(error?.status) ? error.status : undefined,
      message: "O Firebase Authentication está temporariamente indisponível. Tente novamente."
    });
    return;
  }

  response.status(500).json({
    error: "firebase_reset_internal_error",
    source: "firebase-auth",
    requestId,
    firebaseCode: safeCode(error),
    upstreamStatus: Number.isInteger(error?.status) ? error.status : undefined,
    message: "O Firebase não confirmou o envio do e-mail. Tente novamente mais tarde."
  });
}

function createAdminUsersRouter({
  auth,
  db,
  firebaseWebApiKey,
  fetchImpl = globalThis.fetch,
  logger = console
}) {
  const router = express.Router();
  const resetWindowMs = 15 * 60 * 1000;
  const inFlightPasswordResets = new Set();
  const resetLimiter = rateLimit({
    windowMs: resetWindowMs,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler(request, response) {
      const requestId = randomUUID();
      const retryAfter = setRetryAfter(response, retryAfterFor(request, resetWindowMs));
      logger.warn("[admin-users] Password reset blocked by backend IP limit", {
        requestId,
        service: "express-rate-limit",
        scope: "ip",
        status: 429,
        retryAfter
      });
      response.status(429).json({
        error: "too_many_requests",
        source: "backend-ip-limit",
        requestId,
        retryAfter,
        message: `Muitas solicitações deste endereço. ${retryWaitMessage(retryAfter)}`
      });
    }
  });
  const actorRecipientLimiter = rateLimit({
    windowMs: resetWindowMs,
    limit: 5,
    keyGenerator: (request) => `${request.adminIdentity.uid}:${request.params.uid}`,
    standardHeaders: true,
    legacyHeaders: false,
    handler(request, response) {
      const requestId = randomUUID();
      const retryAfter = setRetryAfter(response, retryAfterFor(request, resetWindowMs));
      logger.warn("[admin-users] Password reset blocked by director-recipient limit", {
        requestId,
        service: "express-rate-limit",
        scope: "director-recipient",
        status: 429,
        retryAfter
      });
      response.status(429).json({
        error: "director_recipient_rate_limited",
        source: "backend-director-recipient-limit",
        requestId,
        retryAfter,
        message: `Este usuário recebeu solicitações recentes. ${retryWaitMessage(retryAfter)}`
      });
    }
  });

  async function authenticateResetRequest(request, response, next) {
    const identity = await requireDirector(request, response);
    if (!identity) return;
    request.adminIdentity = identity;
    next();
  }

  function preventDuplicatePasswordReset(request, response, next) {
    const key = `${request.adminIdentity.uid}:${request.params.uid}`;
    if (inFlightPasswordResets.has(key)) {
      const requestId = randomUUID();
      response.set("Retry-After", "1").status(409).json({
        error: "password_reset_in_progress",
        source: "duplicate-request",
        requestId,
        retryAfter: 1,
        message: "Já existe um envio em andamento para este usuário. Aguarde a resposta antes de tentar novamente."
      });
      logger.warn("[admin-users] Duplicate password reset request suppressed", {
        requestId,
        service: "backend",
        scope: "in-flight",
        status: 409
      });
      return;
    }

    inFlightPasswordResets.add(key);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      inFlightPasswordResets.delete(key);
    };
    response.once("finish", release);
    response.once("close", release);
    next();
  }

  async function requireDirector(request, response) {
    const header = request.get("authorization") || "";
    const match = header.match(/^Bearer ([^\s]+)$/i);
    if (!match) {
      response.status(401).json({ error: "unauthenticated", message: "Entre novamente para gerenciar usuários." });
      return null;
    }

    let identity;
    try {
      identity = await auth.verifyIdToken(match[1]);
    } catch (error) {
      if (INVALID_TOKEN_CODES.has(error?.code)) {
        logger.warn("[admin-users] Firebase token validation failed", { code: safeCode(error) });
        response.status(401).json({ error: "unauthenticated", message: "Sua sessão expirou. Entre novamente." });
        return null;
      }
      logger.error("[admin-users] Firebase token verification failed", { code: safeCode(error) });
      sendDependencyFailure(response, error, {
        unavailableError: "firebase_auth_unavailable",
        internalError: "firebase_auth_internal_error",
        message: "Não foi possível validar a sessão agora. Tente novamente."
      });
      return null;
    }

    try {
      const actorSnapshot = await db.collection("usuarios").doc(identity.uid).get();
      if (!actorSnapshot.exists || normalizedRole(actorSnapshot.data()) !== "direcao") {
        response.status(403).json({ error: "forbidden", message: "Somente a direção pode gerenciar usuários." });
        return null;
      }
    } catch (error) {
      logger.error("[admin-users] Director profile lookup failed", { code: safeCode(error) });
      sendDependencyFailure(response, error, {
        unavailableError: "admin_user_service_unavailable",
        internalError: "admin_user_internal_error",
        message: "Não foi possível validar a autorização agora. Tente novamente."
      });
      return null;
    }

    return identity;
  }

  router.delete("/users/:uid", async (request, response) => {
    const identity = await requireDirector(request, response);
    if (!identity) return;

    const targetUid = request.params.uid;
    if (!targetUid || targetUid === identity.uid) {
      response.status(400).json({ error: "invalid_user", message: "Não é permitido remover a própria conta." });
      return;
    }

    try {
      const users = db.collection("usuarios");
      const targetReference = users.doc(targetUid);
      const targetSnapshot = await targetReference.get();
      if (!targetSnapshot.exists) {
        response.status(404).json({ error: "user_not_found", message: "O perfil solicitado não foi encontrado." });
        return;
      }

      if (normalizedRole(targetSnapshot.data()) === "direcao") {
        const allUsers = await users.get();
        const otherDirectors = allUsers.docs.filter((item) =>
          item.id !== targetUid && normalizedRole(item.data()) === "direcao"
        );
        if (otherDirectors.length === 0) {
          response.status(409).json({
            error: "last_director",
            message: "A última conta da direção não pode ser removida."
          });
          return;
        }
      }

      try {
        await auth.deleteUser(targetUid);
      } catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
      }
      await targetReference.delete();
      response.json({ message: "Conta e perfil removidos." });
    } catch (error) {
      logger.error("[admin-users] Account removal failed", { code: safeCode(error) });
      response.status(503).json({
        error: "user_removal_unavailable",
        message: "Não foi possível remover a conta agora. Tente novamente."
      });
    }
  });

  router.post(
    "/users/:uid/password-reset",
    resetLimiter,
    authenticateResetRequest,
    preventDuplicatePasswordReset,
    actorRecipientLimiter,
    async (request, response) => {
      const requestId = randomUUID();

      const targetUid = request.params.uid;
      if (!targetUid) {
        response.status(400).json({ error: "invalid_user", message: "Selecione um usuário válido." });
        return;
      }

      let targetSnapshot;
      try {
        targetSnapshot = await db.collection("usuarios").doc(targetUid).get();
      } catch (error) {
        logger.error("[admin-users] Recipient profile lookup failed", { code: safeCode(error) });
        sendDependencyFailure(response, error, {
          unavailableError: "recipient_profile_unavailable",
          internalError: "recipient_profile_internal_error",
          message: "Não foi possível consultar o perfil selecionado agora. Tente novamente."
        });
        return;
      }
      if (!targetSnapshot.exists) {
        response.status(404).json({ error: "user_not_found", message: "O usuário selecionado não foi encontrado." });
        return;
      }

      const targetProfile = targetSnapshot.data();
      if (!["professor", "tecnico", "direcao"].includes(normalizedRole(targetProfile))) {
        response.status(404).json({ error: "user_not_found", message: "O usuário selecionado não foi encontrado." });
        return;
      }

      let targetUser;
      try {
        targetUser = await auth.getUser(targetUid);
      } catch (error) {
        if (error.code === "auth/user-not-found" || error.code === "auth/invalid-uid") {
          response.status(404).json({ error: "user_not_found", message: "O usuário selecionado não foi encontrado." });
          return;
        }
        logger.error("[admin-users] Firebase recipient lookup failed", { code: safeCode(error) });
        sendDependencyFailure(response, error, {
          unavailableError: "recipient_account_unavailable",
          internalError: "recipient_account_internal_error",
          message: "Não foi possível consultar a conta selecionada no Firebase agora."
        });
        return;
      }

      const authEmail = String(targetUser.email || "").trim().toLowerCase();
      const profileEmail = String(targetProfile.email || "").trim().toLowerCase();
      if (!authEmail || !profileEmail) {
        response.status(409).json({
          error: "user_email_unavailable",
          message: "A conta selecionada não possui um e-mail de recuperação válido."
        });
        return;
      }
      if (authEmail !== profileEmail) {
        response.status(409).json({
          error: "user_profile_mismatch",
          message: "Os dados de e-mail desta conta precisam ser revisados antes do envio."
        });
        return;
      }

      try {
        await sendFirebasePasswordReset({
          apiKey: firebaseWebApiKey,
          email: authEmail,
          fetchImpl
        });
      } catch (error) {
        logger.error("[admin-users] Firebase password reset request failed", {
          requestId,
          service: error?.service || "firebase-auth",
          source: "firebase-auth",
          code: safeCode(error),
          status: Number.isInteger(error?.status) ? error.status : undefined,
          retryAfter: Number.isInteger(error?.retryAfter) ? error.retryAfter : undefined
        });
        sendFirebaseResetFailure(response, error, requestId);
        return;
      }

      response.json({
        message: "Link de redefinição enviado ao e-mail cadastrado.",
        requestId
      });
    }
  );

  return router;
}

module.exports = { createAdminUsersRouter };
