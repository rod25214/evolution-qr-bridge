/* Painel de testes da Evolution API */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  key: localStorage.getItem('eqb_admin_key') || '',
  instance: localStorage.getItem('eqb_instance') || 'whatsapp',
  pollTimer: null,
};

const QUERY_ACTIONS = new Set(['groupInfo', 'groupParticipants', 'groupInviteCode', 'groupLeave']);

const STATUS_LABELS = {
  open: 'Conectado',
  waiting_qr: 'Aguardando leitura do QR',
  connecting: 'Conectando...',
  close: 'Desconectado',
  disconnected: 'Desconectado',
  not_found: 'Sem registro no Supabase',
  unknown: 'Desconhecido',
};

const STATE_LABELS = {
  open: 'Conectado (open)',
  close: 'Desconectado (close)',
  connecting: 'Conectando (connecting)',
};

/* ---------------- utilidades ---------------- */

function txt(form, name) {
  const el = form.elements[name];
  return el ? String(el.value ?? '').trim() : '';
}

function digitsOnly(value) {
  return String(value ?? '').replace(/\D+/g, '');
}

function lines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function checked(form, name) {
  const el = form.elements[name];
  return Boolean(el && el.checked);
}

function numOr(form, name, fallback) {
  const raw = txt(form, name);
  if (raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Valor inválido em "${name}".`);
  return n;
}

function destNumber(form) {
  const el = form.closest('.panel')?.querySelector('.num-field');
  const n = digitsOnly(el?.value || '');
  if (!n) throw new Error('Informe o número do destinatário no topo da aba.');
  return n;
}

function toJid(value) {
  const v = String(value || '').trim();
  if (!v) throw new Error('Informe a conversa (remoteJid ou número).');
  return v.includes('@') ? v : `${digitsOnly(v)}@s.whatsapp.net`;
}

function requireText(value, message) {
  if (!value) throw new Error(message);
  return value;
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

async function fileOrUrl(form) {
  const fileEl = form.querySelector('input[type="file"]');
  if (fileEl && fileEl.files && fileEl.files[0]) {
    const file = fileEl.files[0];
    const dataUrl = await readAsDataURL(file);
    return {
      base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
      mimetype: file.type || 'application/octet-stream',
      fileName: file.name,
      isFile: true,
    };
  }
  const url = txt(form, 'url');
  if (url) return { url };
  throw new Error('Escolha um arquivo ou informe uma URL.');
}

/* ---------------- chamadas ao backend ---------------- */

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch(path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': state.key },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (err) {
    return { httpStatus: 0, ok: false, error: `falha de rede: ${err.message}` };
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (res.status === 401) openLogin('Chave de administração inválida.');
  return { httpStatus: res.status, ...data };
}

function action(name, payload = {}) {
  return api(`/api/action/${encodeURIComponent(name)}`, { method: 'POST', body: payload });
}

/* ---------------- console de resultado ---------------- */

function showResult(title, res) {
  const pre = $('#console-body');
  const ok = res && res.ok === true;
  $('#console-title').textContent = title;
  pre.className = ok ? '' : 'fail';

  let meta = '';
  let payload = res;
  if (res && typeof res === 'object') {
    const { httpStatus, ...rest } = res;
    payload = rest;
    if (res.evolutionStatus !== undefined) meta = `[Evolution HTTP ${res.evolutionStatus}] `;
    else if (res.httpStatus) meta = `[HTTP ${res.httpStatus}] `;
  }
  pre.textContent = `${meta}${ok ? 'OK' : 'ERRO'}\n${JSON.stringify(payload, null, 2)}`;
  $('#console').classList.remove('minimized');
  $('#console-toggle').textContent = 'Minimizar';
}

/* ---------------- construtores de payload ---------------- */

function buttonRowTemplate() {
  return `<div class="dyn-row button-row">
    <select data-field="type">
      <option value="reply">Resposta (reply)</option>
      <option value="url">Abrir link (url)</option>
      <option value="call">Ligar (call)</option>
      <option value="copy">Copiar código (copy)</option>
      <option value="pix">PIX (pix)</option>
    </select>
    <input data-field="displayText" placeholder="Texto do botão" />
    <input data-field="id" data-show="reply" placeholder="id (ex.: opcao-1)" />
    <input data-field="url" data-show="url" placeholder="https://..." />
    <input data-field="phoneNumber" data-show="call" placeholder="5511999999999" />
    <input data-field="copyCode" data-show="copy" placeholder="Código para copiar" />
    <select data-field="keyType" data-show="pix">
      <option value="phone">Telefone</option>
      <option value="email">E-mail</option>
      <option value="cpf">CPF</option>
      <option value="cnpj">CNPJ</option>
      <option value="random">Aleatória</option>
    </select>
    <input data-field="key" data-show="pix" placeholder="Chave PIX" />
    <input data-field="name" data-show="pix" placeholder="Nome do recebedor" />
    <input data-field="currency" data-show="pix" value="BRL" placeholder="Moeda" />
    <button type="button" class="ghost remove-row" title="Remover botão">×</button>
  </div>`;
}

function listRowTemplate() {
  return `<div class="dyn-row list-row">
    <input data-field="title" placeholder="Título da linha" />
    <input data-field="description" placeholder="Descrição (opcional)" />
    <input data-field="rowId" placeholder="rowId (opcional)" />
    <button type="button" class="ghost remove-row" title="Remover linha">×</button>
  </div>`;
}

function sectionTemplate() {
  return `<div class="dyn-block section-row">
    <div class="row">
      <input data-field="title" placeholder="Título da seção" />
      <button type="button" class="ghost remove-row" title="Remover seção">×</button>
    </div>
    <div class="rows-list">${listRowTemplate()}</div>
    <button type="button" class="ghost small add-row">+ Adicionar linha</button>
  </div>`;
}

function cardTemplate() {
  return `<div class="dyn-block card-row">
    <div class="row">
      <strong>Cartão</strong>
      <button type="button" class="ghost remove-row" title="Remover cartão">×</button>
    </div>
    <label>Foto do cartão (arquivo)
      <input type="file" data-card-file accept="image/*" />
    </label>
    <label>Foto do cartão (URL)
      <input data-field="imageUrl" placeholder="https://... (opcional)" />
    </label>
    <label>Texto do cartão
      <textarea data-field="body" rows="2" placeholder="Título e descrição do cartão"></textarea>
    </label>
    <label>Rodapé do cartão
      <input data-field="footer" placeholder="opcional" />
    </label>
    <div class="buttons-list">${buttonRowTemplate()}</div>
    <button type="button" class="ghost small add-card-button">+ Adicionar botão</button>
  </div>`;
}

function refreshButtonRow(row) {
  const type = row.querySelector('[data-field="type"]')?.value || 'reply';
  $$('[data-show]', row).forEach((el) => {
    el.classList.toggle('hidden', !el.dataset.show.split(' ').includes(type));
  });
}

function readButtons(container, opts = {}) {
  const list = $$('.button-row', container).map((row) => {
    const g = (field) => String(row.querySelector(`[data-field="${field}"]`)?.value ?? '').trim();
    const type = g('type');
    const displayText = g('displayText');
    if (!displayText) throw new Error('Preencha o texto de todos os botões.');
    const b = { type, displayText };
    if (type === 'reply') b.id = g('id') || `botao-${Math.random().toString(36).slice(2, 8)}`;
    if (type === 'url') {
      if (!g('url')) throw new Error('Botão de link sem URL.');
      b.url = g('url');
    }
    if (type === 'call') {
      if (!digitsOnly(g('phoneNumber'))) throw new Error('Botão de ligar sem telefone.');
      b.phoneNumber = digitsOnly(g('phoneNumber'));
    }
    if (type === 'copy') {
      if (!g('copyCode')) throw new Error('Botão de copiar sem código.');
      b.copyCode = g('copyCode');
    }
    if (type === 'pix') {
      if (!g('key')) throw new Error('Botão PIX sem chave.');
      b.keyType = g('keyType') || 'random';
      b.key = g('key');
      b.name = g('name') || 'Recebedor';
      b.currency = g('currency') || 'BRL';
    }
    return b;
  });

  // Cartões de carrossel: até 3 botões, sem PIX.
  if (opts.carousel) {
    if (list.some((b) => b.type === 'pix')) {
      throw new Error('Cartão de carrossel não aceita botão PIX.');
    }
    if (list.length > 3) {
      throw new Error('Cada cartão aceita até 3 botões.');
    }
    return list;
  }

  // Regras da Evolution API (o WhatsApp não aceita misturar tipos).
  const hasReply = list.some((b) => b.type === 'reply');
  const hasPix = list.some((b) => b.type === 'pix');
  const ctaCount = list.filter((b) => ['url', 'call', 'copy'].includes(b.type)).length;
  if (hasReply) {
    if (list.length > 3) {
      throw new Error('Use no máximo 3 botões de resposta (reply).');
    }
    if (list.some((b) => b.type !== 'reply')) {
      throw new Error(
        'Botões de resposta (reply) não podem ser misturados com link, ligar, copiar ou PIX. Deixe todos como reply ou mude todos para o outro tipo.',
      );
    }
  }
  if (hasPix && list.length > 1) {
    throw new Error('O botão PIX precisa ser o único botão da mensagem.');
  }
  if (ctaCount > 2) {
    throw new Error('Use no máximo 2 botões de link, ligar ou copiar.');
  }
  return list;
}

function readSections(form) {
  const sections = $$('.section-row', form)
    .map((sec) => {
      const title = String(sec.querySelector(':scope > .row > [data-field="title"]')?.value ?? '').trim();
      const rows = $$('.list-row', sec)
        .map((r) => {
          const t = String(r.querySelector('[data-field="title"]')?.value ?? '').trim();
          if (!t) return null;
          const d = String(r.querySelector('[data-field="description"]')?.value ?? '').trim();
          const id = String(r.querySelector('[data-field="rowId"]')?.value ?? '').trim();
          const row = { title: t, rowId: id || `linha-${Math.random().toString(36).slice(2, 8)}` };
          if (d) row.description = d;
          return row;
        })
        .filter(Boolean);
      return { title, rows };
    })
    .filter((s) => s.title && s.rows.length);
  if (!sections.length) throw new Error('Adicione ao menos uma seção com uma linha.');
  return sections;
}

// Foto opcional: usa o arquivo (vira base64) ou a URL do campo indicado.
async function optionalImage(form, urlField) {
  const fileEl = form.querySelector('input[type="file"]');
  if (fileEl && fileEl.files && fileEl.files[0]) {
    const dataUrl = await readAsDataURL(fileEl.files[0]);
    return dataUrl.slice(dataUrl.indexOf(',') + 1);
  }
  return txt(form, urlField);
}

async function readCards(form) {
  const cards = $$('.card-row', form);
  if (!cards.length) throw new Error('Adicione ao menos um cartão.');
  if (cards.length > 10) throw new Error('Use no máximo 10 cartões.');

  const out = [];
  for (const card of cards) {
    const body = String(card.querySelector('[data-field="body"]')?.value ?? '').trim();
    if (!body) throw new Error('Escreva o texto de todos os cartões.');
    const buttons = readButtons(card, { carousel: true });
    if (!buttons.length) throw new Error('Cada cartão precisa de ao menos um botão.');

    const item = { body, buttons };
    const footer = String(card.querySelector('[data-field="footer"]')?.value ?? '').trim();
    if (footer) item.footer = footer;

    const fileEl = card.querySelector('[data-card-file]');
    let image = String(card.querySelector('[data-field="imageUrl"]')?.value ?? '').trim();
    if (fileEl && fileEl.files && fileEl.files[0]) {
      const dataUrl = await readAsDataURL(fileEl.files[0]);
      image = dataUrl.slice(dataUrl.indexOf(',') + 1);
    }
    if (image) item.imageUrl = image;
    out.push(item);
  }
  return out;
}

const builders = {
  /* ----- mensagens ----- */
  sendText: (f) => {
    const text = requireText(txt(f, 'text'), 'Escreva o texto da mensagem.');
    const out = { number: destNumber(f), text, linkPreview: checked(f, 'linkPreview') };
    const delay = numOr(f, 'delay', undefined);
    if (delay !== undefined) out.delay = delay;
    return out;
  },

  sendMedia: async (f) => {
    const src = await fileOrUrl(f);
    const mediatype = txt(f, 'mediatype') || 'image';
    const out = { number: destNumber(f), mediatype, media: src.base64 || src.url };
    const caption = txt(f, 'caption');
    if (caption) out.caption = caption;
    const fileName = txt(f, 'fileName') || (mediatype === 'document' && src.isFile ? src.fileName : '');
    if (fileName) out.fileName = fileName;
    if (src.mimetype) out.mimetype = src.mimetype;
    return out;
  },

  sendAudio: async (f) => {
    const src = await fileOrUrl(f);
    return { number: destNumber(f), audio: src.base64 || src.url };
  },

  sendSticker: async (f) => {
    const src = await fileOrUrl(f);
    return { number: destNumber(f), sticker: src.base64 || src.url };
  },

  sendPtv: async (f) => {
    const src = await fileOrUrl(f);
    return { number: destNumber(f), video: src.base64 || src.url };
  },

  /* ----- interativos ----- */
  sendButtons: async (f) => {
    const buttons = readButtons(f);
    if (!buttons.length) throw new Error('Adicione ao menos um botão.');
    const out = { number: destNumber(f), title: txt(f, 'title') || 'Escolha uma opção', buttons };
    const description = txt(f, 'description');
    if (description) out.description = description;
    const footer = txt(f, 'footer');
    if (footer) out.footer = footer;
    const image = await optionalImage(f, 'imageUrl');
    if (image) out.thumbnailUrl = image;
    return out;
  },

  sendList: (f) => {
    const title = requireText(txt(f, 'title'), 'Informe o título da lista.');
    const buttonText = requireText(txt(f, 'buttonText'), 'Informe o texto do botão da lista.');
    const footerText = requireText(txt(f, 'footerText'), 'Informe o rodapé da lista.');
    const sections = readSections(f);
    const out = { number: destNumber(f), title, buttonText, footerText, sections };
    const description = txt(f, 'description');
    if (description) out.description = description;
    return out;
  },

  sendCarousel: async (f) => {
    const body = requireText(txt(f, 'body'), 'Escreva o texto do carrossel.');
    const cards = await readCards(f);
    return { number: destNumber(f), body, cards };
  },

  sendPoll: (f) => {
    const name = requireText(txt(f, 'name'), 'Informe a pergunta da enquete.');
    const values = lines(txt(f, 'values'));
    if (values.length < 2 || values.length > 10) throw new Error('A enquete precisa de 2 a 10 opções.');
    return { number: destNumber(f), name, values, selectableCount: numOr(f, 'selectableCount', 1) };
  },

  /* ----- extras ----- */
  sendLocation: (f) => {
    const latitude = numOr(f, 'latitude', undefined);
    const longitude = numOr(f, 'longitude', undefined);
    if (latitude === undefined || longitude === undefined) throw new Error('Informe latitude e longitude.');
    const name = requireText(txt(f, 'name'), 'Informe o nome do local.');
    const address = requireText(txt(f, 'address'), 'Informe o endereço.');
    return { number: destNumber(f), latitude, longitude, name, address };
  },

  sendContact: (f) => {
    const fullName = requireText(txt(f, 'fullName'), 'Informe o nome do contato.');
    const phoneNumber = digitsOnly(txt(f, 'phoneNumber'));
    if (!phoneNumber) throw new Error('Informe o telefone do contato.');
    const contact = { fullName, phoneNumber };
    const organization = txt(f, 'organization');
    if (organization) contact.organization = organization;
    return { number: destNumber(f), contact: [contact] };
  },

  sendReaction: (f) => {
    const id = requireText(txt(f, 'id'), 'Informe o ID da mensagem.');
    const reaction = requireText(txt(f, 'reaction'), 'Informe o emoji da reação.');
    return {
      key: { remoteJid: toJid(txt(f, 'remoteJid')), fromMe: checked(f, 'fromMe'), id },
      reaction,
    };
  },

  /* ----- grupos ----- */
  groupCreate: (f) => {
    const subject = requireText(txt(f, 'subject'), 'Informe o assunto do grupo.');
    const participants = lines(txt(f, 'participants')).map(digitsOnly).filter(Boolean);
    if (!participants.length) throw new Error('Informe ao menos um participante.');
    const out = { subject, participants };
    const description = txt(f, 'description');
    if (description) out.description = description;
    return out;
  },

  groupInfo: (f) => ({ groupJid: requireText(txt(f, 'groupJid'), 'Informe o groupJid.') }),
  groupParticipants: (f) => ({ groupJid: requireText(txt(f, 'groupJid'), 'Informe o groupJid.') }),
  groupInviteCode: (f) => ({ groupJid: requireText(txt(f, 'groupJid'), 'Informe o groupJid.') }),
  groupLeave: (f) => ({ groupJid: requireText(txt(f, 'groupJid'), 'Informe o groupJid.') }),

  groupUpdateParticipants: (f) => {
    const groupJid = requireText(txt(f, 'groupJid'), 'Informe o groupJid.');
    const participants = lines(txt(f, 'participants')).map(digitsOnly).filter(Boolean);
    if (!participants.length) throw new Error('Informe ao menos um participante.');
    return { groupJid, action: txt(f, 'action') || 'add', participants };
  },

  groupUpdateSubject: (f) => ({
    groupJid: requireText(txt(f, 'groupJid'), 'Informe o groupJid.'),
    subject: requireText(txt(f, 'subject'), 'Informe o novo assunto.'),
  }),

  groupUpdateDescription: (f) => ({
    groupJid: requireText(txt(f, 'groupJid'), 'Informe o groupJid.'),
    description: requireText(txt(f, 'description'), 'Informe a nova descrição.'),
  }),

  /* ----- chat e perfil ----- */
  checkNumbers: (f) => {
    const numbers = lines(txt(f, 'numbers')).map(digitsOnly).filter(Boolean);
    if (!numbers.length) throw new Error('Informe ao menos um número.');
    return { numbers };
  },

  sendPresence: (f) => ({
    number: destNumber(f),
    presence: txt(f, 'presence') || 'composing',
    delay: numOr(f, 'delay', 5000),
  }),

  markAsRead: (f) => {
    const id = requireText(txt(f, 'id'), 'Informe o ID da mensagem.');
    return {
      readMessages: [{ remoteJid: toJid(txt(f, 'remoteJid')), id, fromMe: checked(f, 'fromMe') }],
    };
  },

  blockUser: (f) => ({ number: destNumber(f), status: txt(f, 'status') || 'block' }),

  fetchProfile: (f) => ({ number: destNumber(f) }),
  profilePicture: (f) => ({ number: destNumber(f) }),

  updateProfileName: (f) => ({ name: requireText(txt(f, 'name'), 'Informe o nome.') }),
  updateProfileStatus: (f) => ({ status: requireText(txt(f, 'status'), 'Informe o recado.') }),
};

/* ---------------- login ---------------- */

function openLogin(message) {
  $('#login').classList.remove('hidden');
  $('#login-error').textContent = message || '';
  setTimeout(() => $('#login-key')?.focus(), 50);
}

function closeLogin() {
  $('#login').classList.add('hidden');
  $('#login-key').value = '';
}

async function onLoginSubmit(e) {
  e.preventDefault();
  const key = $('#login-key').value.trim();
  if (!key) return;
  state.key = key;
  const r = await api('/api/instance');
  if (r.httpStatus === 401) return; // mensagem já exibida por api()
  if (r.httpStatus === 0) {
    $('#login-error').textContent = r.error || 'Falha de rede.';
    return;
  }
  localStorage.setItem('eqb_admin_key', key);
  closeLogin();
  refreshQr();
  refreshInstance();
  startPolling();
}

/* ---------------- status e QR ---------------- */

function setStatus(dotClass, text) {
  $('#status-dot').className = `dot${dotClass ? ` ${dotClass}` : ''}`;
  $('#status-text').textContent = text;
}

async function refreshQr() {
  let d = {};
  try {
    const res = await fetch('/qr', { cache: 'no-store' });
    d = await res.json().catch(() => ({}));
    if (!d.httpStatus) d.httpStatus = res.status;
  } catch {
    d = {};
  }

  const name = d.instance || state.instance;
  if (name) {
    state.instance = name;
    localStorage.setItem('eqb_instance', name);
    $('#top-instance').textContent = `instância: ${name}`;
    $('#conn-instance').textContent = name;
  }

  const status = d.status || 'unknown';
  const label = STATUS_LABELS[status] || status;
  const dbError = !d.status && d.error ? String(d.error) : '';
  $('#conn-db-state').textContent = dbError || label;

  if (d.connected) setStatus('ok', 'Conectado');
  else if (d.qrImage) setStatus('warn', 'Aguardando leitura do QR');
  else if (dbError) setStatus('fail', 'Supabase indisponível');
  else if (status === 'not_found' || d.httpStatus === 404) setStatus('', 'Sem QR salvo');
  else setStatus('fail', label);

  const img = $('#qr-img');
  const empty = $('#qr-empty');
  if (d.qrImage) {
    img.src = d.qrImage;
    img.classList.remove('hidden');
    empty.classList.add('hidden');
  } else {
    img.classList.add('hidden');
    img.removeAttribute('src');
    empty.classList.remove('hidden');
    empty.textContent = d.connected
      ? 'WhatsApp conectado. Não precisa de QR.'
      : 'Nenhum QR disponível ainda. Clique em "Conectar / gerar QR".';
  }

  $('#qr-pairing').textContent = d.pairingCode ? `Código de pareamento: ${d.pairingCode}` : '';
  $('#conn-qr-updated').textContent = d.updatedAt ? new Date(d.updatedAt).toLocaleString('pt-BR') : '—';
  return d;
}

async function refreshInstance() {
  if (!state.key) return;
  const r = await api('/api/instance');
  if (r.httpStatus === 401) return;
  if (!r.ok) {
    $('#conn-state').textContent = `Evolution: ${r.error || 'erro'}`;
    $('#conn-webhook').textContent = '—';
    return;
  }
  $('#conn-instance').textContent = r.instance;
  $('#conn-state').textContent = r.exists
    ? r.state
      ? STATE_LABELS[r.state] || r.state
      : 'instância criada'
    : 'instância não criada';
  const wh = r.webhook?.webhook ?? r.webhook;
  $('#conn-webhook').textContent = wh?.url
    ? `${wh.url}${wh.enabled === false ? ' (desativado)' : ''}`
    : 'não configurado';
}

function startPolling() {
  if (state.pollTimer) return;
  let ticks = 0;
  state.pollTimer = setInterval(() => {
    if (document.hidden || !state.key) return;
    ticks += 1;
    refreshQr();
    if (ticks % 5 === 0) refreshInstance();
  }, 4000);
}

/* ---------------- grupos ---------------- */

function fillGroups(data) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.groups) ? data.groups : [];
  const dl = $('#grupos');
  dl.innerHTML = '';
  let count = 0;
  for (const g of list) {
    const jid = g?.id ?? g?.jid ?? g?.remoteJid ?? g?.groupJid;
    if (!jid) continue;
    const opt = document.createElement('option');
    opt.value = jid;
    opt.label = g?.subject ?? g?.name ?? String(jid);
    dl.appendChild(opt);
    count += 1;
  }
  return count;
}

/* ---------------- eventos ---------------- */

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const name = form.dataset.form;
  const btn = form.querySelector('button.primary');
  if (btn) btn.disabled = true;
  try {
    const builder = builders[name];
    if (!builder) throw new Error(`Ação sem construtor: ${name}`);
    const payload = await builder(form);
    const res = await action(name, QUERY_ACTIONS.has(name) ? { query: payload } : { body: payload });
    showResult(name, res);
    if (name === 'logout') refreshQr();
  } catch (err) {
    showResult(name, { ok: false, error: err.message });
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.addEventListener('click', async (e) => {
  const addBtn = e.target.closest('#add-button');
  if (addBtn) {
    const wrap = document.createElement('div');
    wrap.innerHTML = buttonRowTemplate();
    const row = wrap.firstElementChild;
    $('#buttons-list').appendChild(row);
    refreshButtonRow(row);
    return;
  }

  const addSection = e.target.closest('#add-section');
  if (addSection) {
    const wrap = document.createElement('div');
    wrap.innerHTML = sectionTemplate();
    $('#sections-list').appendChild(wrap.firstElementChild);
    return;
  }

  const addCard = e.target.closest('#add-card');
  if (addCard) {
    const wrap = document.createElement('div');
    wrap.innerHTML = cardTemplate();
    const card = wrap.firstElementChild;
    $('#cards-list').appendChild(card);
    refreshButtonRow(card.querySelector('.button-row'));
    return;
  }

  const addCardButton = e.target.closest('.add-card-button');
  if (addCardButton) {
    const card = addCardButton.closest('.card-row');
    const wrap = document.createElement('div');
    wrap.innerHTML = buttonRowTemplate();
    const row = wrap.firstElementChild;
    card.querySelector('.buttons-list').appendChild(row);
    refreshButtonRow(row);
    return;
  }

  const addRow = e.target.closest('.add-row');
  if (addRow) {
    const sec = addRow.closest('.section-row');
    const wrap = document.createElement('div');
    wrap.innerHTML = listRowTemplate();
    sec.querySelector('.rows-list').appendChild(wrap.firstElementChild);
    return;
  }

  const remove = e.target.closest('.remove-row');
  if (remove) {
    const row = remove.closest('.dyn-row, .section-row, .card-row');
    if (row) row.remove();
    return;
  }

  const actBtn = e.target.closest('[data-action-btn]');
  if (actBtn) {
    const name = actBtn.dataset.actionBtn;
    if (actBtn.dataset.confirm && !window.confirm(actBtn.dataset.confirm)) return;
    actBtn.disabled = true;
    try {
      const res = await action(name, { body: {} });
      showResult(name, res);
      if (name === 'restart' || name === 'logout') {
        refreshQr();
        refreshInstance();
      }
    } catch (err) {
      showResult(name, { ok: false, error: err.message });
    } finally {
      actBtn.disabled = false;
    }
  }
});

document.addEventListener('change', (e) => {
  const sel = e.target;
  if (sel.matches && sel.matches('.button-row [data-field="type"]')) {
    refreshButtonRow(sel.closest('.button-row'));
  }
});

document.addEventListener('input', (e) => {
  if (e.target.classList && e.target.classList.contains('num-field')) {
    localStorage.setItem('eqb_number', e.target.value);
  }
});

/* ---------------- inicialização ---------------- */

document.addEventListener('DOMContentLoaded', () => {
  // Número do destinatário compartilhado entre as abas.
  const savedNumber = localStorage.getItem('eqb_number') || '';
  $$('.num-field').forEach((el) => {
    el.value = savedNumber;
  });

  $('#top-instance').textContent = `instância: ${state.instance}`;

  // Linhas iniciais das listas dinâmicas.
  const bw = document.createElement('div');
  bw.innerHTML = buttonRowTemplate();
  const br = bw.firstElementChild;
  $('#buttons-list').appendChild(br);
  refreshButtonRow(br);

  const sw = document.createElement('div');
  sw.innerHTML = sectionTemplate();
  $('#sections-list').appendChild(sw.firstElementChild);

  const cw = document.createElement('div');
  cw.innerHTML = cardTemplate();
  const c1 = cw.firstElementChild;
  $('#cards-list').appendChild(c1);
  refreshButtonRow(c1.querySelector('.button-row'));

  $('#login-form').addEventListener('submit', onLoginSubmit);
  $('#btn-sair').addEventListener('click', () => {
    localStorage.removeItem('eqb_admin_key');
    state.key = '';
    openLogin('Você saiu.');
  });

  $('#tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b === btn));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === btn.dataset.tab));
    if (btn.dataset.tab === 'conexao') {
      refreshQr();
      refreshInstance();
    }
  });

  $('#btn-connect').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await api('/connect', { method: 'POST', body: {} });
      showResult('Conectar / gerar QR', res);
      await refreshQr();
      await refreshInstance();
    } catch (err) {
      showResult('Conectar / gerar QR', { ok: false, error: err.message });
    } finally {
      btn.disabled = false;
    }
  });

  const setupWebhook = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await api('/webhook/setup', { method: 'POST', body: {} });
      showResult('Recriar webhook', res);
      await refreshInstance();
    } catch (err) {
      showResult('Recriar webhook', { ok: false, error: err.message });
    } finally {
      btn.disabled = false;
    }
  };
  $('#btn-webhook-setup').addEventListener('click', setupWebhook);
  $('#btn-webhook-setup-2').addEventListener('click', setupWebhook);

  $('#btn-refresh-status').addEventListener('click', async () => {
    await Promise.all([refreshQr(), refreshInstance()]);
  });

  $('#btn-groups-fetch').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await action('groupFetchAll', { query: { getParticipants: 'false' } });
      showResult('Buscar grupos', res);
      if (res.ok) fillGroups(res.data);
    } catch (err) {
      showResult('Buscar grupos', { ok: false, error: err.message });
    } finally {
      btn.disabled = false;
    }
  });

  $('#console-clear').addEventListener('click', () => {
    $('#console-body').textContent = 'Nenhuma chamada ainda. Os resultados aparecem aqui.';
    $('#console-body').className = '';
    $('#console-title').textContent = '—';
  });

  $('#console-toggle').addEventListener('click', () => {
    const box = $('#console');
    box.classList.toggle('minimized');
    $('#console-toggle').textContent = box.classList.contains('minimized') ? 'Expandir' : 'Minimizar';
  });

  refreshQr();
  if (state.key) {
    refreshInstance();
    startPolling();
  } else {
    openLogin('');
  }
});
