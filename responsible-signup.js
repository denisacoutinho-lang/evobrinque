let responsibleSignupOpen = false;

function openResponsibleSignup() {
  if (
    inviteTokenFromURL ||
    adminAccessToken ||
    adminAuthOperation ||
    responsibleSignupOpen
  ) return;

  responsibleSignupOpen = true;

  const modal = document.createElement('dialog');
  modal.className = 'card';
  modal.style.cssText =
    'width:calc(100% - 32px);max-width:440px;max-height:90dvh;overflow:auto;border:0;color:#153178;margin:auto';
  modal.setAttribute('aria-labelledby', 'responsible-signup-title');

  modal.innerHTML = `
    <h2 id="responsible-signup-title">Criar conta do responsável</h2>
    <p class="muted">Somente responsáveis maiores de 18 anos podem criar uma conta. Após confirmar seu e-mail, você poderá completar o cadastro.</p>

    <form id="responsible-signup-form">
      <div class="field">
        <label for="responsible-signup-email">E-mail</label>
        <input id="responsible-signup-email" type="email"
          autocomplete="email" maxlength="254" required>
      </div>

      <div class="field">
        <label for="responsible-signup-password">Crie uma senha</label>
        <input id="responsible-signup-password" type="password"
          autocomplete="new-password" minlength="12" maxlength="128" required>
        <p class="tiny">Use pelo menos 12 caracteres.</p>
      </div>

      <div class="field">
        <label for="responsible-signup-confirm">Confirme a senha</label>
        <input id="responsible-signup-confirm" type="password"
          autocomplete="new-password" minlength="12" maxlength="128" required>
      </div>

      <label style="font-weight:normal;margin:16px 0">
        <input id="responsible-signup-adult" type="checkbox"
          required style="width:auto">
        Sou responsável maior de 18 anos.
      </label>

      <p class="tiny">
        <a href="legal/termos-de-uso-v0.1.html" target="_blank" rel="noopener noreferrer">Termos de Uso</a>
        ·
        <a href="legal/politica-de-privacidade-v0.1.html" target="_blank" rel="noopener noreferrer">Política de Privacidade</a>
      </p>

      <p class="admin-error" id="responsible-signup-error" role="alert"></p>
      <button class="button" id="responsible-signup-submit" type="submit">Criar conta</button>
      <button class="button secondary" id="responsible-signup-cancel" type="button">Cancelar</button>
    </form>

    <section id="responsible-signup-done" hidden>
      <p class="note" role="status">Se o endereço puder ser cadastrado, você receberá um e-mail de confirmação. Confira também a caixa de spam. Depois, abra o link recebido para completar o cadastro.</p>
      <p class="muted">Se já possui uma conta, utilize o acesso administrativo.</p>
      <button class="button" id="responsible-signup-close" type="button">Entendi</button>
    </section>
  `;

  document.body.appendChild(modal);

  const form = modal.querySelector('#responsible-signup-form');
  const emailInput = modal.querySelector('#responsible-signup-email');
  const passwordInput = modal.querySelector('#responsible-signup-password');
  const confirmInput = modal.querySelector('#responsible-signup-confirm');
  const adultInput = modal.querySelector('#responsible-signup-adult');
  const submit = modal.querySelector('#responsible-signup-submit');
  const cancel = modal.querySelector('#responsible-signup-cancel');
  const error = modal.querySelector('#responsible-signup-error');
  const done = modal.querySelector('#responsible-signup-done');

  let saving = false;

  modal.addEventListener('close', () => {
    passwordInput.value = '';
    confirmInput.value = '';
    modal.remove();
    responsibleSignupOpen = false;
  }, { once: true });

  modal.addEventListener('cancel', event => {
    if (saving) event.preventDefault();
  });

  cancel.addEventListener('click', () => {
    if (!saving) modal.close();
  });

  modal.querySelector('#responsible-signup-close')
    .addEventListener('click', () => modal.close());

  form.addEventListener('submit', async event => {
    event.preventDefault();

    if (saving || adminAuthOperation || adminAccessToken || inviteTokenFromURL) return;

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (
      !email ||
      !emailInput.validity.valid ||
      password.length < 12 ||
      password.length > 128 ||
      !adultInput.checked
    ) {
      error.textContent = 'Confira todos os campos obrigatórios.';
      return;
    }

    if (password !== confirmInput.value) {
      error.textContent = 'As senhas não coincidem.';
      return;
    }

    saving = true;
    adminAuthOperation = 'signup';
    const generation = ++adminSessionGeneration;
    submit.disabled = true;
    cancel.disabled = true;
    emailInput.disabled = true;
    passwordInput.disabled = true;
    confirmInput.disabled = true;
    adultInput.disabled = true;
    submit.textContent = 'Criando conta...';
    error.textContent = '';
    updateAdminAuthControls();

    const isCurrent = () =>
      generation === adminSessionGeneration &&
      adminAuthOperation === 'signup' &&
      !adminAccessToken &&
      !inviteTokenFromURL;

    try {
      const client = initializeSupabaseClient();
      const { data, error: signupError } = await client.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: 'https://denisacoutinho-lang.github.io/evobrinque/'
        }
      });

      if (!isCurrent()) return;

      // O fluxo deve exigir confirmação por e-mail.
      if (data?.session) {
        await client.auth.signOut({ scope: 'local' });
        error.textContent = 'A confirmação por e-mail está indisponível. Tente novamente mais tarde.';
        return;
      }

      if (signupError) {
        const existing = ['email_exists', 'user_already_exists']
          .includes(signupError.code);

        if (!existing) {
          error.textContent = signupError.status === 429
            ? 'Muitas tentativas. Aguarde e tente novamente mais tarde.'
            : 'Não foi possível solicitar o cadastro. Confira os dados e tente novamente.';
          return;
        }
      }

      passwordInput.value = '';
      confirmInput.value = '';
      form.hidden = true;
      done.hidden = false;
      modal.querySelector('#responsible-signup-close').focus();

    } catch {
      if (isCurrent()) {
        error.textContent = 'Não foi possível solicitar o cadastro. Tente novamente.';
      }
    } finally {
      passwordInput.value = '';
      confirmInput.value = '';
      saving = false;
      submit.disabled = false;
      cancel.disabled = false;
      emailInput.disabled = false;
      passwordInput.disabled = false;
      confirmInput.disabled = false;
      adultInput.disabled = false;
      submit.textContent = 'Criar conta';

      if (adminAuthOperation === 'signup') finishAdminAuthOperation();
    }
  });

  try {
    modal.showModal();
  } catch {
    modal.remove();
    responsibleSignupOpen = false;
    alert('Não foi possível abrir o cadastro. Tente novamente.');
  }
}
