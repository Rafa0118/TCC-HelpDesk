const TicketPhotoApi = (() => {
  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

  function getBaseUrl() {
    const configured = window.HELPDESK_API_BASE_URL;
    if (typeof configured === "string" && configured.trim()) {
      return configured.replace(/\/+$/, "");
    }
    if (["localhost", "127.0.0.1", ""].includes(window.location.hostname)) {
      return "http://localhost:3000";
    }
    return window.location.origin;
  }

  async function request(path, options = {}) {
    const auth = window.FirebaseDB?.auth;
    const user = auth?.currentUser || await new Promise((resolve) => {
      if (typeof auth?.onAuthStateChanged !== "function") {
        resolve(null);
        return;
      }
      let unsubscribe = () => {};
      unsubscribe = auth.onAuthStateChanged((currentUser) => {
        unsubscribe();
        resolve(currentUser);
      });
    });
    if (!user) throw new Error("Sua sessão expirou. Entre novamente.");
    const token = await user.getIdToken();
    let response;
    try {
      response = await fetch(`${getBaseUrl()}/api/storage${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.headers || {})
        }
      });
    } catch (error) {
      const networkError = new Error("Não foi possível conectar ao serviço de fotografias.");
      networkError.cause = error;
      throw networkError;
    }

    if (response.status === 204) return null;
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("O serviço de fotografias retornou uma resposta inválida.");
    }
    if (!response.ok) {
      const requestError = new Error(result.message || "Não foi possível processar a fotografia.");
      requestError.code = result.error || "photo_request_failed";
      requestError.status = response.status;
      throw requestError;
    }
    return result;
  }

  async function upload(ticketId, file) {
    if (!file || !IMAGE_TYPES.has(file.type)) {
      throw new Error("Selecione uma fotografia JPEG, PNG ou WebP.");
    }
    if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
      throw new Error("A fotografia deve ter no máximo 5 MB.");
    }
    return request(`/tickets/${encodeURIComponent(ticketId)}/photo`, {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file
    });
  }

  async function getSignedPhoto(ticketId) {
    return request(`/tickets/${encodeURIComponent(ticketId)}/photo`);
  }

  return { getSignedPhoto, upload };
})();

window.TicketPhotoApi = TicketPhotoApi;
