(() => {
  const isStandalone = () =>
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const installButtons = [];
  let deferredInstallPrompt = null;
  let waitingWorker = null;
  let updateRequested = false;
  let updateReady = false;

  function addIosInstructions(host) {
    if (!isIos || isStandalone()) return;

    const details = document.createElement("details");
    details.className = "pwa-ios-help";
    const summary = document.createElement("summary");
    summary.textContent = "Como instalar no iPhone/iPad";
    const steps = document.createElement("ol");
    [
      "Abra o iHelpy pelo Safari.",
      "Toque no botão de compartilhamento.",
      "Selecione “Adicionar à Tela de Início”.",
      "Confirme a instalação."
    ].forEach((text) => {
      const step = document.createElement("li");
      step.textContent = text;
      steps.append(step);
    });
    details.append(summary, steps);
    host.append(details);
    return details;
  }

  function addInstallButton(host, kind) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Instalar iHelpy";
    button.hidden = true;
    button.className = kind === "menu"
      ? "pwa-menu-button"
      : (kind === "landing" ? "btn btn--outline pwa-install-button" : "support-btn pwa-install-button");
    button.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      installButtons.forEach((installButton) => {
        installButton.hidden = true;
      });

      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch (error) {
        console.warn("[pwa] Install prompt could not be completed", { name: error.name });
      }
    });
    host.append(button);
    installButtons.push(button);
  }

  function setupInstallControls() {
    if (isStandalone()) return;

    const menu = document.getElementById("userMenu");
    if (menu) {
      const logoutButton = menu.querySelector('[data-action="logout"]');
      const installButton = document.createElement("button");
      installButton.type = "button";
      installButton.textContent = "Instalar iHelpy";
      installButton.className = "pwa-menu-button";
      installButton.hidden = true;
      installButton.addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        installButtons.forEach((button) => {
          button.hidden = true;
        });
        try {
          await promptEvent.prompt();
          await promptEvent.userChoice;
        } catch (error) {
          console.warn("[pwa] Install prompt could not be completed", { name: error.name });
        }
      });
      menu.insertBefore(installButton, logoutButton || null);
      installButtons.push(installButton);
      addIosInstructions(menu);
    }

    const login = document.querySelector(".login-form-wrap");
    if (login) {
      addInstallButton(login, "login");
      addIosInstructions(login);
    }

    document.querySelectorAll(".header__cta, .nav__cta-mobile").forEach((host) => {
      addInstallButton(host, "landing");
      addIosInstructions(host);
    });
  }

  function isFormPending() {
    if (document.querySelector('form[data-pwa-pending="true"]')) return true;
    const loginForm = document.getElementById("loginForm");
    return Boolean(loginForm && Array.from(loginForm.elements).some((field) =>
      "value" in field && field.value !== field.defaultValue && field.value !== ""));
  }

  function createNotice(className, message, actionLabel, onAction) {
    const notice = document.createElement("div");
    notice.className = `pwa-status-notice ${className}`;
    notice.hidden = true;
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");

    const text = document.createElement("p");
    text.textContent = message;
    notice.append(text);

    if (actionLabel && onAction) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = actionLabel;
      button.addEventListener("click", onAction);
      notice.append(button);
    }
    document.body.append(notice);
    return { notice, text, action: notice.querySelector("button") };
  }

  function setupFormProtection() {
    document.addEventListener("input", (event) => {
      const form = event.target.form;
      if (form) form.dataset.pwaPending = "true";
    }, true);
    document.addEventListener("change", (event) => {
      const form = event.target.form;
      if (form) form.dataset.pwaPending = "true";
    }, true);
    document.addEventListener("submit", (event) => {
      if (event.target instanceof HTMLFormElement) {
        event.target.dataset.pwaPending = "true";
      }
    }, true);
    document.addEventListener("reset", (event) => {
      if (event.target instanceof HTMLFormElement) {
        window.setTimeout(() => {
          delete event.target.dataset.pwaPending;
        }, 0);
      }
    }, true);
  }

  function setupOfflineNotice() {
    const { notice } = createNotice(
      "pwa-offline-notice",
      "Sem conexão com a internet. Login, chamados e fotografias precisam de conexão."
    );
    notice.hidden = window.navigator.onLine;
    window.addEventListener("offline", () => {
      notice.hidden = false;
    });
    window.addEventListener("online", () => {
      notice.hidden = true;
    });
  }

  function setupServiceWorkerUpdates() {
    if (!("serviceWorker" in window.navigator)) return;

    let updateNotice;
    function showUpdate(worker) {
      waitingWorker = worker;
      if (!updateNotice) {
        updateNotice = createNotice(
          "pwa-update-notice",
          "Uma atualização do iHelpy está disponível.",
          "Atualizar",
          () => {
            if (isFormPending()) {
              updateNotice.text.textContent = "Conclua ou descarte o que está preenchendo antes de atualizar.";
              return;
            }
            if (updateReady) {
              window.location.reload();
              return;
            }
            if (waitingWorker) {
              updateRequested = true;
              waitingWorker.postMessage({ type: "SKIP_WAITING" });
            }
          }
        );
      }
      updateNotice.notice.hidden = false;
    }

    window.navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!updateRequested) return;
      if (isFormPending()) {
        updateReady = true;
        updateRequested = false;
        if (updateNotice) {
          updateNotice.text.textContent = "Atualização pronta. Conclua ou descarte o formulário antes de recarregar.";
          updateNotice.action.textContent = "Recarregar";
        }
        return;
      }
      window.location.reload();
    });

    window.navigator.serviceWorker.register("/service-worker.js", { scope: "/" })
      .then((registration) => {
        const checkWaitingWorker = () => {
          if (registration.waiting && window.navigator.serviceWorker.controller) {
            showUpdate(registration.waiting);
          }
        };
        checkWaitingWorker();
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" &&
                window.navigator.serviceWorker.controller) {
              checkWaitingWorker();
            }
          });
        });
        registration.update().catch((error) => {
          console.warn("[pwa] Service worker update check failed", { name: error.name });
        });
      })
      .catch((error) => {
        console.error("[pwa] Service worker registration failed", { name: error.name });
      });
  }

  setupInstallControls();
  setupFormProtection();
  setupOfflineNotice();
  setupServiceWorkerUpdates();

  window.addEventListener("beforeinstallprompt", (event) => {
    if (isStandalone()) return;
    event.preventDefault();
    deferredInstallPrompt = event;
    installButtons.forEach((button) => {
      button.hidden = false;
    });
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installButtons.forEach((button) => {
      button.hidden = true;
    });
  });
})();
