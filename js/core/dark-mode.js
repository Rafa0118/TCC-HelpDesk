/* ============================================
   iHelpy - Tema claro/escuro
   - O tema vive em document.documentElement.dataset.theme ("light" | "dark")
   - Persistido no localStorage (dentro de try/catch)
   - Primeira visita: segue prefers-color-scheme
   - A logo da marca troca junto com o tema
   ============================================ */

const DarkMode = (() => {
  const STORAGE_KEY = 'helpium-theme';
  const LOGO_FILES = { light: '512-clara.png', dark: '512.png' };

  function getStored() {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch {
      return null;
    }
  }

  function store(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* armazenamento indisponível: o tema vale só nesta sessão */
    }
  }

  function systemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function current() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  // As páginas ficam em /dashboard/, então as imagens estão um nível acima
  function imgBase() {
    return window.location.pathname.includes('/dashboard/') ? '../img/' : 'img/';
  }

  function updateLogos() {
    const src = imgBase() + LOGO_FILES[current()];

    // Logos já presentes como <img> (professor e técnico)
    document.querySelectorAll('.brand img, .header-brand img').forEach(img => {
      img.src = src;
      img.alt = 'iHelpy';
    });

    // Marcas desenhadas por CSS (direção): recebem a logo como <img>
    document.querySelectorAll('.brand-mark, .header-brand-mark').forEach(mark => {
      let img = mark.querySelector('img.brand-logo');
      if (!img) {
        img = document.createElement('img');
        img.className = 'brand-logo';
        img.alt = 'iHelpy';
        img.width = 38;
        img.height = 38;
        mark.appendChild(img);
      }
      img.src = src;
    });
  }

  function applyBranding() {
    document.title = document.title.replace(/helpium/i, 'iHelpy');
    document.querySelectorAll('.header-brand-name').forEach(el => {
      el.textContent = 'ihelpy';
    });
    document.querySelectorAll('.header-brand').forEach(el => el.setAttribute('aria-label', 'iHelpy'));
  }

  function updateAllToggles() {
    const isDark = current() === 'dark';
    document.querySelectorAll('.theme-toggle').forEach(btn => {
      const icon = btn.querySelector('.material-symbols-outlined');
      if (icon) icon.textContent = isDark ? 'light_mode' : 'dark_mode';
      btn.setAttribute('aria-label', isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro');
      btn.setAttribute('aria-pressed', String(isDark));
    });
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', isDark ? '#020722' : '#ffffff');
  }

  function setTheme(theme, persist = true) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    if (persist) store(next);
    updateAllToggles();
    updateLogos();
  }

  function toggle() {
    setTheme(current() === 'dark' ? 'light' : 'dark');
  }

  function injectToggle() {
    const headerTools = document.querySelector('.header-tools');
    if (!headerTools || headerTools.querySelector('.theme-toggle')) return;

    const btn = document.createElement('button');
    btn.className = 'header-action theme-toggle';
    btn.type = 'button';
    btn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">dark_mode</span>';
    btn.addEventListener('click', toggle);

    // Entra antes do sino de notificações
    const bell = headerTools.querySelector('.header-action, .bell');
    if (bell && bell !== btn) {
      headerTools.insertBefore(btn, bell);
    } else {
      headerTools.prepend(btn);
    }
  }

  function init() {
    setTheme(getStored() || systemTheme(), false);

    // Acompanha o sistema enquanto a pessoa não escolher um tema
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
        if (!getStored()) setTheme(e.matches ? 'dark' : 'light', false);
      });
    }

    injectToggle();
    applyBranding();
    updateAllToggles();
    updateLogos();
  }

  return {
    init,
    toggle,
    current,
    getCurrentTheme: current,
    enableDark: () => setTheme('dark'),
    disableDark: () => setTheme('light')
  };
})();
