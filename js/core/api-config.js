window.HelpdeskApiConfig = (() => {
  function getBaseUrl() {
    const configuredBaseUrl = window.HELPDESK_API_BASE_URL;
    let baseUrl = typeof configuredBaseUrl === "string" && configuredBaseUrl.trim()
      ? configuredBaseUrl.trim()
      : (["localhost", "127.0.0.1", ""].includes(window.location.hostname)
        ? "http://localhost:3000"
        : window.location.origin);

    baseUrl = baseUrl.replace(/\/+$/, "").replace(/\/api$/i, "");
    return `${baseUrl}/api`;
  }

  return { getBaseUrl };
})();
