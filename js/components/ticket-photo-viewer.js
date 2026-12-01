const TicketPhotoViewer = (() => {
  function bind() {
    if (document.getElementById('ticketPhotoLightbox')) return;
    const overlay = document.createElement('div');
    overlay.id = 'ticketPhotoLightbox';
    overlay.className = 'ticket-photo-lightbox';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Fotografia do chamado em tela cheia');
    overlay.innerHTML = `
      <button class="ticket-photo-lightbox-close" type="button" aria-label="Fechar fotografia">Fechar</button>
      <img class="ticket-photo-lightbox-image" alt="Fotografia ampliada do chamado">
    `;
    document.body.appendChild(overlay);
    const enlargedImage = overlay.querySelector('img');
    const closeButton = overlay.querySelector('button');

    const close = () => {
      overlay.hidden = true;
      enlargedImage.removeAttribute('src');
      document.body.style.overflow = '';
    };

    document.addEventListener('click', (event) => {
      const thumbnail = event.target.closest('img.problem-thumbnail');
      if (thumbnail && !thumbnail.hidden && thumbnail.src) {
        enlargedImage.src = thumbnail.src;
        overlay.hidden = false;
        document.body.style.overflow = 'hidden';
        closeButton.focus();
      } else if (event.target === overlay || event.target === closeButton) {
        close();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !overlay.hidden) {
        close();
      }
    });
  }

  return { bind };
})();
