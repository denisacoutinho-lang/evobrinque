// EVOBRINQUE 695.11.10 — Cliente compartilhado de fotos de produtos.
// Nome do arquivo no GitHub: product-photos.js
// Nao armazena tokens, fotos ou links assinados no localStorage.
(() => {
  'use strict';
  const PROJECT = 'https://qulltcckmrkawsyxbfux.supabase.co';
  // Nome de exibicao no Supabase: product-photos. Slug original: clever-service.
  const ENDPOINT = PROJECT + '/functions/v1/clever-service';
  const MAX_IMAGE = 1048576, MAX_BASE64 = Math.ceil(MAX_IMAGE / 3) * 4;
  const MAX_SOURCE = 15 * 1024 * 1024;
  const MAX_SIDE = 800;
  const TOKEN = /^[a-f0-9]{64}$/;
  const UUID_JPG = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.jpg$/;
  const JWT = /^[A-Za-z0-9._-]{1,8192}$/;

  class PhotoError extends Error {
    constructor(message, status = 0) {
      super(message);
      this.name = 'PhotoError';
      this.status = status;
    }
  }

  function id(value) {
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 1 ||
        !['number','string'].includes(typeof value) ||
        (typeof value === 'string' && !/^[1-9][0-9]*$/.test(value))) {
      throw new PhotoError('Identificador de produto ou lojinha inválido.');
    }
    return n;
  }
  function validPath(value, storeId, productId) {
    return typeof value === 'string' &&
      value.startsWith(storeId + '/' + productId + '/') &&
      UUID_JPG.test(value.slice((storeId + '/' + productId + '/').length));
  }
  function signedUrl(value, storeId, productId) {
    if (value === null) return null;
    if (typeof value !== 'string' || value.length > 4096) throw new PhotoError('Link de foto inválido.');
    try {
      const u = new URL(value);
      const prefix = '/storage/v1/object/sign/product-images/';
      if (u.origin !== PROJECT || u.username || u.password ||
          !u.pathname.startsWith(prefix) || !u.searchParams.get('token') ||
          !validPath(u.pathname.slice(prefix.length), storeId, productId)) throw new Error();
      return u.href;
    } catch {
      throw new PhotoError('Link de foto inválido.');
    }
  }
  function expected(value, storeId, productId) {
    if (value === null || validPath(value, storeId, productId)) return value;
    throw new PhotoError('Atualize a lista para conferir a foto atual.');
  }

  function client(config) {
    // Cada cliente representa um instantaneo da sessao atual. O chamador
    // descarta resultados se houver logout, troca de loja ou revogacao.
    const mode = config?.mode;
    const storeId = id(config?.storeId);
    const key = config?.publishableKey;
    if (!['owner','child','invite'].includes(mode) ||
        typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
      throw new PhotoError('Configuração de acesso às fotos inválida.');
    }
    const credential = mode === 'owner' ? config.accessToken : config.token;
    if (typeof credential !== 'string' ||
        !(mode === 'owner' ? JWT : TOKEN).test(credential)) {
      throw new PhotoError('Entre novamente para acessar as fotos.', 401);
    }

    async function request(action, fields = {}) {
      const headers = {
        'apikey': key,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      };
      const body = { action, mode, store_id: storeId, ...fields };
      if (mode === 'owner') headers.Authorization = 'Bearer ' + credential;
      else body.token = credential;
      let response;
      let result;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), action === 'upload' ? 45000 : 20000);
      try {
        response = await fetch(ENDPOINT, {
          method: 'POST', headers, body: JSON.stringify(body),
          credentials: 'omit', redirect: 'error', cache: 'no-store',
          referrerPolicy: 'no-referrer', signal: controller.signal
        });
        result = await response.json();
      } catch {
        throw new PhotoError(action === 'list'
          ? 'Não foi possível consultar as fotos. Atualize a lista.'
          : 'Não foi possível confirmar a alteração da foto. Atualize a lista antes de tentar novamente.');
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok || !result || result.ok !== true) {
        const status = Number(response.status) || 0;
        const msg = status === 401 || status === 403
          ? 'Acesso à foto não autorizado. Confira sua sessão.'
          : status === 409
          ? 'A foto mudou ou existe um envio em andamento. Atualize a lista.'
          : status === 413 || status === 422
          ? 'Não foi possível validar a imagem. Escolha outra foto.'
          : action === 'list'
          ? 'Não foi possível consultar as fotos. Atualize a lista.'
          : 'Não foi possível confirmar a alteração da foto. Atualize a lista antes de tentar novamente.';
        throw new PhotoError(msg, status);
      }
      return result;
    }

    async function list(productIds) {
      if (!Array.isArray(productIds)) throw new PhotoError('Lista de produtos inválida.');
      const ids = [...new Set(productIds.map(id))];
      const photos = new Map();
      // O servidor limita cada consulta a 100 produtos.
      for (let start = 0; start < ids.length; start += 100) {
        const requested = ids.slice(start, start + 100);
        const startedAt = Date.now();
        const result = await request('list', { product_ids: requested });
        if (!Array.isArray(result.photos) || result.photos.length > requested.length ||
            !Number.isInteger(result.expires_in) || result.expires_in < 1 || result.expires_in > 300) {
          throw new PhotoError('Resposta de fotos inválida.');
        }
        for (const item of result.photos) {
          const productId = id(item?.product_id);
          if (!requested.includes(productId) || photos.has(productId)) {
            throw new PhotoError('Resposta de fotos inválida.');
          }
          const url = signedUrl(item.url, storeId, productId);
          let path = null;
          if (mode !== 'invite') {
            path = expected(item.path, storeId, productId);
            if (url && (!path || new URL(url).pathname !== '/storage/v1/object/sign/product-images/' + path)) {
              throw new PhotoError('Resposta de fotos inválida.');
            }
          }
          photos.set(productId, Object.freeze({
            productId, url, path,
            expiresAt: startedAt + result.expires_in * 1000
          }));
        }
      }
      return photos;
    }

    async function upload(product, previousPath, imageBase64) {
      if (mode === 'invite') throw new PhotoError('Familiares apenas visualizam fotos.', 403);
      const productId = id(product);
      const path = expected(previousPath, storeId, productId);
      if (typeof imageBase64 !== 'string' || imageBase64.length < 16 ||
          imageBase64.length > MAX_BASE64 || imageBase64.length % 4 !== 0 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
        throw new PhotoError('Imagem inválida ou muito grande.');
      }
      const result = await request('upload', {
        product_id: productId, expected_path: path, image_base64: imageBase64
      });
      if (id(result.product_id) !== productId || !validPath(result.path, storeId, productId)) {
        throw new PhotoError('Não foi possível confirmar a foto. Atualize a lista.');
      }
      return { productId, path: result.path };
    }

    async function remove(product, previousPath) {
      if (mode === 'invite') throw new PhotoError('Familiares apenas visualizam fotos.', 403);
      const productId = id(product);
      const path = expected(previousPath, storeId, productId);
      const result = await request('remove', { product_id: productId, expected_path: path });
      if (id(result.product_id) !== productId || result.path !== null) {
        throw new PhotoError('Não foi possível confirmar a remoção. Atualize a lista.');
      }
      return { productId, path: null };
    }

    return Object.freeze({ list, upload, remove });
  }

  async function loadImage(file) {
    // As imagens so sao decodificadas localmente. O servidor recebe apenas
    // o JPEG reencodificado pelo canvas, sem o arquivo original.
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { source: bitmap, width: bitmap.width, height: bitmap.height,
          close: () => bitmap.close() };
      } catch { /* tenta o decodificador de imagem do navegador */ }
    }
    const temporaryURL = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = temporaryURL;
      });
      return { source: image, width: image.naturalWidth, height: image.naturalHeight,
        close: () => URL.revokeObjectURL(temporaryURL) };
    } catch {
      URL.revokeObjectURL(temporaryURL);
      throw new PhotoError('Formato incompatível. Tente uma foto JPG ou PNG.');
    }
  }

  async function prepareImage(file) {
    if (!file || !Number.isFinite(file.size) || file.size <= 0 ||
        file.size > MAX_SOURCE) throw new PhotoError('Escolha uma foto de até 15 MB.');
    const supported = /^image\/(jpeg|png|webp|avif|heic|heif|bmp)$/i;
    if (!supported.test(file.type || '') &&
        !(!file.type && /\.(jpe?g|png|webp|avif|heic|heif|bmp)$/i.test(file.name || ''))) {
      throw new PhotoError('Escolha uma foto JPG, PNG ou outro formato de câmera compatível.');
    }

    let decoded;
    let canvas;
    try {
      decoded = await loadImage(file);
      const { width, height } = decoded;
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
          width < 1 || height < 1 || width * height > 65000000) {
        throw new PhotoError('Foto muito grande. Escolha uma imagem menor.');
      }
      const scale = Math.min(1, MAX_SIDE / Math.max(width,height));
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new PhotoError('Não foi possível preparar a foto.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);

      // O canvas produz JPEG; nao sao enviados EXIF, nome ou arquivo original.
      for (const quality of [0.82, 0.68, 0.52]) {
        const dataURL = canvas.toDataURL('image/jpeg', quality);
        const prefix = 'data:image/jpeg;base64,';
        if (!dataURL.startsWith(prefix)) throw new PhotoError('O navegador não conseguiu gerar JPEG.');
        const base64 = dataURL.slice(prefix.length);
        const bytes = base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
        if (base64.length >= 16 && base64.length <= MAX_BASE64 && bytes <= MAX_IMAGE) {
          return Object.freeze({ base64, preview: dataURL, width: canvas.width, height: canvas.height });
        }
      }
      throw new PhotoError('Não foi possível compactar a foto. Escolha outra imagem.');
    } catch (error) {
      if (error instanceof PhotoError) throw error;
      throw new PhotoError('Não foi possível preparar a foto. Tente JPG ou PNG.');
    } finally {
      try { decoded?.close(); } catch { /* libera a imagem temporaria */ }
      if (canvas) { canvas.width = 1; canvas.height = 1; }
    }
  }

  // Nenhum estado de sessao compartilhado e nenhuma gravacao persistente.
  // Usar imagens apenas enquanto o contexto do chamador continuar valido.
  window.EvoPhotos = Object.freeze({ client, prepareImage, PhotoError });
})();
