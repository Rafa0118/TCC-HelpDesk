const PhotoFullscreenViewer = (() => {
  let overlay;
  let viewerImage;
  let closeButton;
  let returnFocusTo;
  let previousOverflow;

  function close() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    viewerImage.removeAttribute("src");
    document.body.style.overflow = previousOverflow;
    if (returnFocusTo?.isConnected) returnFocusTo.focus();
  }

  function show(url, alt, focusTarget) {
    if (!url) return;
    returnFocusTo = focusTarget;
    viewerImage.src = url;
    viewerImage.alt = alt || "Fotografia do chamado";
    previousOverflow = document.body.style.overflow;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    closeButton.focus();
  }

  function open(image) {
    if (!image?.src) return;
    show(image.currentSrc || image.src, image.alt, image);
  }

  function openUrl(url, alt, focusTarget) {
    show(url, alt, focusTarget);
  }

  function init() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.className = "photo-fullscreen-overlay";
    overlay.hidden = true;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Fotografia em tela cheia");
    closeButton = document.createElement("button");
    closeButton.className = "photo-fullscreen-close";
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Fechar fotografia");
    closeButton.textContent = "Fechar";
    viewerImage = document.createElement("img");
    viewerImage.className = "photo-fullscreen-image";
    overlay.append(closeButton, viewerImage);
    document.body.appendChild(overlay);

    viewerImage.addEventListener("error", () => {
      if (overlay.hidden) return;
      close();
      window.Toast?.error?.("O acesso temporário à fotografia expirou. Solicite a imagem novamente.");
    });
    closeButton.addEventListener("click", close);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close();
    });
    document.addEventListener("click", (event) => {
      const image = event.target.closest?.("[data-photo-fullscreen]");
      if (image) open(image);
    });
    document.addEventListener("keydown", (event) => {
      if (overlay.hidden) return;
      if (event.key === "Escape") {
        close();
      } else if (event.key === "Tab") {
        event.preventDefault();
        closeButton.focus();
      }
    });
  }

  return { init, openUrl };
})();

window.PhotoFullscreenViewer = PhotoFullscreenViewer;
