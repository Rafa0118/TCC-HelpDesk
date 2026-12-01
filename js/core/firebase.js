/* ============================================
   iHelpy - Firebase data and authentication
   ============================================ */

const FirebaseDB = (() => {
  const config = {
    apiKey: 'AIzaSyBWAYx36FezxNh231UrjhOfT1TfxR-cHY4',
    authDomain: 'helpdesktcc10.firebaseapp.com',
    projectId: 'helpdesktcc10',
    storageBucket: 'helpdesktcc10.firebasestorage.app',
    messagingSenderId: '1009242010672',
    appId: '1:1009242010672:web:8596b39487048a5c7e69f5'
  };
  const app = firebase.apps.find((item) => item.name === '[DEFAULT]') || firebase.initializeApp(config);
  const auth = app.auth();
  const db = app.firestore();
  const roles = { professor: 'PROFESSOR', tecnico: 'TECNICO', direcao: 'DIRECAO' };
  const roleLabels = { PROFESSOR: 'professor', TECNICO: 'tecnico', DIRECAO: 'direcao' };
  const statusToDb = { 'Em espera': 'PENDENTE', Aberto: 'PENDENTE', 'Em andamento': 'EM_ATENDIMENTO', 'Concluído': 'CONCLUIDO', Resolvido: 'CONCLUIDO', Cancelado: 'CANCELADO' };
  const statusFromDb = { PENDENTE: 'Em espera', EM_ATENDIMENTO: 'Em andamento', CONCLUIDO: 'Concluído', CANCELADO: 'Cancelado' };
  const priorityToDb = { Baixa: 'BAIXA', Média: 'MODERADA', Alta: 'ALTA', Urgente: 'ALTA' };
  const priorityFromDb = { BAIXA: 'Baixa', MODERADA: 'Média', ALTA: 'Alta' };
  const sessionKey = 'helpium_logged_user';

  function normalizeRole(value) {
    const normalized = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return roleLabels[normalized] || String(value || '').toLowerCase();
  }

  function profileFromData(uid, data) {
    return {
      uid,
      name: data.nome || data.name || '',
      email: data.email || '',
      role: normalizeRole(data.tipo || data.role),
      createdAt: data.criadoEm?.toDate?.()?.toISOString?.() || ''
    };
  }

  function cacheSession(user) {
    localStorage.setItem(sessionKey, JSON.stringify(user));
    return user;
  }

  function assertNoUndefined(value, path = 'document') {
    if (value === undefined) throw new Error(`Campo sem valor antes de salvar: ${path}.`);
    if (Array.isArray(value)) {
      value.forEach((item, index) => assertNoUndefined(item, `${path}[${index}]`));
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype && prototype.constructor?.name !== 'Object') return;
    Object.entries(value).forEach(([key, item]) => {
      assertNoUndefined(item, `${path}.${key}`);
    });
  }

  function dateParts(data) {
    const dateValue = data.dataAbertura;
    const date = dateValue && typeof dateValue.toDate === 'function' ? dateValue.toDate() : null;
    return {
      date: data.date || (date ? date.toLocaleDateString('pt-BR') : ''),
      time: data.time || (date ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
    };
  }

  function ticketFromDocument(document) {
    const data = document.data();
    const dates = dateParts(data);
    return {
      ...data,
      dbId: document.id,
      id: data.id || '#' + document.id.slice(0, 6).toUpperCase(),
      title: data.title || data.tipoProblema || 'Chamado',
      room: data.room || data.localNome || '',
      requester: data.requester || data.usuarioNome || '',
      date: dates.date,
      time: dates.time,
      type: data.type || data.category || data.tipoProblema || 'Outros',
      priority: priorityFromDb[data.prioridade] || data.priority || 'Média',
      status: statusFromDb[data.status] || data.status || 'Em espera',
      description: data.description || data.descricao || '',
      technicianName: data.technicianName || data.tecnicoNome || '',
      resolvedAt: data.resolvedAt || '',
      dataFechamento: data.dataFechamento?.toDate?.()?.toISOString?.() || data.dataFechamento || '',
      requesterEmail: data.requesterEmail || '',
      assigneeEmail: data.assigneeEmail || '',
      createdAt: data.dataAbertura?.toDate?.()?.toISOString?.() || data.createdAt || '',
      updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || data.updatedAt || ''
    };
  }

  function ticketToDocument(ticket, user) {
    const requiredFields = {
      title: ticket.title,
      room: ticket.room,
      description: ticket.description,
      priority: ticket.priority,
      status: ticket.status,
      professorId: user?.uid
    };
    for (const [field, value] of Object.entries(requiredFields)) {
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`Campo obrigatório ausente: ${field}.`);
      }
    }
    if (!Object.prototype.hasOwnProperty.call(priorityToDb, ticket.priority)) {
      throw new Error('Prioridade inválida.');
    }
    if (!Object.prototype.hasOwnProperty.call(statusToDb, ticket.status)) {
      throw new Error('Status inválido.');
    }

    const document = {
      id: ticket.id,
      usuarioId: user.uid,
      usuarioNome: user.name || '',
      requesterEmail: user.email || '',
      localNome: ticket.room,
      descricao: ticket.description,
      tipoProblema: ticket.type || ticket.category || 'Outros',
      prioridade: priorityToDb[ticket.priority],
      status: statusToDb[ticket.status],
      tecnicoId: ticket.tecnicoId || null,
      tecnicoNome: ticket.technicianName || null,
      assigneeEmail: ticket.assigneeEmail || '',
      dataAbertura: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      dataFechamento: null,
      title: ticket.title,
      type: ticket.type || ticket.category || 'Outros',
      priority: ticket.priority,
      date: ticket.date || new Date().toLocaleDateString('pt-BR'),
      time: ticket.time || new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      locationDetails: ticket.locationDetails || '',
      photoPath: ticket.photoPath || '',
      photoBucket: ticket.photoBucket || '',
      resolutionCategory: ticket.resolutionCategory || '',
      resolutionSubcategory: ticket.resolutionSubcategory || '',
      resolutionDetails: ticket.resolutionDetails || '',
      resolutionTimeSpent: ticket.resolutionTimeSpent || '',
      resolutionParts: ticket.resolutionParts || '',
      resolutionUserNote: ticket.resolutionUserNote || '',
      resolvedAt: ticket.resolvedAt || '',
      history: Array.isArray(ticket.history) ? ticket.history : [],
      comments: Array.isArray(ticket.comments) ? ticket.comments : []
    };
    assertNoUndefined(document, 'chamado');
    return document;
  }

  function waitForAuthState() {
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      unsubscribe = auth.onAuthStateChanged(
        (user) => {
          unsubscribe();
          resolve(user);
        },
        (error) => {
          unsubscribe();
          reject(error);
        }
      );
    });
  }

  async function getCurrentProfile(user = auth.currentUser) {
    if (!user) return null;
    const snapshot = await db.collection('usuarios').doc(user.uid).get();
    if (!snapshot.exists) {
      await auth.signOut();
      localStorage.removeItem(sessionKey);
      throw new Error('A conta não possui perfil cadastrado na coleção usuarios.');
    }
    return cacheSession(profileFromData(user.uid, snapshot.data()));
  }

  async function login(email, password) {
    const credential = await auth.signInWithEmailAndPassword(email.trim(), password);
    const snapshot = await db.collection('usuarios').doc(credential.user.uid).get();
    if (!snapshot.exists) {
      await auth.signOut();
      throw new Error('A conta não possui perfil cadastrado na coleção usuarios.');
    }
    return cacheSession(profileFromData(credential.user.uid, snapshot.data()));
  }

  async function sendPasswordResetEmail(email) {
    await auth.sendPasswordResetEmail(email.trim());
  }

  async function createManagedUser(name, email, role) {
    if (!roles[role]) throw new Error('Selecione um perfil válido para esta conta.');
    if (!String(name || '').trim() || !String(email || '').trim()) {
      throw new Error('Informe o nome e o e-mail do usuário.');
    }
    const secondaryName = 'helpium-user-provisioning';
    const secondaryApp = firebase.apps.find((item) => item.name === secondaryName) || firebase.initializeApp(config, secondaryName);
    const secondaryAuth = secondaryApp.auth();
    let credential;
    let profileCreated = false;
    const temporaryPassword = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      (byte) => byte.toString(16).padStart(2, '0')).join('') + 'aA1!';
    try {
      credential = await secondaryAuth.createUserWithEmailAndPassword(email.trim(), temporaryPassword);
      const profile = { uid: credential.user.uid, name: name.trim(), email: email.trim(), role };
      await db.collection('usuarios').doc(profile.uid).set({
        nome: profile.name,
        email: profile.email,
        tipo: roles[role] || 'PROFESSOR',
        name: profile.name,
        role: profile.role,
        criadoEm: firebase.firestore.FieldValue.serverTimestamp()
      });
      profileCreated = true;
      await secondaryAuth.signOut();
      return { ...profile, temporaryPassword };
    } catch (error) {
      if (profileCreated && credential?.user) {
        await db.collection('usuarios').doc(credential.user.uid).delete()
          .catch(() => console.error('Não foi possível remover o perfil após falha na criação da conta.'));
      }
      if (credential?.user) {
        await credential.user.delete()
          .catch(() => console.error('Não foi possível remover a conta após falha na criação.'));
      }
      await secondaryAuth.signOut()
        .catch(() => console.error('Não foi possível encerrar a sessão de provisionamento.'));
      throw error;
    }
  }

  async function listUsers() {
    const snapshot = await db.collection('usuarios').get();
    return snapshot.docs.map((item) => ({
      id: item.id,
      ...profileFromData(item.id, item.data())
    }));
  }

  async function listTickets(user) {
    let query = db.collection('chamados');
    if (user.role === 'professor') query = query.where('usuarioId', '==', user.uid);
    const snapshot = await query.get();
    return snapshot.docs.map(ticketFromDocument).sort((a, b) => {
      const first = a.dataAbertura?.toMillis?.() || 0;
      const second = b.dataAbertura?.toMillis?.() || 0;
      return second - first;
    });
  }

  async function claimTicket(ticketId) {
    const user = auth.currentUser;
    if (!user) throw new Error('Sua sessão expirou. Entre novamente.');
    if (!ticketId) throw new Error('Chamado não encontrado.');

    const profile = await getCurrentProfile(user);
    if (profile.role !== 'tecnico') throw new Error('Somente técnicos podem assumir chamados.');
    if (!profile.name.trim()) throw new Error('Seu perfil técnico precisa ter um nome cadastrado.');

    const reference = db.collection('chamados').doc(ticketId);
    const attendance = db.collection('atendimentos').doc();
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw new Error('Chamado não encontrado.');

      const ticket = snapshot.data() || {};
      const currentStatus = statusFromDb[ticket.status] || ticket.status;
      if (currentStatus !== 'Em espera' && currentStatus !== 'Aberto') {
        throw new Error('Somente chamados em espera podem ser assumidos.');
      }
      if (ticket.tecnicoId || ticket.assigneeEmail || ticket.assignee ||
          ticket.tecnicoNome || ticket.technicianName) {
        throw new Error('Este chamado já foi assumido por outro técnico.');
      }

      const history = Array.isArray(ticket.history) ? ticket.history : [];
      transaction.update(reference, {
        status: 'EM_ATENDIMENTO',
        tecnicoId: profile.uid,
        tecnicoNome: profile.name,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        history: [...history, {
          id: 'history-' + Date.now(),
          type: 'assigned',
          message: 'Atendimento assumido',
          actor: profile.name,
          createdAt: new Date().toISOString()
        }]
      });
      transaction.set(attendance, {
        chamadoId: reference.id,
        chamadoNumero: ticket.id || '#' + reference.id.slice(0, 6).toUpperCase(),
        tecnicoId: profile.uid,
        tecnicoNome: profile.name,
        observacao: 'Chamado assumido para atendimento.',
        status: 'EM_ATENDIMENTO',
        categoriaResolucao: '',
        acaoResolucao: '',
        tempoAtendimento: '',
        pecas: '',
        observacaoSolicitante: '',
        dataRegistro: firebase.firestore.FieldValue.serverTimestamp()
      });
    });

    return ticketFromDocument(await reference.get());
  }

  async function createTicket(ticket, user, photoFile = null) {
    if (!user?.uid) throw new Error('Sua sessão expirou. Entre novamente.');
    const reference = db.collection('chamados').doc();
    const id = '#' + reference.id.slice(0, 6).toUpperCase();
    await reference.set(ticketToDocument({
      ...ticket,
      id,
      photoPath: '',
      photoBucket: ''
    }, user));

    let uploadedPhoto = null;
    let photoUploadError = '';
    if (photoFile) {
      if (!window.TicketPhotoApi) {
        photoUploadError = 'O serviço de fotografias não foi carregado. Atualize a página e tente novamente.';
      } else {
        try {
          uploadedPhoto = await window.TicketPhotoApi.upload(reference.id, photoFile);
        } catch (error) {
          photoUploadError = error.message || 'Não foi possível armazenar a fotografia.';
        }
      }
    }
    return {
      ...ticket,
      id,
      dbId: reference.id,
      requester: user.name,
      photoPath: uploadedPhoto?.path || '',
      photoBucket: uploadedPhoto?.bucket || '',
      photoUploadError,
      priority: ticket.priority || 'Média'
    };
  }

  async function updateTicket(ticket, changes, user) {
    const authenticatedUser = auth.currentUser;
    if (!authenticatedUser) throw new Error('Sua sessão expirou. Entre novamente.');
    const profile = await getCurrentProfile(authenticatedUser);
    if (profile.uid !== user?.uid || profile.role !== user?.role) {
      throw new Error('O perfil autenticado não corresponde à sessão atual.');
    }
    if (profile.role === 'tecnico' && !profile.name.trim()) {
      throw new Error('Seu perfil técnico precisa ter um nome cadastrado.');
    }

    const reference = db.collection('chamados').doc(ticket.dbId);
    const update = { ...changes };
    if (update.status) {
      if (!Object.prototype.hasOwnProperty.call(statusToDb, update.status)) {
        throw new Error('Status inválido.');
      }
      update.status = statusToDb[update.status];
    }
    if (update.priority) {
      if (!Object.prototype.hasOwnProperty.call(priorityToDb, update.priority)) {
        throw new Error('Prioridade inválida.');
      }
      update.prioridade = priorityToDb[update.priority];
    }
    delete update.dbId;
    delete update.id;

    if (profile.role === 'tecnico') {
      const attendance = db.collection('atendimentos').doc();
      const recordsAttendance = Boolean(changes.status) ||
        [
          'resolutionCategory', 'resolutionAction', 'resolutionSubcategory',
          'resolutionTimeSpent', 'resolutionParts', 'resolutionDetails',
          'resolutionUserNote'
        ]
          .some((field) => Object.prototype.hasOwnProperty.call(changes, field));

      delete update.assignee;
      delete update.technicianName;
      update.tecnicoId = profile.uid;
      update.tecnicoNome = profile.name;
      update.updatedAt = firebase.firestore.FieldValue.serverTimestamp();

      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(reference);
        if (!snapshot.exists) throw new Error('Chamado não encontrado.');

        const current = snapshot.data() || {};
        const currentStatus = statusFromDb[current.status] || current.status;
        if (currentStatus === 'Concluído' || currentStatus === 'Cancelado') {
          throw new Error('Este chamado já foi encerrado.');
        }
        const assignedUid = String(current.tecnicoId || '').trim();
        const assignedEmail = String(current.assigneeEmail || '').trim().toLowerCase();
        const profileEmail = String(profile.email || '').trim().toLowerCase();
        const isAssignedToProfile = assignedUid
          ? assignedUid === profile.uid
          : Boolean(assignedEmail && profileEmail && assignedEmail === profileEmail);
        if (!isAssignedToProfile) {
          throw new Error('Este chamado não está atribuído a você.');
        }

        const nextStatus = changes.status || currentStatus;
        if (!Object.prototype.hasOwnProperty.call(statusToDb, nextStatus)) {
          throw new Error('Status inválido.');
        }
        if (nextStatus === 'Concluído' &&
            (!changes.resolutionCategory || !changes.resolutionAction ||
              !changes.resolutionSubcategory || !changes.resolutionDetails)) {
          throw new Error('Informe os dados da resolução antes de concluir o chamado.');
        }
        if (nextStatus === 'Concluído' && currentStatus !== 'Em andamento') {
          throw new Error('O chamado precisa estar em andamento antes de ser concluído.');
        }
        if (changes.status === 'Concluído') {
          update.dataFechamento = firebase.firestore.FieldValue.serverTimestamp();
        } else if (changes.status) {
          update.dataFechamento = firebase.firestore.FieldValue.delete();
          update.resolvedAt = '';
        }
        if (Array.isArray(changes.history)) {
          const previousHistory = Array.isArray(ticket.history) ? ticket.history : [];
          const appendedHistory = changes.history.slice(previousHistory.length);
          update.history = [
            ...(Array.isArray(current.history) ? current.history : []),
            ...appendedHistory
          ];
        }
        assertNoUndefined(update, 'atualização do chamado');
        transaction.update(reference, update);

        if (recordsAttendance) {
          transaction.set(attendance, {
            chamadoId: ticket.dbId,
            chamadoNumero: ticket.id,
            tecnicoId: profile.uid,
            tecnicoNome: profile.name,
            observacao: changes.resolutionDetails ||
              (changes.status === 'Em andamento' ? 'Atendimento em andamento.' : 'Chamado atualizado.'),
            status: statusToDb[nextStatus],
            categoriaResolucao: changes.resolutionCategory || '',
            acaoResolucao: changes.resolutionAction || '',
            tempoAtendimento: changes.resolutionTimeSpent || '',
            pecas: changes.resolutionParts || '',
            observacaoSolicitante: changes.resolutionUserNote || '',
            dataRegistro: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      });
      return true;
    }

    if (profile.role !== 'professor' && changes.status === 'Concluído') {
      update.dataFechamento = firebase.firestore.FieldValue.serverTimestamp();
    } else if (profile.role !== 'professor' && changes.status) {
      update.dataFechamento = firebase.firestore.FieldValue.delete();
      update.resolvedAt = '';
    }

    const batch = db.batch();
    batch.update(reference, update);
    await batch.commit();
    return true;
  }

  async function listResources(options = {}) {
    const snapshot = await db.collection('locais').get();
    const resources = snapshot.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        name: data.name || data.nome || '',
        type: data.type || data.tipo || '',
        createdByUid: data.criadoPorUid || '',
        active: data.ativo !== false
      };
    });
    return options.includeInactive
      ? resources
      : resources.filter((resource) => resource.active);
  }

  async function createResource(resource) {
    const name = String(resource?.name || '').trim();
    const type = String(resource?.type || '').trim();
    if (!name) throw new Error('Informe o nome do espaço.');
    if (!type) throw new Error('Selecione o tipo do espaço.');

    const user = auth.currentUser;
    if (!user?.uid) throw new Error('Sua sessão expirou. Entre novamente.');
    const profile = await getCurrentProfile(user);
    if (profile?.role !== 'direcao') {
      throw new Error('Somente a direção pode cadastrar espaços.');
    }

    const reference = await db.collection('locais').add({
      nome: name,
      name,
      tipo: type,
      type,
      criadoPorUid: user.uid,
      ativo: true,
      criadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });
    return {
      id: reference.id,
      name,
      type,
      createdByUid: user.uid,
      active: true
    };
  }

  async function deactivateResource(resourceId) {
    if (!resourceId) throw new Error('Selecione um espaço válido.');
    const user = auth.currentUser;
    if (!user?.uid) throw new Error('Sua sessão expirou. Entre novamente.');
    const profile = await getCurrentProfile(user);
    if (profile?.role !== 'direcao') {
      throw new Error('Somente a direção pode desativar espaços.');
    }

    const reference = db.collection('locais').doc(resourceId);
    const snapshot = await reference.get();
    if (!snapshot.exists) throw new Error('Este espaço não existe mais.');
    const resource = snapshot.data() || {};
    if (resource.criadoPorUid !== user.uid) {
      throw new Error('Você só pode excluir espaços cadastrados pela sua própria conta.');
    }
    if (resource.ativo === false) throw new Error('Este espaço já está desativado.');

    const name = String(resource.name || resource.nome || '').trim();
    if (!name) throw new Error('O espaço não possui um nome válido para verificar os chamados.');
    const [byRoom, byLegacyName] = await Promise.all([
      db.collection('chamados').where('room', '==', name).get(),
      db.collection('chamados').where('localNome', '==', name).get()
    ]);
    const associatedTicketIds = new Set([
      ...byRoom.docs.map((ticket) => ticket.id),
      ...byLegacyName.docs.map((ticket) => ticket.id)
    ]);

    await reference.update({ ativo: false });
    return {
      id: resourceId,
      name,
      associatedTickets: associatedTicketIds.size
    };
  }

  async function updateManagedUserName(uid, name) {
    const normalizedName = String(name || '').trim();
    if (!uid || !normalizedName) throw new Error('Informe um nome válido para o usuário.');
    await db.collection('usuarios').doc(uid).update({
      nome: normalizedName,
      name: normalizedName
    });
  }

  function getApiBaseUrl() {
    const configuredBaseUrl = window.HELPDESK_API_BASE_URL;
    return (typeof configuredBaseUrl === 'string' && configuredBaseUrl.trim()
      ? configuredBaseUrl
      : (['localhost', '127.0.0.1', ''].includes(window.location.hostname)
        ? 'http://localhost:3000'
        : window.location.origin)).replace(/\/+$/, '');
  }

  async function requestAdminUserEndpoint(uid, path, method) {
    const user = auth.currentUser;
    if (!user) throw new Error('Sua sessão expirou. Entre novamente.');
    const token = await user.getIdToken();
    let response;
    try {
      response = await fetch(`${getApiBaseUrl()}/api/admin/users/${encodeURIComponent(uid)}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch {
      throw new Error('Não foi possível conectar ao serviço de gerenciamento de contas.');
    }
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error('O serviço de gerenciamento retornou uma resposta inválida.');
    }
    if (!response.ok) {
      const requestError = new Error(result.message || 'Não foi possível concluir a operação.');
      requestError.code = result.error || 'admin_user_request_failed';
      requestError.status = response.status;
      requestError.source = result.source;
      requestError.requestId = result.requestId;
      requestError.upstreamStatus = result.upstreamStatus;
      requestError.firebaseCode = result.firebaseCode;
      const retryAfter = result.retryAfter ?? response.headers?.get?.('Retry-After');
      if (retryAfter !== undefined && retryAfter !== null) {
        const seconds = Number(retryAfter);
        if (Number.isFinite(seconds) && seconds >= 0) {
          requestError.retryAfter = Math.max(1, Math.ceil(seconds));
        } else {
          const retryAt = Date.parse(retryAfter);
          if (Number.isFinite(retryAt)) {
            requestError.retryAfter = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
          }
        }
      }
      throw requestError;
    }
    return result;
  }

  async function deleteManagedUser(uid) {
    if (!uid || uid === auth.currentUser?.uid) {
      throw new Error('Não é permitido remover o perfil da conta que está conectada.');
    }
    await requestAdminUserEndpoint(uid, '', 'DELETE');
  }

  async function sendManagedUserPasswordReset(uid) {
    if (!uid) throw new Error('Selecione um usuário válido.');
    return requestAdminUserEndpoint(uid, '/password-reset', 'POST');
  }

  async function updateOwnProfile(name) {
    const user = auth.currentUser;
    if (!user) throw new Error('Sua sessão expirou. Entre novamente.');
    const normalizedName = String(name || '').trim();
    if (!normalizedName) throw new Error('Informe seu nome.');
    await db.collection('usuarios').doc(user.uid).update({
      nome: normalizedName,
      name: normalizedName
    });
    const profile = await getCurrentProfile(user);
    if (user.displayName !== normalizedName) {
      await user.updateProfile({ displayName: normalizedName });
    }
    return profile;
  }

  return {
    login,
    sendPasswordResetEmail,
    createManagedUser,
    listUsers,
    listTickets,
    createTicket,
    claimTicket,
    updateTicket,
    listResources,
    createResource,
    deactivateResource,
    updateManagedUserName,
    deleteManagedUser,
    sendManagedUserPasswordReset,
    profileFromData,
    cacheSession,
    getCurrentProfile,
    waitForAuthState,
    updateOwnProfile,
    auth
  };
})();

window.FirebaseDB = FirebaseDB;