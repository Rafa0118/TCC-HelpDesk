const { randomUUID } = require("node:crypto");
const express = require("express");
const { checkSupabaseStorage } = require("../services/supabase-storage");

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const IMAGE_TYPES = {
  "image/jpeg": { extension: "jpg", matches: (file) => file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff },
  "image/png": { extension: "png", matches: (file) => file.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  "image/webp": { extension: "webp", matches: (file) => file.toString("ascii", 0, 4) === "RIFF" && file.toString("ascii", 8, 12) === "WEBP" }
};

function normalizedRole(profile = {}) {
  return String(profile.tipo || profile.role || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function safeCode(error) {
  return typeof error?.code === "string" && /^[A-Z0-9_/-]{1,48}$/i.test(error.code)
    ? error.code
    : "storage_error";
}

function validTicketId(ticketId) {
  return typeof ticketId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(ticketId);
}

function validPhotoPath(photoPath, uid, ticketId) {
  if (typeof photoPath !== "string") return false;
  const prefix = `${uid}/${ticketId}/`;
  if (!photoPath.startsWith(prefix)) return false;
  const filename = photoPath.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i.test(filename);
}

function createTicketPhotoRouter({ auth, db, storage, bucket = "chamados", logger = console }) {
  const router = express.Router();

  async function authenticate(request, response, next) {
    const header = request.get("authorization") || "";
    const match = header.match(/^Bearer ([^\s]+)$/i);
    if (!match) {
      response.status(401).json({ error: "unauthenticated", message: "Entre novamente para acessar as fotografias." });
      return;
    }

    try {
      request.identity = await auth.verifyIdToken(match[1]);
      if (!request.identity?.uid) throw new Error("Verified Firebase token has no UID.");
      next();
    } catch (error) {
      logger.warn("[ticket-photos] Firebase token validation failed", { code: safeCode(error) });
      response.status(401).json({ error: "unauthenticated", message: "Sua sessão expirou. Entre novamente." });
    }
  }

  async function loadProfile(request, response, next) {
    try {
      const snapshot = await db.collection("usuarios").doc(request.identity.uid).get();
      if (!snapshot.exists) {
        response.status(403).json({ error: "forbidden", message: "Seu perfil não está autorizado a acessar fotografias." });
        return;
      }
      request.profile = snapshot.data() || {};
      request.role = normalizedRole(request.profile);
      if (!["professor", "tecnico", "direcao"].includes(request.role)) {
        response.status(403).json({ error: "forbidden", message: "Seu perfil não está autorizado a acessar fotografias." });
        return;
      }
      next();
    } catch (error) {
      logger.error("[ticket-photos] Firebase profile lookup failed", { code: safeCode(error) });
      response.status(503).json({ error: "profile_unavailable", message: "Não foi possível validar seu perfil agora." });
    }
  }

  router.post(
    "/tickets/:ticketId/photo",
    authenticate,
    loadProfile,
    express.raw({ type: Object.keys(IMAGE_TYPES), limit: MAX_FILE_SIZE }),
    async (request, response) => {
      const { ticketId } = request.params;
      if (!validTicketId(ticketId)) {
        response.status(400).json({ error: "invalid_ticket", message: "Identificador do chamado inválido." });
        return;
      }
      if (request.role !== "professor") {
        response.status(403).json({ error: "forbidden", message: "Somente o solicitante pode anexar fotografia ao chamado." });
        return;
      }
      if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
        response.status(400).json({ error: "invalid_image", message: "Envie uma imagem JPEG, PNG ou WebP." });
        return;
      }
      if (request.body.length > MAX_FILE_SIZE) {
        response.status(413).json({ error: "image_too_large", message: "A fotografia deve ter no máximo 5 MB." });
        return;
      }

      const type = IMAGE_TYPES[request.get("content-type")?.split(";")[0].trim().toLowerCase()];
      if (!type || request.body.length < 12 || !type.matches(request.body)) {
        response.status(400).json({ error: "invalid_image", message: "O conteúdo enviado não corresponde a uma imagem JPEG, PNG ou WebP válida." });
        return;
      }

      const ticketReference = db.collection("chamados").doc(ticketId);
      let ticketSnapshot;
      try {
        ticketSnapshot = await ticketReference.get();
      } catch (error) {
        logger.error("[ticket-photos] Firebase ticket lookup failed", { code: safeCode(error) });
        response.status(503).json({ error: "ticket_unavailable", message: "Não foi possível consultar o chamado agora." });
        return;
      }
      if (!ticketSnapshot.exists) {
        response.status(404).json({ error: "ticket_not_found", message: "Crie o chamado antes de anexar a fotografia." });
        return;
      }
      const currentTicket = ticketSnapshot.data() || {};
      if (currentTicket.usuarioId !== request.identity.uid) {
        response.status(403).json({ error: "forbidden", message: "Você não pode anexar fotografia a este chamado." });
        return;
      }
      if (currentTicket.photoPath) {
        response.status(409).json({ error: "photo_already_exists", message: "Este chamado já possui uma fotografia anexada." });
        return;
      }

      const filename = `${randomUUID()}.${type.extension}`;
      const photoPath = `${request.identity.uid}/${ticketId}/${filename}`;
      let uploadStarted = false;
      try {
        await checkSupabaseStorage(storage, bucket);
        uploadStarted = true;
        const { error } = await storage.storage.from(bucket).upload(photoPath, request.body, {
          cacheControl: "300",
          contentType: request.get("content-type").split(";")[0].trim().toLowerCase(),
          upsert: false
        });
        if (error) throw error;
      } catch (error) {
        if (error.code === "BUCKET_NOT_PRIVATE") {
          response.status(503).json({ error: "bucket_not_private", message: "O bucket de fotografias precisa estar configurado como privado." });
          return;
        }
        if (uploadStarted) {
          try {
            const { error: cleanupError } = await storage.storage.from(bucket).remove([photoPath]);
            if (cleanupError) throw cleanupError;
          } catch (cleanupError) {
            logger.error("[ticket-photos] Supabase cleanup failed", { code: safeCode(cleanupError) });
          }
        }
        logger.error("[ticket-photos] Supabase upload failed", { code: safeCode(error) });
        response.status(503).json({ error: "storage_unavailable", message: "Não foi possível armazenar a fotografia agora. Tente novamente." });
        return;
      }

      try {
        await db.runTransaction(async (transaction) => {
          const currentSnapshot = await transaction.get(ticketReference);
          if (!currentSnapshot.exists || currentSnapshot.data()?.usuarioId !== request.identity.uid) {
            const error = new Error("Ticket ownership changed during upload.");
            error.code = "TICKET_OWNERSHIP_CHANGED";
            throw error;
          }
          if (currentSnapshot.data()?.photoPath) {
            const error = new Error("Ticket already has a photo.");
            error.code = "TICKET_PHOTO_EXISTS";
            throw error;
          }
          transaction.update(ticketReference, { photoBucket: bucket, photoPath });
        });
        response.status(201).json({ bucket, path: photoPath });
      } catch (error) {
        try {
          const { error: cleanupError } = await storage.storage.from(bucket).remove([photoPath]);
          if (cleanupError) throw cleanupError;
        } catch (cleanupError) {
          logger.error("[ticket-photos] Supabase cleanup failed", { code: safeCode(cleanupError) });
        }
        if (error.code === "TICKET_OWNERSHIP_CHANGED") {
          response.status(403).json({ error: "forbidden", message: "Você não pode anexar fotografia a este chamado." });
          return;
        }
        if (error.code === "TICKET_PHOTO_EXISTS") {
          response.status(409).json({ error: "photo_already_exists", message: "Este chamado já possui uma fotografia anexada." });
          return;
        }
        logger.error("[ticket-photos] Firestore photo metadata update failed", { code: safeCode(error) });
        response.status(503).json({ error: "photo_metadata_unavailable", message: "A fotografia não pôde ser vinculada ao chamado." });
      }
    }
  );

  router.get("/tickets/:ticketId/photo", authenticate, loadProfile, async (request, response) => {
    response.set("Cache-Control", "no-store");
    const { ticketId } = request.params;
    if (!validTicketId(ticketId)) {
      response.status(400).json({ error: "invalid_ticket", message: "Identificador do chamado inválido." });
      return;
    }

    let ticket;
    try {
      const snapshot = await db.collection("chamados").doc(ticketId).get();
      if (!snapshot.exists) {
        response.status(404).json({ error: "ticket_not_found", message: "Chamado não encontrado." });
        return;
      }
      ticket = snapshot.data() || {};
    } catch (error) {
      logger.error("[ticket-photos] Firebase ticket lookup failed", { code: safeCode(error) });
      response.status(503).json({ error: "ticket_unavailable", message: "Não foi possível consultar o chamado agora." });
      return;
    }

    const ownerUid = ticket.usuarioId;
    if (request.role === "professor" && ownerUid !== request.identity.uid) {
      response.status(403).json({ error: "forbidden", message: "Você não tem autorização para visualizar esta fotografia." });
      return;
    }
    if (!["professor", "tecnico", "direcao"].includes(request.role)) {
      response.status(403).json({ error: "forbidden", message: "Você não tem autorização para visualizar esta fotografia." });
      return;
    }
    if (!ticket.photoPath) {
      response.status(404).json({ error: "photo_not_found", message: "Este chamado não possui fotografia anexada." });
      return;
    }
    if (ticket.photoBucket && ticket.photoBucket !== bucket) {
      response.status(404).json({ error: "photo_not_found", message: "A fotografia deste chamado não está disponível." });
      return;
    }
    if (!validPhotoPath(ticket.photoPath, ownerUid, ticketId)) {
      response.status(404).json({ error: "photo_not_found", message: "A fotografia deste chamado não está disponível." });
      return;
    }

    try {
      await checkSupabaseStorage(storage, bucket);
      const { data, error } = await storage.storage.from(bucket).createSignedUrl(ticket.photoPath, 300);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error("Supabase did not return a signed URL.");
      response.json({ url: data.signedUrl, expiresIn: 300 });
    } catch (error) {
      if (error?.code === "NoSuchBucket") {
        response.status(503).json({ error: "bucket_unavailable", message: "O armazenamento de fotografias não está configurado corretamente." });
        return;
      }
      if (error?.code === "BUCKET_NOT_PRIVATE") {
        response.status(503).json({ error: "bucket_not_private", message: "O bucket de fotografias precisa estar configurado como privado." });
        return;
      }
      if (error?.statusCode === "404" || error?.status === 404 ||
          ["NotFound", "NoSuchKey", "ResourceNotFound"].includes(error?.code)) {
        response.status(404).json({ error: "photo_file_not_found", message: "O arquivo da fotografia não existe mais no armazenamento." });
        return;
      }
      logger.error("[ticket-photos] Signed URL generation failed", { code: safeCode(error) });
      response.status(503).json({ error: "storage_unavailable", message: "Não foi possível gerar o acesso temporário à fotografia. Tente novamente." });
    }
  });

  return router;
}

module.exports = { createTicketPhotoRouter, validPhotoPath };
