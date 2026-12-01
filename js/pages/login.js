const loginForm = document.getElementById('loginForm');
const loginFeedback = document.getElementById('loginFeedback');
const passwordInput = document.getElementById('password');
const passwordToggle = document.querySelector('.password-toggle');

passwordToggle?.addEventListener('click', () => {
  const isHidden = passwordInput.type === 'password';
  passwordInput.type = isHidden ? 'text' : 'password';
  passwordToggle.textContent = isHidden ? '◉' : '◌';
  passwordToggle.setAttribute('aria-label', isHidden ? 'Ocultar senha' : 'Mostrar senha');
});

loginForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitButton = loginForm.querySelector('[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  if (loginFeedback) loginFeedback.textContent = '';

  try {
    const user = await FirebaseDB.login(
      document.getElementById('email').value.trim(),
      passwordInput.value
    );
    const pages = {
      professor: 'dashboard/professor.html',
      tecnico: 'dashboard/tecnico.html',
      direcao: 'dashboard/direcao.html'
    };
    const destination = pages[user.role];
    if (!destination) {
      await FirebaseDB.auth.signOut();
      throw new Error('O perfil desta conta não é reconhecido. Solicite apoio à direção.');
    }
    window.location.assign(destination);
  } catch (error) {
    if (loginFeedback) {
      loginFeedback.textContent = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found']
        .includes(error.code)
        ? 'E-mail ou senha inválidos.'
        : error.message || 'Não foi possível entrar. Verifique sua conexão e tente novamente.';
      loginFeedback.classList.add('error');
    }
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});
