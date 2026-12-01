/* ============================================
   HELPIUM - Profile Page Logic
   Photo management, profile info display, password change
   Used by professor-perfil.html, tecnico-perfil.html, direcao-perfil.html
   ============================================ */

const ProfilePage = {
  LOGGED_KEY: 'ihelpy_logged_user',
  FONT_SIZE_LEVELS: ['normal', 'large', 'larger'],
  FONT_SIZE_LABELS: {
    normal: 'Padrão',
    large: 'Grande',
    larger: 'Muito grande'
  },

  getStorageKey() {
    const user = Auth.getCurrentUser();
    if (!user) return 'ihelpy_profile_photo';
    return 'ihelpy_' + user.role + '_photo';
  },

  init() {
    const user = Auth.requireAuth();
    if (!user) return;

    Sidebar.init();
    UserMenu.init();
    Navigation.init();
    Navigation.initBottomNav();

    this.initEmbedded();
  },

  initEmbedded() {
    const user = Auth.getCurrentUser();
    if (!user) return;

    this.loadProfileInfo(user);
    this.bindPhotoActions();
    this.loadProfilePhoto();
    this.bindEditableFields();
    this.bindPasswordChange();
    this.loadTechnicianStats();
    this.bindPasswordModal();
    this.bindPreferences();
    this.bindEditProfileModal();
  },

  loadProfileInfo(user) {
    const profileName = document.getElementById('profileName');
    const profileEmail = document.getElementById('profileEmail');
    const editProfileName = document.getElementById('editProfileName');
    const editProfileEmail = document.getElementById('editProfileEmail');
    const userName = document.getElementById('userName');

    const roleLabels = {
      professor: 'Professor(a)',
      tecnico: 'Técnico(a)',
      direcao: 'Direção'
    };

    const name = user.name || '—';
    const email = user.email || '—';
    const role = roleLabels[user.role] || user.role;

    if (profileName) profileName.textContent = name;
    if (profileEmail) profileEmail.textContent = email;
    if (editProfileName) editProfileName.value = name;
    if (editProfileEmail) editProfileEmail.value = email;
    if (editProfileEmail) editProfileEmail.disabled = true;
    document.querySelectorAll('.field-edit-btn[data-target="editProfileEmail"]').forEach((button) => {
      button.hidden = true;
    });
    if (userName) userName.textContent = name;

    const profileRole = document.getElementById('profileRole');
    if (profileRole) profileRole.textContent = role;

    const profileStatus = document.getElementById('profileStatus');
    if (profileStatus) profileStatus.textContent = user.role.charAt(0).toUpperCase() + user.role.slice(1);

    const profileRoleView = document.getElementById('profileRoleView');
    if (profileRoleView) profileRoleView.textContent = role;
  },

  loadProfilePhoto() {
    const avatarImage = document.getElementById('profileAvatarImage');
    const avatarPlaceholder = document.getElementById('profileAvatarPlaceholder');
    const removeBtn = document.getElementById('removePhotoBtn');
    if (!avatarImage) return;

    const savedPhoto = localStorage.getItem(this.getStorageKey());
    if (savedPhoto) {
      avatarImage.src = savedPhoto;
      if (removeBtn) removeBtn.style.display = 'block';
    } else {
      if (removeBtn) removeBtn.style.display = 'none';
    }
    this.updateAvatarPlaceholder(avatarImage, avatarPlaceholder);
  },

  updateAvatarPlaceholder(avatarImage, avatarPlaceholder) {
    if (!avatarImage) return;
    const hasPhoto = avatarImage.src && avatarImage.src !== window.location.href;
    avatarImage.style.display = hasPhoto ? 'block' : 'none';
    if (avatarPlaceholder) avatarPlaceholder.style.display = hasPhoto ? 'none' : 'flex';
  },

  bindPhotoActions() {
    const avatarImage = document.getElementById('profileAvatarImage');
    const photoInput = document.getElementById('profilePhotoInput');
    const uploadBtn = document.getElementById('uploadPhotoBtn');
    const removeBtn = document.getElementById('removePhotoBtn');

    if (uploadBtn) {
      uploadBtn.addEventListener('click', () => photoInput?.click());
    }

    if (photoInput) {
      photoInput.addEventListener('change', (event) => {
        const file = event.target.files?.[0];
        if (!file) return;

        // Validate file type
        if (!file.type.startsWith('image/')) {
          Toast.error('Selecione uma imagem válida (JPG, PNG, WebP, GIF).');
          this.resetPhotoInput(photoInput);
          return;
        }

        // Validate file size (max 5MB)
        if (file.size > 5 * 1024 * 1024) {
          Toast.error('Imagem muito grande. Máximo 5MB.');
          this.resetPhotoInput(photoInput);
          return;
        }

        // Check browser support for FileReader
        if (typeof FileReader === 'undefined') {
          Toast.error('Seu navegador não suporta upload de imagem. Use um navegador moderno.');
          this.resetPhotoInput(photoInput);
          return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
          const dataUrl = e.target.result;
          if (!dataUrl || typeof dataUrl !== 'string') {
            Toast.error('Não foi possível processar a imagem.');
            this.resetPhotoInput(photoInput);
            return;
          }

          // Validate the image by creating an image element
          const img = new Image();
          img.onload = () => {
            localStorage.setItem(this.getStorageKey(), dataUrl);
            avatarImage.src = dataUrl;
            if (removeBtn) removeBtn.style.display = 'block';
            this.updateAvatarPlaceholder(avatarImage, document.getElementById('profileAvatarPlaceholder'));
            Toast.success('Foto de perfil atualizada com sucesso!');
          };
          img.onerror = () => {
            Toast.error('Arquivo de imagem inválido ou corrompido.');
            this.resetPhotoInput(photoInput);
          };
          img.src = dataUrl;
        };

        reader.onerror = () => {
          Toast.error('Não foi possível ler a imagem. Tente novamente.');
          this.resetPhotoInput(photoInput);
        };

        reader.readAsDataURL(file);
      });
    }

    if (removeBtn) {
      removeBtn.addEventListener('click', () => {
        localStorage.removeItem(this.getStorageKey());
        avatarImage.src = '';
        removeBtn.style.display = 'none';
        if (photoInput) photoInput.value = '';
        this.updateAvatarPlaceholder(avatarImage, document.getElementById('profileAvatarPlaceholder'));
        Toast.success('Foto de perfil removida.');
      });
    }
  },

  resetPhotoInput(photoInput) {
    if (photoInput) photoInput.value = '';
  },

  bindEditableFields() {
    document.querySelectorAll('.field-edit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        const input = document.getElementById(targetId);
        const isEditing = !input.disabled;

        if (isEditing) {
          this.saveField(input);
        } else {
          input.disabled = false;
          input.focus();
          btn.innerHTML = '<span class="material-symbols-outlined">check</span>';
          btn.classList.add('saving');
        }
      });
    });

    document.querySelectorAll('.field-input').forEach(input => {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          this.saveField(input);
        } else if (e.key === 'Escape') {
          input.disabled = true;
          const btn = document.querySelector(`.field-edit-btn[data-target="${input.id}"]`);
          if (btn) {
            btn.innerHTML = '<span class="material-symbols-outlined">edit</span>';
            btn.classList.remove('saving');
          }
          this.loadProfileInfo(Auth.getCurrentUser());
        }
      });
    });
  },

  async saveField(input) {
    const user = Auth.getCurrentUser();
    if (!user) return;

    if (input.id !== 'editProfileName') {
      Toast.info('Para alterar o e-mail, solicite apoio à direção.');
      input.disabled = true;
      return;
    }
    const value = input.value.trim();

    if (!value) {
      Toast.warning('Preencha o campo.');
      input.focus();
      return;
    }

    try {
      await this.updateProfile(user, value);
    } catch (error) {
      Toast.error(error.message || 'Não foi possível atualizar o perfil.');
      input.focus();
      return;
    }

    input.disabled = true;
    const btn = document.querySelector(`.field-edit-btn[data-target="${input.id}"]`);
    if (btn) {
      btn.innerHTML = '<span class="material-symbols-outlined">edit</span>';
      btn.classList.remove('saving');
    }

  },

  async updateProfile(user, name) {
    const newName = String(name || '').trim();
    if (!newName) throw new Error('Informe seu nome.');
    const updatedUser = await FirebaseDB.updateOwnProfile(newName);
    this.loadProfileInfo(updatedUser);
    Toast.success('Nome atualizado no Firestore.');
    return updatedUser;
  },

  isValidEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email.trim());
  },

  bindPasswordChange() {
    const form = document.getElementById('changePasswordForm');
    const feedback = document.getElementById('passwordFeedback');
    const newPasswordInput = document.getElementById('newPassword');
    const strengthEl = document.getElementById('passwordStrength');
    if (!form) return;

    if (newPasswordInput && strengthEl) {
      newPasswordInput.addEventListener('input', () => {
        const val = newPasswordInput.value;
        strengthEl.className = 'password-strength';
        if (val.length === 0) return;
        if (val.length < 8) strengthEl.classList.add('weak');
        else if (val.length < 12) strengthEl.classList.add('medium');
        else strengthEl.classList.add('strong');
      });
    }

    document.querySelectorAll('.field-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        const input = document.getElementById(targetId);
        const icon = btn.querySelector('.material-symbols-outlined');
        if (!input) return;
        if (input.type === 'password') {
          input.type = 'text';
          icon.textContent = 'visibility_off';
        } else {
          input.type = 'password';
          icon.textContent = 'visibility';
        }
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const currentPassword = form.currentPassword.value;
      const newPassword = form.newPassword.value;
      const confirmPassword = form.confirmPassword.value;

      const user = Auth.getCurrentUser();
      if (!user) return;

      if (newPassword.length < 8) {
        this.showFeedback(feedback, 'A nova senha deve ter no mínimo 8 caracteres.', 'error');
        return;
      }

      if (newPassword !== confirmPassword) {
        this.showFeedback(feedback, 'As senhas não coincidem.', 'error');
        return;
      }

      const submit = form.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        const credential = firebase.auth.EmailAuthProvider.credential(user.email, currentPassword);
        await FirebaseDB.auth.currentUser.reauthenticateWithCredential(credential);
        await FirebaseDB.auth.currentUser.updatePassword(newPassword);
        this.showFeedback(feedback, 'Senha alterada com sucesso!', 'success');
        form.reset();
        if (strengthEl) strengthEl.className = 'password-strength';
      } catch (error) {
        this.showFeedback(feedback, error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential'
          ? 'A senha atual está incorreta.'
          : error.message || 'Não foi possível alterar a senha.', 'error');
      } finally {
        if (submit) submit.disabled = false;
      }
    });
  },

  showFeedback(el, message, type) {
    if (!el) return;
    el.textContent = message;
    el.className = 'form-feedback ' + type;
    if (type === 'success') {
      setTimeout(() => {
        el.textContent = '';
        el.className = 'form-feedback';
      }, 4000);
    }
  },

  loadTechnicianStats() {
    const user = Auth.getCurrentUser();
    if (!user || user.role !== 'tecnico') return;

    const tickets = typeof Tickets !== 'undefined' ? Tickets.getAll() : [];
    const email = String(user.email || '').trim().toLowerCase();
    const name = String(user.name || '').trim().toLowerCase();
    const completedTickets = tickets.filter(ticket => {
      if (ticket.status !== 'Concluído') return false;

      const assigneeEmail = String(ticket.assigneeEmail || '').trim().toLowerCase();
      if (assigneeEmail) return assigneeEmail === email;

      return [ticket.assignee, ticket.technicianName, ticket.assignedTo]
        .some(assignee => String(assignee || '').trim().toLowerCase() === name);
    });

    const countEl = document.getElementById('techAttendedCount');
    const statsCard = document.getElementById('technicianStatsCard');

    if (countEl) countEl.textContent = completedTickets.length;
    if (statsCard) statsCard.style.display = 'block';
  },

  bindPasswordModal() {
    const modal = document.getElementById('passwordModalOverlay');
    const openBtn = document.getElementById('openPasswordModalBtn');
    const closeBtn = document.getElementById('closePasswordModalBtn');
    const cancelBtn = document.getElementById('cancelPasswordBtn');
    const form = document.getElementById('changePasswordForm');
    let lastFocusedElement = null;

    if (modal) modal.inert = true;

    openBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      lastFocusedElement = e.currentTarget || openBtn || document.activeElement;
      if (modal) modal.inert = false;
      modal?.classList.add('open', 'active');
      modal?.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      closeBtn?.focus();
    });

    const closeModal = () => {
      const focusTarget = lastFocusedElement && lastFocusedElement.isConnected !== false
        ? lastFocusedElement
        : openBtn;
      focusTarget?.focus();
      if (modal) modal.inert = true;
      modal?.classList.remove('open', 'active');
      modal?.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      form?.reset();
      const feedback = document.getElementById('passwordFeedback');
      if (feedback) feedback.textContent = '';
      const strengthEl = document.getElementById('passwordStrength');
      if (strengthEl) strengthEl.className = 'password-strength';
    };

    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    modal?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    });

    // Handle form submit successfully closing modal
    form?.addEventListener('submit', async (e) => {
      setTimeout(() => {
        const feedback = document.getElementById('passwordFeedback');
        if (feedback && feedback.classList.contains('success')) {
          setTimeout(closeModal, 1500);
        }
      }, 100);
    });
  },

  bindPreferences() {
    document.getElementById('fontSizeDecrease')?.addEventListener('click', () => this.changeFontSize(-1));
    document.getElementById('fontSizeIncrease')?.addEventListener('click', () => this.changeFontSize(1));
    document.getElementById('fontSizeReset')?.addEventListener('click', () => this.setFontSize('normal'));
    this.setFontSize(this.getSavedFontSize(), false);
  },

  getFontSizeKey(email) {
    const user = Auth.getCurrentUser();
    const identity = String(email || user?.email || user?.role || 'default').trim().toLowerCase();
    return `ihelpy-font-size:${identity}`;
  },

  getSavedFontSize() {
    const saved = localStorage.getItem(this.getFontSizeKey());
    return this.FONT_SIZE_LEVELS.includes(saved) ? saved : 'normal';
  },

  setFontSize(size, persist = true) {
    const nextSize = this.FONT_SIZE_LEVELS.includes(size) ? size : 'normal';
    document.documentElement.dataset.fontSize = nextSize;
    if (persist) localStorage.setItem(this.getFontSizeKey(), nextSize);

    const currentIndex = this.FONT_SIZE_LEVELS.indexOf(nextSize);
    const value = document.getElementById('fontSizeValue');
    const decrease = document.getElementById('fontSizeDecrease');
    const increase = document.getElementById('fontSizeIncrease');
    const reset = document.getElementById('fontSizeReset');

    if (value) value.textContent = this.FONT_SIZE_LABELS[nextSize];
    if (decrease) decrease.disabled = currentIndex === 0;
    if (increase) increase.disabled = currentIndex === this.FONT_SIZE_LEVELS.length - 1;
    if (reset) reset.disabled = currentIndex === 0;
  },

  changeFontSize(direction) {
    const currentIndex = this.FONT_SIZE_LEVELS.indexOf(this.getSavedFontSize());
    const nextIndex = Math.max(0, Math.min(this.FONT_SIZE_LEVELS.length - 1, currentIndex + direction));
    this.setFontSize(this.FONT_SIZE_LEVELS[nextIndex]);
  },

  bindEditProfileModal() {
    const modal = document.getElementById('editProfileModalOverlay');
    const openBtn = document.getElementById('editProfileBtn');
    const closeBtn = document.getElementById('closeEditProfileModalBtn');
    const cancelBtn = document.getElementById('cancelEditProfileBtn');
    const form = document.getElementById('editProfileForm');

    openBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      const user = Auth.getCurrentUser();
      if (user) {
        const nameInput = document.getElementById('editProfileName');
        const emailInput = document.getElementById('editProfileEmail');
        if (nameInput) nameInput.value = user.name || '';
        if (emailInput) emailInput.value = user.email || '';
      }
      modal?.classList.add('open', 'active');
      modal?.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
    });

    const closeModal = () => {
      modal?.classList.remove('open', 'active');
      modal?.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    };

    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = Auth.getCurrentUser();
      if (!user) return;

      const nameInput = document.getElementById('editProfileName');
      const emailInput = document.getElementById('editProfileEmail');
      const newName = nameInput ? nameInput.value.trim() : '';
      const newEmail = emailInput ? emailInput.value.trim() : '';

      if (!newName || newEmail.toLowerCase() !== user.email.toLowerCase()) {
        Toast.warning('O e-mail da conta não pode ser alterado por esta tela.');
        return;
      }

      try {
        await this.updateProfile(user, newName);
        closeModal();
      } catch (error) {
        Toast.error(error.message || 'Não foi possível atualizar o perfil.');
      }
    });
  }
};
