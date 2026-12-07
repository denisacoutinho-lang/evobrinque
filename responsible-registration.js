let responsibleRegistrationBusy = false;

async function openResponsibleRegistration() {
  if (
    inviteTokenFromURL ||
    !adminAccessToken ||
    !ADMIN_USER_ID ||
    adminAuthOperation ||
    responsibleRegistrationBusy
  ) return;

  responsibleRegistrationBusy = true;

  const userId = ADMIN_USER_ID;
  const token = adminAccessToken;
  const generation = adminSessionGeneration;

  const isCurrent = () =>
    generation === adminSessionGeneration &&
    ADMIN_USER_ID === userId &&
    Boolean(adminAccessToken);

  async function refreshRegistrationAccess() {
    try {
      if (!isCurrent()) return false;

      await loadOwnedStores();

      if (!isCurrent()) return false;

      render();

      return responsibleRegistrationComplete === true;
    } catch {
      return false;
    }
  }

  const headers = {
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json'
  };

  async function rpc(name, args = {}) {
    const response = await fetch(
      SUPABASE_URL + '/rest/v1/rpc/' + name,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!response.ok) {
      throw new Error('Não foi possível concluir a operação.');
    }

    const body = await response.text();
    return body ? JSON.parse(body) : null;
  }

  let modal = null;

  try {
    const complete = await rpc(
      'is_responsible_registration_complete'
    );

    if (!isCurrent()) return;

       if (complete === true) {
      const refreshed = await refreshRegistrationAccess();

      if (!isCurrent()) return;

      alert(refreshed
        ? 'Seu cadastro já está completo!'
        : 'Seu cadastro está completo. Atualize a página para liberar o acesso.');

      return;
    }

    if (complete !== false) {
      throw new Error('Resposta inválida.');
    }

    const response = await fetch(
      SUPABASE_URL +
      '/rest/v1/responsible_profiles?select=full_name&user_id=eq.' +
      encodeURIComponent(userId),
      {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(10000)
      }
    );

    if (!response.ok) throw new Error('Consulta indisponível.');

    const profiles = await response.json();

    if (!isCurrent()) return;

    if (!Array.isArray(profiles) || profiles.length > 1) {
      throw new Error('Perfil inválido.');
    }

    modal = document.createElement('dialog');
    modal.className = 'card';
    modal.style.cssText =
      'width:calc(100% - 32px);max-width:440px;max-height:90dvh;overflow:auto;border:0;color:#153178;margin:auto';
    modal.setAttribute('aria-labelledby', 'responsible-title');

    modal.innerHTML = `
      <h2 id="responsible-title">Cadastro do responsável</h2>
      <p class="muted">Complete seu cadastro para administrar suas lojinhas.</p>

      <form id="responsible-form">
        <div class="field">
          <label for="responsible-name">Nome completo</label>
          <input id="responsible-name" required minlength="2"
            maxlength="100" autocomplete="name">
        </div>

        <label style="font-weight:normal;margin:16px 0">
          <input id="responsible-adult" type="checkbox"
            required style="width:auto">
          Declaro ter 18 anos ou mais.
        </label>

        <label style="font-weight:normal;margin:16px 0">
          <input id="responsible-terms" type="checkbox"
            required style="width:auto">
          Li e aceito os
          <a href="legal/termos-de-uso-v0.1.html"
             target="_blank" rel="noopener noreferrer">
            Termos de Uso
          </a>.
        </label>

        <label style="font-weight:normal;margin:16px 0">
          <input id="responsible-privacy" type="checkbox"
            required style="width:auto">
          Li e estou ciente da
          <a href="legal/politica-de-privacidade-v0.1.html"
             target="_blank" rel="noopener noreferrer">
            Política de Privacidade
          </a>.
        </label>

        <p class="admin-error" id="responsible-error"
           role="alert"></p>

        <button class="button" id="responsible-save" type="submit">
          Concluir cadastro
        </button>

        <button class="button secondary" id="responsible-cancel"
           type="button">Cancelar</button>
      </form>`;

    document.body.appendChild(modal);

    const form = modal.querySelector('#responsible-form');
    const name = modal.querySelector('#responsible-name');
    const adult = modal.querySelector('#responsible-adult');
    const terms = modal.querySelector('#responsible-terms');
    const privacy = modal.querySelector('#responsible-privacy');
    const save = modal.querySelector('#responsible-save');
    const cancel = modal.querySelector('#responsible-cancel');
    const error = modal.querySelector('#responsible-error');

    if (profiles.length === 1) {
      name.value = profiles[0].full_name;
      name.readOnly = true;
    }

    let saving = false;

    modal.addEventListener('close', () => {
      modal.remove();
      responsibleRegistrationBusy = false;
    }, { once: true });

    modal.addEventListener('cancel', event => {
      if (saving) event.preventDefault();
    });

    cancel.addEventListener('click', () => {
      if (!saving) modal.close();
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();

      if (saving) return;

      if (!isCurrent()) {
        modal.close();
        return;
      }

      const fullName = name.value.trim();

      if (
        fullName.length < 2 ||
        fullName.length > 100 ||
        !adult.checked ||
        !terms.checked ||
        !privacy.checked
      ) {
        error.textContent = 'Confira todos os campos obrigatórios.';
        return;
      }

      saving = true;
      save.disabled = true;
      cancel.disabled = true;
      save.textContent = 'Salvando cadastro...';
      error.textContent = '';

      try {
        await rpc('complete_responsible_profile', {
          p_full_name: fullName,
          p_adult_declared: adult.checked
        });

        if (!isCurrent()) {
          modal.close();
          return;
        }

        await rpc('register_responsible_legal_acceptances', {
          p_terms_accepted: terms.checked,
          p_terms_version: '0.1',
          p_privacy_acknowledged: privacy.checked,
          p_privacy_version: '0.1'
        });

        if (!isCurrent()) {
          modal.close();
          return;
        }

        const confirmed = await rpc(
          'is_responsible_registration_complete'
        );

        if (!isCurrent()) {
          modal.close();
          return;
        }

        if (confirmed !== true) {
          throw new Error('Cadastro ainda incompleto.');
        }

                const refreshed = await refreshRegistrationAccess();

        modal.close();

        if (!isCurrent()) return;

        alert(refreshed
          ? 'Cadastro do responsável concluído com sucesso!'
          : 'Cadastro concluído com sucesso. Atualize a página para liberar o acesso.');

      } catch (e) {
        error.textContent =
          'Não foi possível concluir o cadastro. Tente novamente.';
      } finally {
        saving = false;
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = 'Concluir cadastro';
      }
    });

    modal.showModal();

  } catch (e) {
    alert('Não foi possível consultar seu cadastro. Tente novamente.');
  } finally {
    if (!modal || !modal.open) {
      modal?.remove();
      responsibleRegistrationBusy = false;
    }
  }
}
