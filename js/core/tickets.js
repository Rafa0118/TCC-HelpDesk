const Tickets = {
  cache: [],

  async load(user) {
    const records = await FirebaseDB.listTickets(user);
    this.cache = records.map((ticket) => this.normalize(ticket))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    this.dispatchChanged();
    return this.getAll();
  },

  getAll() {
    return [...this.cache];
  },

  async save(tickets) {
    const previous = this.cache;
    const normalized = tickets.map((ticket) => this.normalize(ticket));
    const user = Auth.getCurrentUser();
    if (!user) throw new Error('Sua sessão expirou. Entre novamente.');

    this.cache = normalized;
    this.dispatchChanged();

    try {
      const previousById = new Map(previous.map((ticket) => [ticket.dbId, ticket]));
      const fields = [
        'status', 'priority', 'title', 'type', 'category', 'room', 'description',
        'requester', 'requesterEmail', 'assignee', 'assigneeEmail', 'technicianName',
        'resolution', 'resolutionCategory', 'resolutionAction', 'resolutionSubcategory',
        'resolutionTimeSpent', 'resolutionParts', 'resolutionDetails', 'resolutionUserNote',
        'resolvedAt', 'resolvedAtIso', 'history', 'comments', 'rating', 'reopenedReason',
        'updatedAt'
      ];

      for (const ticket of normalized) {
        const oldTicket = previousById.get(ticket.dbId);
        if (!oldTicket || !ticket.dbId) continue;
        const changes = {};
        for (const field of fields) {
          if (JSON.stringify(ticket[field]) !== JSON.stringify(oldTicket[field])) {
            changes[field] = ticket[field];
          }
        }
        if (!Object.keys(changes).length) continue;
        if (user.role === 'professor') {
          if (changes.status !== 'Cancelado' || Object.keys(changes).some((field) => field !== 'status')) {
            throw new Error('Professores só podem cancelar os próprios chamados.');
          }
          await FirebaseDB.updateTicket(oldTicket, { status: changes.status }, user);
        } else {
          await FirebaseDB.updateTicket(oldTicket, changes, user);
        }
      }
      return this.getAll();
    } catch (error) {
      try {
        await this.load(user);
      } catch (reloadError) {
        console.error('Não foi possível recarregar os chamados após falha ao salvar.', reloadError);
        this.cache = previous;
        this.dispatchChanged();
      }
      throw error;
    }
  },

  normalize(ticket = {}) {
    const status = this.normalizeStatus(ticket.status);
    const category = TicketConfig.CATEGORY_ALIASES[ticket.category || ticket.type] || ticket.category || ticket.type || 'Outros';
    const priority = TicketConfig.PRIORITIES.includes(ticket.priority) ? ticket.priority : this.priorityFor(category);
    const createdAt = this.iso(ticket.createdAt) || this.brDate(ticket.date, ticket.time) || new Date().toISOString();
    const resolution = ticket.resolution || {
      category: ticket.resolutionCategory || '',
      action: ticket.resolutionAction || '',
      subcategory: ticket.resolutionSubcategory || '',
      timeSpent: ticket.resolutionTimeSpent || '',
      parts: ticket.resolutionParts || '',
      details: ticket.resolutionDetails || '',
      userNote: ticket.resolutionUserNote || ''
    };
    const id = String(ticket.id || this.nextId());
    const assignee = String(ticket.assignee || ticket.technicianName || '').trim();

    return {
      ...ticket,
      id: id.startsWith('#') ? id : `#${id}`,
      title: String(ticket.title || 'Chamado sem título').trim(),
      room: String(ticket.room || 'Local não informado').trim(),
      category,
      type: category,
      priority,
      status,
      requester: ticket.requester || ticket.requesterName || 'Professor(a)',
      requesterEmail: String(ticket.requesterEmail || '').toLowerCase(),
      assignee,
      assigneeEmail: String(ticket.assigneeEmail || '').toLowerCase(),
      technicianName: assignee,
      description: ticket.description || '',
      photo: '',
      createdAt,
      updatedAt: this.iso(ticket.updatedAt) || createdAt,
      date: ticket.date || this.date(createdAt),
      time: ticket.time || this.time(createdAt),
      resolvedAtIso: this.iso(ticket.dataFechamento) || this.iso(ticket.resolvedAtIso) ||
        (status === 'Concluído' ? this.brDate(ticket.resolvedAt) : ''),
      resolvedAt: ticket.resolvedAt || '',
      resolution,
      resolutionCategory: resolution.category,
      resolutionAction: resolution.action,
      resolutionSubcategory: resolution.subcategory,
      resolutionTimeSpent: resolution.timeSpent,
      resolutionParts: resolution.parts,
      resolutionDetails: resolution.details,
      resolutionUserNote: resolution.userNote,
      history: Array.isArray(ticket.history) ? ticket.history : [],
      comments: Array.isArray(ticket.comments) ? ticket.comments : [],
      rating: ticket.rating || null,
      slaDueAt: this.iso(ticket.slaDueAt) ||
        new Date(new Date(createdAt).getTime() + TicketConfig.SLA_HOURS[priority] * 3600000).toISOString(),
      reopenedReason: ticket.reopenedReason || ''
    };
  },

  normalizeStatus(status) {
    const aliases = { Aberto: 'Em espera', Resolvido: 'Concluído' };
    const normalized = aliases[status] || status;
    return Object.values(TicketConfig.STATUSES).includes(normalized) ? normalized : 'Em espera';
  },

  priorityFor(category) {
    const weight = TicketConfig.CATEGORY_WEIGHTS[category] || 1;
    return weight >= 4 ? 'Alta' : weight >= 3 ? 'Média' : 'Baixa';
  },

  nextId() {
    const highest = this.cache.reduce((max, ticket) =>
      Math.max(max, Number(String(ticket.id || '').replace(/\D/g, '')) || 0), 0);
    return `#${highest + 1}`;
  },

  find(id) {
    return this.getAll().find((ticket) => String(ticket.id) === String(id)) || null;
  },

  async create(data, actor = {}, photoFile = null) {
    const now = new Date().toISOString();
    const category = TicketConfig.CATEGORY_ALIASES[data.category || data.type] ||
      data.category || data.type || 'Outros';
    const priority = TicketConfig.PRIORITIES.includes(data.priority)
      ? data.priority
      : this.priorityFor(category);
    if (!TicketConfig.PRIORITIES.includes(priority)) {
      throw new Error('Não foi possível determinar uma prioridade válida para o chamado.');
    }
    const created = await FirebaseDB.createTicket({
      ...data,
      priority,
      status: 'Em espera',
      createdAt: now,
      updatedAt: now,
      requester: data.requester || actor.name,
      requesterEmail: data.requesterEmail || actor.email,
      history: [this.event('created', 'Chamado aberto', actor)]
    }, actor, photoFile);
    const ticket = this.normalize(created);
    this.cache = [ticket, ...this.cache];
    this.dispatchChanged();
    if (created.photoUploadError) ticket.photoUploadError = created.photoUploadError;
    return ticket;
  },

  async assign(id, technician, actor = {}) {
    const ticket = this.find(id);
    if (!ticket) throw new Error('Chamado não encontrado.');
    if (!ticket.dbId) throw new Error('Não foi possível identificar o chamado no Firestore.');
    if (ticket.tecnicoId || ticket.assigneeEmail || ticket.assignee || ticket.technicianName) {
      throw new Error(`Este chamado já foi assumido por ${ticket.assignee || ticket.technicianName || ticket.assigneeEmail}.`);
    }
    if (ticket.status !== 'Em espera' && ticket.status !== 'Aberto') {
      throw new Error('Somente chamados disponíveis podem ser assumidos.');
    }

    const updated = this.normalize(await FirebaseDB.claimTicket(ticket.dbId));
    this.cache = this.cache.map((cached) =>
      cached.dbId === updated.dbId ? updated : cached);
    this.dispatchChanged();
    if (updated.requesterEmail) Notifications.create({
      recipientEmail: updated.requesterEmail,
      title: 'Chamado em atendimento',
      message: `${updated.id} foi assumido por ${updated.technicianName}.`,
      ticketId: updated.id,
      type: 'info'
    });
    return updated;
  },

  async resolve(id, resolution, actor = {}) {
    return this.mutate(id, (ticket) => {
      this.assertOpen(ticket);
      this.assertAssignedTo(ticket, actor);
      if (!resolution.details) throw new Error('Informe os detalhes da resolução para concluir o chamado.');
      const now = new Date().toISOString();
      const full = { ...ticket.resolution, ...resolution };
      return {
        ...ticket,
        status: 'Concluído',
        assignee: actor.name || ticket.assignee,
        assigneeEmail: actor.email || ticket.assigneeEmail,
        technicianName: actor.name || ticket.technicianName,
        resolvedAtIso: now,
        resolvedAt: this.dateTime(now),
        resolution: full,
        resolutionCategory: full.category,
        resolutionAction: full.action,
        resolutionSubcategory: full.subcategory,
        resolutionTimeSpent: full.timeSpent,
        resolutionParts: full.parts,
        resolutionDetails: full.details,
        resolutionUserNote: full.userNote,
        history: [...ticket.history, this.event('resolved', 'Chamado concluído', actor)]
      };
    }, (ticket) => {
      if (ticket.requesterEmail) Notifications.create({
        recipientEmail: ticket.requesterEmail,
        title: 'Chamado concluído',
        message: `${ticket.id} foi concluído.`,
        ticketId: ticket.id,
        type: 'success'
      });
    });
  },

  async reopen(id, reason, actor = {}) {
    if (!String(reason || '').trim()) throw new Error('Informe o motivo para reabrir o chamado.');
    return this.mutate(id, (ticket) => {
      if (!this.closed(ticket)) throw new Error('Apenas chamados encerrados podem ser reabertos.');
      return {
        ...ticket,
        status: 'Em espera',
        resolvedAtIso: '',
        resolvedAt: '',
        reopenedReason: reason.trim(),
        history: [...ticket.history, this.event('reopened', `Chamado reaberto: ${reason.trim()}`, actor)]
      };
    });
  },

  async addComment(id, message, actor = {}) {
    if (!String(message || '').trim()) throw new Error('Escreva uma mensagem antes de enviar.');
    return this.mutate(id, (ticket) => ({
      ...ticket,
      comments: [...ticket.comments, {
        id: `comment-${Date.now()}`,
        message: message.trim(),
        author: actor.name || 'Usuário',
        authorEmail: actor.email || '',
        createdAt: new Date().toISOString()
      }],
      history: [...ticket.history, this.event('comment', 'Novo comentário adicionado', actor)]
    }));
  },

  async mutate(id, transform, afterSave) {
    const tickets = this.getAll();
    const index = tickets.findIndex((ticket) => String(ticket.id) === String(id));
    if (index < 0) throw new Error('Chamado não encontrado.');
    const updated = this.normalize(transform(tickets[index]));
    updated.updatedAt = new Date().toISOString();
    tickets[index] = updated;
    await this.save(tickets);
    if (afterSave) afterSave(updated);
    return updated;
  },

  dispatchChanged() {
    document.dispatchEvent(new CustomEvent('ihelpy:tickets-changed', {
      detail: { tickets: this.getAll() }
    }));
  },

  closed(ticket) {
    return TicketConfig.CLOSED_STATUSES.includes(ticket.status);
  },

  assertOpen(ticket) {
    if (this.closed(ticket)) throw new Error('Chamados encerrados são somente leitura. Reabra-o para continuar.');
  },

  assertAssignedTo(ticket, actor = {}) {
    if (ticket.tecnicoId) {
      if (!actor.uid || ticket.tecnicoId !== actor.uid) {
        throw new Error('Somente o técnico responsável pode concluir este chamado.');
      }
      return;
    }
    const assignedEmail = String(ticket.assigneeEmail || '').trim().toLowerCase();
    const actorEmail = String(actor.email || '').trim().toLowerCase();
    if (assignedEmail) {
      if (!actorEmail || assignedEmail !== actorEmail) throw new Error('Somente o técnico responsável pode concluir este chamado.');
      return;
    }
    const assignedName = String(ticket.assignee || ticket.technicianName || '').trim().toLowerCase();
    const actorName = String(actor.name || '').trim().toLowerCase();
    if (!assignedName || !actorName || assignedName !== actorName) {
      throw new Error('Assuma o chamado antes de registrar a resolução.');
    }
  },

  event(type, message, actor = {}) {
    return {
      id: `history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      message,
      actor: actor.name || 'Sistema',
      createdAt: new Date().toISOString()
    };
  },

  iso(value) {
    if (!value) return '';
    const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  },

  brDate(value, time = '00:00') {
    const match = String(value || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (!match) return '';
    const parts = String(time || '00:00').match(/\d{1,2}:\d{2}/)?.[0].split(':').map(Number) || [0, 0];
    return new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]), parts[0], parts[1]).toISOString();
  },

  date(value) {
    return new Date(value).toLocaleDateString('pt-BR');
  },

  time(value) {
    return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  },

  dateTime(value) {
    return `${this.date(value)} ${this.time(value)}`;
  }
};
