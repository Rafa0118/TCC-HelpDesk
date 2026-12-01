/* ============================================
   HELPIUM - Professor Page Logic
   Ticket management, profile modal
   ============================================ */

const ProfessorPage = {
  statusClassMap: {
    'Em espera': 'waiting', 'Em andamento': 'progress',
    'Em análise': 'progress', 'Concluído': 'done', 'Cancelado': 'cancelled'
  },

  CATEGORY_MAP: {
    'Rede': 'Rede e Conectividade',
    'Infraestrutura': 'Infraestrutura e Elétrica',
    'Acesso': 'Acesso e Contas',
    'Acesso/Credencial': 'Acesso e Contas',
    'Projetor/Audiovisual': 'Hardware',
    'Impressora': 'Hardware',
    'Sala de Aula': 'Hardware'
  },

  normalizeCategory(category) {
    if (!category) return '';
    return this.CATEGORY_MAP[category] || category;
  },

  getTicketPriority(ticket) {
    const categoryWeights = {
      Hardware: 3,
      Software: 2,
      Rede: 4,
      'Projetor/Audiovisual': 3,
      Impressora: 2,
      'Sala de Aula': 3,
      'Acesso/Credencial': 4,
      Infraestrutura: 3,
      Outros: 1
    };
    const priorityWeights = { Urgente: 4, Alta: 3, Média: 2, Baixa: 1 };
    const category = this.normalizeCategory(ticket.type || ticket.category || 'Outros');
    const priority = ticket.priority || 'Média';
    const total = (categoryWeights[category] || 1) + (priorityWeights[priority] || 2);

    if (total >= 6) return 'Urgente';
    if (total >= 4) return 'Alta';
    if (total >= 3) return 'Média';
    return 'Baixa';
  },

  escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },
  currentFilter: 'Todos',
  currentCategoryFilter: 'Todas',
  searchQuery: '',

  filterTicketList(tickets) {
    return tickets.filter((ticket) => {
      if (this.currentFilter !== 'Todos' && ticket.status !== this.currentFilter) {
        return false;
      }
      if (this.currentCategoryFilter !== 'Todas') {
        const cat = this.normalizeCategory(ticket.category || ticket.type || '');
        if (!cat.toLowerCase().includes(this.currentCategoryFilter.toLowerCase())) {
          return false;
        }
      }
      if (this.searchQuery) {
        const q = this.searchQuery.toLowerCase();
        const searchable = [
          ticket.id, ticket.title, ticket.room, ticket.category, ticket.type,
          ticket.description, ticket.technicianName, ticket.assignee
        ].some(value => String(value || '').toLowerCase().includes(q));
        if (!searchable) return false;
      }
      return true;
    });
  },

  bindFiltersAndSearch() {
    document.querySelectorAll('.filter-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.filter-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this.currentFilter = tab.dataset.filter || 'Todos';
        this.renderTickets();
      });
    });

    const catSelect = document.getElementById('filterCategorySelect');
    catSelect?.addEventListener('change', (e) => {
      this.currentCategoryFilter = e.target.value;
      this.renderTickets();
    });

    const searchInput = document.getElementById('ticketSearchInput');
    searchInput?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim();
      this.renderTickets();
    });
  },

  getTickets() {
    const user = Auth.getCurrentUser();
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) return [];
    return Tickets.getAll()
      .filter(ticket => String(ticket.requesterEmail || '').trim().toLowerCase() === email)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },



  async loadRooms() {
    const select = document.getElementById('ticketRoom');
    if (!select) return;
    try {
      const resources = await FirebaseDB.listResources();
      const rooms = [...new Set(resources.map((resource) => resource.name).filter(Boolean))].sort();
      select.innerHTML = '<option value="" disabled selected>Selecione um local...</option>' +
        (rooms.length
          ? rooms.map((room) => `<option value="${this.escapeHtml(room)}">${this.escapeHtml(room)}</option>`).join('')
          : '<option value="" disabled>Nenhum local cadastrado pela direção</option>');
    } catch (error) {
      select.innerHTML = '<option value="" disabled selected>Não foi possível carregar os locais</option>';
      Toast.error(error.message || 'Não foi possível carregar os locais cadastrados.');
    }
  },

  saveTickets(tickets) {
    const user = Auth.getCurrentUser();
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) return;

    const allTickets = Tickets.getAll();
    const ownTickets = tickets.map(ticket => ({
      ...ticket,
      requester: ticket.requester || user.name,
      requesterEmail: email
    }));
    const otherTickets = allTickets.filter(ticket =>
      String(ticket.requesterEmail || '').toLowerCase() !== email
    );
    return Tickets.save([...ownTickets, ...otherTickets]);
  },

  updateStats(tickets) {
    const total = tickets.length;
    const waiting = tickets.filter(t => t.status === 'Em espera' || t.status === 'Em análise').length;
    const inProgress = tickets.filter(t => t.status === 'Em andamento').length;
    const completed = tickets.filter(t => t.status === 'Concluído').length;

    const totalEl = document.getElementById('myTicketsTotal');
    const waitingEl = document.getElementById('myTicketsWaiting');
    const inProgressEl = document.getElementById('myTicketsProgress');
    const completedEl = document.getElementById('myTicketsCompleted');

    if (totalEl) totalEl.textContent = total;
    if (waitingEl) waitingEl.textContent = waiting;
    if (inProgressEl) inProgressEl.textContent = inProgress;
    if (completedEl) completedEl.textContent = completed;
  },

  formatTicketDate(value) {
    if (!value) return 'Data não informada';
    const parsed = value && typeof value.toDate === 'function'
      ? value.toDate()
      : new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString('pt-BR');
  },

  getTicketTimeline(ticket) {
    const events = Array.isArray(ticket.history)
      ? ticket.history.filter(event => event && typeof event === 'object')
      : [];
    const statusEvents = {
      'Em andamento': ['assigned', 'Atendimento em andamento'],
      'Em análise': ['assigned', 'Chamado em análise'],
      'Concluído': ['resolved', 'Chamado concluído'],
      'Cancelado': ['cancelled', 'Chamado cancelado']
    };

    if (!events.length) {
      events.push({
        message: 'Chamado registrado',
        actor: ticket.requester || 'Você',
        createdAt: ticket.createdAt || ticket.date
      });
    }

    const currentStatusEvent = statusEvents[ticket.status];
    if (currentStatusEvent && !events.some(event => event.type === currentStatusEvent[0])) {
      events.push({
        message: currentStatusEvent[1],
        actor: ticket.technicianName || ticket.assignee || 'Equipe técnica',
        createdAt: ticket.updatedAt || ticket.resolvedAtIso || ticket.createdAt || ticket.date
      });
    }

    return events.sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  },

  renderTickets() {
    const list = document.getElementById('professorTicketsList');
    if (!list) return;
    const tickets = this.getTickets();
    this.updateStats(tickets);
    this.renderRecentTickets(tickets);
    const filtered = this.filterTicketList(tickets);

    if (filtered.length === 0) {
      const message = tickets.length
        ? 'Nenhum chamado encontrado. Tente alterar os filtros ou a busca.'
        : 'Você ainda não tem chamados.';
      list.innerHTML = `<div class="professor-ticket-empty"><span class="material-symbols-outlined" aria-hidden="true">inbox</span><p>${message}</p></div>`;
      return;
    }

    list.innerHTML = filtered.map(ticket => {
      const cls = this.statusClassMap[ticket.status] || 'waiting';
      const dateStr = this.formatTicketDate(ticket.createdAt || ticket.date);
      const category = ticket.category || ticket.type || 'Outros';
      const priority = ticket.priority || 'Média';
      const room = ticket.room || '—';
      const technician = ticket.technicianName || ticket.assignee || 'Ainda não atribuído';
      const description = ticket.description || 'Nenhuma descrição adicional.';
      const report = ticket.resolution && typeof ticket.resolution === 'object' ? ticket.resolution : {};
      const resolution = report.details || ticket.resolutionDetails || '';
      const reportFields = [
        ['Domínio principal', report.category || ticket.resolutionCategory],
        ['Ação específica', report.action || ticket.resolutionAction],
        ['Visão detalhada', report.subcategory || ticket.resolutionSubcategory],
        ['Tempo de atendimento', report.timeSpent || ticket.resolutionTimeSpent],
        ['Peças utilizadas', report.parts || ticket.resolutionParts || 'Nenhuma peça informada.'],
        ['Procedimento técnico', resolution],
        ['Mensagem ao solicitante', report.userNote || ticket.resolutionUserNote || 'Nenhuma mensagem registrada.'],
        ['Concluído em', ticket.dataFechamento || ticket.resolvedAtIso || ticket.resolvedAt]
      ];
      const hasReport = reportFields.some(([, value]) => Boolean(value)) &&
        (ticket.status === 'Concluído' || Boolean(resolution));
      const reportHtml = hasReport
        ? `<div class="professor-ticket-report"><h4>Relatório do atendimento</h4>${reportFields.map(([label, value]) =>
          `<p><strong>${this.escapeHtml(label)}:</strong> ${this.escapeHtml(value ? (
            label === 'Concluído em' ? this.formatTicketDate(value) : value
          ) : 'Não informado')}</p>`
        ).join('')}</div>`
        : '';
      const timeline = this.getTicketTimeline(ticket);
      const comments = Array.isArray(ticket.comments)
        ? ticket.comments.filter(comment => comment && typeof comment === 'object')
        : [];
      const timelineHtml = timeline.map(event => `
        <li class="professor-ticket-event">
          <span class="professor-ticket-event-dot" aria-hidden="true"></span>
          <div><strong>${this.escapeHtml(event.message || 'Atualização do chamado')}</strong><span>${this.escapeHtml(this.formatTicketDate(event.createdAt))} · ${this.escapeHtml(event.actor || 'Sistema')}</span></div>
        </li>
      `).join('');
      const commentsHtml = comments.length
        ? `<ul class="professor-ticket-comments">${comments.map(comment => `<li><strong>${this.escapeHtml(comment.author || 'Usuário')}</strong><p>${this.escapeHtml(comment.message || '')}</p></li>`).join('')}</ul>`
        : '<p class="professor-ticket-no-comments">Nenhum comentário registrado.</p>';
      const cancelButton = ticket.status !== 'Concluído' && ticket.status !== 'Cancelado'
        ? `<button class="cancel-ticket-btn" type="button" data-ticket-id="${this.escapeHtml(ticket.id)}">Cancelar chamado</button>`
        : '';

      return `
        <article class="professor-ticket-card">
          <div class="professor-ticket-card-header">
            <div class="professor-ticket-title">
              <span class="professor-ticket-id">${this.escapeHtml(ticket.id)}</span>
              <h3>${this.escapeHtml(ticket.title)}</h3>
            </div>
            <span class="status ${cls}">${this.escapeHtml(ticket.status || 'Em espera')}</span>
          </div>
          <div class="professor-ticket-metadata">
            <span><span class="material-symbols-outlined" aria-hidden="true">location_on</span>${this.escapeHtml(room)}</span>
            <span><span class="material-symbols-outlined" aria-hidden="true">category</span>${this.escapeHtml(category)}</span>
            <span><span class="material-symbols-outlined" aria-hidden="true">flag</span>Prioridade ${this.escapeHtml(priority)}</span>
            <span><span class="material-symbols-outlined" aria-hidden="true">schedule</span>${this.escapeHtml(dateStr)}</span>
          </div>
          <details class="professor-ticket-details">
            <summary>Ver detalhes e histórico<span class="material-symbols-outlined" aria-hidden="true">expand_more</span></summary>
            <div class="professor-ticket-detail-content">
              <div class="professor-ticket-detail-columns">
                <div><h4>Descrição</h4><p class="professor-ticket-description">${this.escapeHtml(description)}</p></div>
                <div><h4>Atendimento</h4><p><strong>Responsável:</strong> ${this.escapeHtml(technician)}</p>${resolution ? `<p><strong>Solução:</strong> ${this.escapeHtml(resolution)}</p>` : ''}${reportHtml}</div>
              </div>
              <div class="professor-ticket-history">
                <h4>Histórico</h4>
                <ol>${timelineHtml}</ol>
              </div>
              <div class="professor-ticket-comments-section"><h4>Comentários</h4>${commentsHtml}</div>
            </div>
          </details>
          ${cancelButton}
        </article>
      `;
    }).join('');

    list.querySelectorAll('.cancel-ticket-btn').forEach(button => {
      button.addEventListener('click', async () => {
        const id = button.dataset.ticketId;
        try {
          await this.saveTickets(this.getTickets().map((ticket) => ticket.id === id
            ? { ...ticket, status: 'Cancelado' }
            : ticket));
          this.renderTickets();
          Toast.success('Chamado cancelado.');
        } catch (error) {
          Toast.error(error.message || 'Não foi possível cancelar o chamado.');
        }
      });
    });
  },

  renderRecentTickets(tickets) {
    const preview = document.getElementById('recentTicketsPreview');
    if (!preview) return;

    if (!tickets.length) {
      preview.innerHTML = '<div class="recent-ticket-empty"><p>Você ainda não tem chamados.</p><button class="secondary-btn recent-ticket-empty-action" type="button">Abrir primeiro chamado</button></div>';
      preview.querySelector('.recent-ticket-empty-action')?.addEventListener('click', () => this.openTicketModal());
      return;
    }

    preview.innerHTML = tickets.slice(0, 3).map((ticket) => {
      const statusClass = this.statusClassMap[ticket.status] || 'waiting';
      const priority = this.getTicketPriority(ticket);
      const priorityClass = {
        'Urgente': 'priority-urgent',
        'Alta': 'priority-high',
        'Média': 'priority-medium',
        'Baixa': 'priority-low'
      }[priority];

      return `<article class="recent-ticket-item">
        <div class="recent-ticket-main">
          <span class="recent-ticket-id">${this.escapeHtml(ticket.id)}</span>
          <h3>${this.escapeHtml(ticket.title)}</h3>
          <p>${this.escapeHtml(ticket.room || 'Local não informado')} · ${this.escapeHtml(ticket.date || this.formatTicketDate(ticket.createdAt))}</p>
        </div>
        <div class="recent-ticket-badges">
          <span class="status ${statusClass}">${this.escapeHtml(ticket.status)}</span>
          <span class="recent-ticket-priority ${priorityClass}">${this.escapeHtml(priority)}</span>
        </div>
      </article>`;
    }).join('');
  },

  async init() {
    const user = await Auth.requireAuth();
    if (!user || user.role !== 'professor') { window.location.href = Auth.loginUrl(); return; }
    await Tickets.load(user);
    if (user.name) document.getElementById('userName').textContent = user.name;
    Sidebar.init(); UserMenu.init(); Navigation.init(); Navigation.initBottomNav();
    ProfilePage.initEmbedded();
    Notifications.bindBell();
    this.bindTicketModal(); this.bindFiltersAndSearch();
    this.renderTickets();
    document.addEventListener('bottomNavNewTicket', () => this.openTicketModal());
    document.getElementById('supportBtn')?.addEventListener('click', () => {
      window.location.href = 'mailto:suporte@ihelpy.com?subject=Solicita\u00e7\u00e3o%20de%20suporte%20-%20Professor';
    });
    document.querySelectorAll('[data-action="profile"]').forEach((button) => {
      button.addEventListener('click', () => {
        Navigation.showSection('perfil');
        window.location.hash = '#perfil';
      });
    });
    document.querySelectorAll('.nav-item').forEach(button => {
      button.addEventListener('click', () => {
        const target = button.dataset.target;
        if (target === 'abrir-chamado') this.openTicketModal();
        else if (target && target.includes('.html')) {
          window.location.href = target;
          return;
        }
        else if (target && !target.includes('.html')) {
          Navigation.showSection(target);
        }
        Sidebar.closeMobileMenu();
      });
    });

    Navigation.openFromHash();

    // Ensure the Início section is visible (it is hidden by default via .section { display: none })
    const initialTarget = window.location.hash.slice(1);
    if (initialTarget === 'abrir-chamado') {
      Navigation.showSection('inicio');
      this.openTicketModal();
    }
    else if (document.getElementById(initialTarget)) Navigation.showSection(initialTarget);
    else Navigation.showSection('inicio');
  },

  bindTicketModal() {
    const overlay = document.getElementById('ticketModalOverlay');
    const photoInput = document.getElementById('ticketPhotoInput') || document.getElementById('ticketPhoto');
    const photoPreview = document.getElementById('ticketPhotoPreview');
    const photoWrap = document.getElementById('ticketPhotoPreviewWrap');
    const form = document.getElementById('ticketForm');

    document.getElementById('newTicketButton')?.addEventListener('click', () => this.openTicketModal());
    document.getElementById('fabNewTicket')?.addEventListener('click', () => this.openTicketModal());
    document.getElementById('closeTicketModalBtn')?.addEventListener('click', () => this.closeTicketModal());
    document.getElementById('cancelTicketBtn')?.addEventListener('click', () => this.closeTicketModal());

    photoInput?.addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      if (!file) { this.resetPhotoPreview(); return; }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        Toast.error('Selecione uma fotografia JPEG, PNG ou WebP de até 5 MB.');
        this.resetPhotoPreview();
        return;
      }
      this.photoPreviewUrl = URL.createObjectURL(file);
      if (photoPreview) photoPreview.src = this.photoPreviewUrl;
      photoWrap?.classList.add('has-image');
    });
    document.getElementById('removeTicketPhotoBtn')?.addEventListener('click', () => this.resetPhotoPreview());

    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const f = event.currentTarget;
      const title = f.title.value.trim();
      const room = f.room.value.trim();
      const description = f.description.value.trim();
      const category = f.category.value;
      if (!title || !room || !description) { Toast.warning('Preencha todos os campos obrigatórios.'); return; }

      const user = Auth.getCurrentUser();
      const submitButton = form.querySelector('[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      try {
        const ticket = await Tickets.create({
          title,
          room,
          category,
          type: category,
          locationDetails: f.location_details.value.trim(),
          description
        }, user, photoInput?.files?.[0] || null);
        this.renderTickets();
        f.reset();
        this.resetPhotoPreview();
        this.closeTicketModal();
        if (ticket.photoUploadError) {
          Toast.warning(`Chamado criado, mas a fotografia não foi armazenada: ${ticket.photoUploadError}`);
        } else {
          Toast.success('Chamado registrado com sucesso!');
        }
      } catch (error) {
        Toast.error(error.message || 'Não foi possível registrar o chamado.');
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });

    overlay?.addEventListener('click', (e) => { if (e.target === overlay) this.closeTicketModal(); });
  },

  async openTicketModal() {
    const o = document.getElementById('ticketModalOverlay');
    o?.classList.add('open'); o?.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    await this.loadRooms();
  },

  closeTicketModal() {
    const o = document.getElementById('ticketModalOverlay');
    o?.classList.remove('open'); o?.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    document.getElementById('ticketForm')?.reset(); this.resetPhotoPreview();
    Navigation.showSection('inicio');
  },

  resetPhotoPreview() {
    const p = document.getElementById('ticketPhotoPreview');
    const w = document.getElementById('ticketPhotoPreviewWrap');
    const i = document.getElementById('ticketPhotoInput') || document.getElementById('ticketPhoto');
    if (this.photoPreviewUrl) URL.revokeObjectURL(this.photoPreviewUrl);
    this.photoPreviewUrl = '';
    if (p) p.src = ''; w?.classList.remove('has-image'); if (i) i.value = '';
  },

  bindProfileModal() {
    const o = document.getElementById('profileModalOverlay');
    document.getElementById('closeProfileModalBtn')?.addEventListener('click', () => this.closeProfileModal());
    o?.addEventListener('click', (e) => { if (e.target === o) this.closeProfileModal(); });
  },

  openProfileModal() {
    const o = document.getElementById('profileModalOverlay');
    o?.classList.add('open'); o?.setAttribute('aria-hidden', 'false');
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.target === 'perfil'));
  },

};
