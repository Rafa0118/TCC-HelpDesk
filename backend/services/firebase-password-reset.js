const PASSWORD_RESET_ENDPOINT = "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode";
const REQUEST_TIMEOUT_MS = 10000;

function firebaseErrorCode(payload) {
  const message = payload?.error?.message;
  if (typeof message !== "string") return "FIREBASE_AUTH_ERROR";
  const match = message.match(/^([A-Z0-9_]+)/);
  return match ? match[1] : "FIREBASE_AUTH_ERROR";
}

function retryAfterSeconds(headers) {
  const value = headers?.get?.("retry-after");
  if (!value) return undefined;

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.max(1, Math.ceil(seconds));

  const retryAt = Date.parse(value);
  if (!Number.isFinite(retryAt)) return undefined;
  return Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
}

function createRequestError(code, status, retryAfter) {
  const error = new Error("Firebase Authentication password reset request failed.");
  error.code = code;
  error.service = "firebase-auth";
  if (Number.isInteger(status)) error.status = status;
  if (Number.isInteger(retryAfter)) error.retryAfter = retryAfter;
  return error;
}

async function sendFirebasePasswordReset({
  apiKey,
  email,
  fetchImpl = globalThis.fetch,
  allowNoEmailResponse = false
}) {
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw createRequestError("FIREBASE_WEB_API_KEY_MISSING");
  }
  if (typeof fetchImpl !== "function") {
    throw createRequestError("FIREBASE_AUTH_API_UNAVAILABLE");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetchImpl(
      `${PASSWORD_RESET_ENDPOINT}?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Firebase-Locale": "pt-BR"
        },
        body: JSON.stringify({ requestType: "PASSWORD_RESET", email }),
        signal: controller.signal
      }
    );
  } catch {
    throw createRequestError("FIREBASE_AUTH_API_UNAVAILABLE");
  } finally {
    clearTimeout(timeout);
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw createRequestError("FIREBASE_AUTH_INVALID_RESPONSE", response.status);
  }

  if (!response.ok) {
    throw createRequestError(
      firebaseErrorCode(result),
      response.status,
      retryAfterSeconds(response.headers)
    );
  }

  if (typeof result?.email !== "string" && allowNoEmailResponse) return null;
  if (typeof result?.email !== "string" ||
      result.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
    throw createRequestError("FIREBASE_AUTH_INVALID_RESPONSE", response.status);
  }

  return result.email;
}

module.exports = { sendFirebasePasswordReset };
