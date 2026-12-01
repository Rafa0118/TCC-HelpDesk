const Auth = {
  STORAGE_KEY: 'helpium_logged_user',

  getCurrentUser() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.error('Não foi possível ler o perfil local da sessão.', error);
      return null;
    }
  },

  loginUrl() {
    return window.location.pathname.includes('/dashboard/') ? '../login.html' : 'login.html';
  },

  async requireAuth() {
    try {
      const firebaseUser = await FirebaseDB.waitForAuthState();
      if (!firebaseUser) {
        this.redirectToLogin();
        return null;
      }
      const user = await FirebaseDB.getCurrentProfile(firebaseUser);
      if (!user || !['professor', 'tecnico', 'direcao'].includes(user.role)) {
        throw new Error('O perfil desta conta não é reconhecido.');
      }
      return user;
    } catch (error) {
      if (typeof Toast !== 'undefined') Toast.error(error.message || 'Não foi possível validar sua sessão.');
      this.redirectToLogin();
      return null;
    }
  },

  async logout() {
    try {
      await FirebaseDB.auth.signOut();
      localStorage.removeItem(this.STORAGE_KEY);
      this.redirectToLogin();
      return true;
    } catch (error) {
      console.error('Não foi possível encerrar a sessão do Firebase.', error);
      if (typeof Toast !== 'undefined') Toast.error('Não foi possível sair da conta. Tente novamente.');
      return false;
    }
  },

  redirectToLogin() {
    window.location.href = this.loginUrl();
  },

  getUserInitials(name) {
    if (!name) return '?';
    const parts = name.split(' ').filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return parts[0].substring(0, 2).toUpperCase();
  },

  getRoleLabel(role) {
    const labels = {
      professor: 'Professor(a)',
      tecnico: 'Técnico(a)',
      direcao: 'Direção'
    };
    return labels[role] || role;
  }
};
