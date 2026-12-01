(function () {
  const burger = document.getElementById('burger');
  const nav = document.getElementById('nav');
  const header = document.querySelector('.header');

  /* ---------- menu mobile ---------- */
  function toggleMenu(open) {
    const aberto = typeof open === 'boolean' ? open : !nav.classList.contains('is-open');
    nav.classList.toggle('is-open', aberto);
    burger.setAttribute('aria-expanded', String(aberto));
    burger.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
  }
  burger.addEventListener('click', () => toggleMenu());
  nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => toggleMenu(false)));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleMenu(false); });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1024) toggleMenu(false);
  });

  /* ---------- header com sombra ao rolar ---------- */
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  document.getElementById('ano').textContent = new Date().getFullYear();

  /* ---------- coruja: os olhos acompanham o ponteiro ---------- */
  const olhos = Array.from(document.querySelectorAll('.coruja .olho')).map(olho => ({
    branco: olho.querySelector('.branco'),
    pupila: olho.querySelector('.pupila')
  }));
  const MAX = 13; // deslocamento máximo da pupila (unidades do SVG)
  let quadro = null;

  function olhar(x, y) {
    olhos.forEach(({ branco, pupila }) => {
      const r = branco.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy) || 1;
      const forca = Math.min(MAX, dist / 14);
      pupila.style.transform = 'translate(' + (dx / dist * forca) + 'px,' + (dy / dist * forca) + 'px)';
    });
  }
  document.addEventListener('pointermove', e => {
    if (quadro) return;
    quadro = requestAnimationFrame(() => { quadro = null; olhar(e.clientX, e.clientY); });
  }, { passive: true });

  /* ---------- fade in/out do conteúdo ao entrar e sair da viewport ---------- */
  let revealObserver = null;
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

  function setupScrollReveal() {
    if (!('IntersectionObserver' in window) || motionPreference.matches) return;

    const targets = document.querySelectorAll(
      'main .section__head, main .cards, main .steps, main .bento, ' +
      'main .split, main .stats, main .quote, main .faq, main .cta, footer .footer__in'
    );
    if (!targets.length) return;

    targets.forEach(target => target.classList.add('scroll-reveal'));
    document.documentElement.classList.add('js-scroll-reveal-ready');

    revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        entry.target.classList.toggle('is-visible', entry.isIntersecting);
      });
    }, {
      threshold: [0, 0.12],
      rootMargin: '0px 0px -6% 0px'
    });

    targets.forEach(target => revealObserver.observe(target));
  }

  function teardownScrollReveal() {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    document.documentElement.classList.remove('js-scroll-reveal-ready');
    document.querySelectorAll('.scroll-reveal').forEach(target => {
      target.classList.remove('scroll-reveal', 'is-visible');
    });
  }

  setupScrollReveal();
  if (typeof motionPreference.addEventListener === 'function') {
    motionPreference.addEventListener('change', event => {
      if (event.matches) teardownScrollReveal();
      else setupScrollReveal();
    });
  }

  /* ---------- formulário: abre o cliente de e-mail configurado ---------- */
  const form = document.getElementById('form-contato');
  const msg = document.getElementById('form-msg');

  document.querySelectorAll('[data-contato-trigger]').forEach(trigger => {
    trigger.addEventListener('click', event => {
      event.preventDefault();
      toggleMenu(false);
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });

      window.setTimeout(() => {
        const nome = form.querySelector('[name="nome"]');
        if (nome) nome.focus({ preventScroll: true });
      }, 500);
    });
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const nome = form.nome.value.trim();
    const email = form.email.value.trim();
    if (!nome || !/^\S+@\S+\.\S+$/.test(email)) {
      msg.textContent = 'Preencha seu nome e um e-mail válido.';
      msg.className = 'form__msg is-error';
      return;
    }
    const escola = form.escola.value.trim();
    const mensagem = form.mensagem.value.trim();
    const subject = encodeURIComponent(`Contato iHelpy — ${escola || nome}`);
    const body = encodeURIComponent(`Nome: ${nome}\nE-mail: ${email}\nEscola: ${escola || 'Não informada'}\n\n${mensagem}`);
    msg.textContent = 'Seu aplicativo de e-mail será aberto para concluir o envio.';
    msg.className = 'form__msg is-ok';
    window.location.href = `mailto:lyncecode@gmail.com?subject=${subject}&body=${body}`;
  });
})();