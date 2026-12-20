// Cliente HTTP da Evolution API v2 (https://github.com/evolution-foundation/evolution-api)

export const WEBHOOK_EVENTS = ['QRCODE_UPDATED', 'CONNECTION_UPDATE'];

export class EvolutionError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'EvolutionError';
    this.status = status;
    this.data = data;
  }
}

function apiUrl() {
  const url = (process.env.EVOLUTION_API_URL || '').trim().replace(/\/+$/, '');
  if (!url) throw new Error('EVOLUTION_API_URL não configurado no servidor');
  return url;
}

function apiKey() {
  const key = (process.env.EVOLUTION_API_KEY || '').trim();
  if (!key) throw new Error('EVOLUTION_API_KEY não configurado no servidor');
  return key;
}

export function instanceName() {
  return (process.env.EVOLUTION_INSTANCE || 'whatsapp').trim() || 'whatsapp';
}

// Requisição genérica (usada pelo cliente e pelo painel de testes).
export async function evoRequest(path, { method = 'GET', body } = {}) {
  const res = await fetch(apiUrl() + path, {
    method,
    headers: {
      apikey: apiKey(),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // A resposta não era JSON; mantém o texto.
  }
  return { ok: res.ok, status: res.status, data };
}

// Configuração do webhook que será registrada na Evolution API.
export function webhookConfig() {
  const publicUrl = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!publicUrl) {
    throw new Error('PUBLIC_URL não configurado (no Render, RENDER_EXTERNAL_URL é definido automaticamente)');
  }

  const headers = {};
  const secret = (process.env.WEBHOOK_SECRET || '').trim();
  if (secret) headers['x-webhook-token'] = secret;

  return {
    enabled: true,
    url: `${publicUrl}/webhook`,
    webhookByEvents: false,
    webhookBase64: true,
    events: WEBHOOK_EVENTS,
    headers,
  };
}

export async function findInstance(name) {
  const r = await evoRequest(`/instance/fetchInstances?instanceName=${encodeURIComponent(name)}`);
  if (!r.ok) return null;
  const list = Array.isArray(r.data) ? r.data : r.data ? [r.data] : [];
  return (
    list.find((item) => {
      const itemName = item?.name ?? item?.instance?.instanceName ?? item?.instanceName;
      return itemName === name;
    }) ?? null
  );
}

export function instanceState(info) {
  if (!info) return null;
  return info.connectionStatus ?? info.instance?.state ?? info.state ?? info.status ?? null;
}

// Cria a instância se ela ainda não existir, já com o webhook configurado.
export async function ensureInstance(name) {
  const existing = await findInstance(name);
  if (existing) return { created: false, info: existing };

  const cfg = webhookConfig();
  const r = await evoRequest('/instance/create', {
    method: 'POST',
    body: {
      instanceName: name,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: true,
      webhook: {
        url: cfg.url,
        byEvents: cfg.webhookByEvents,
        base64: true,
        events: cfg.events,
        headers: cfg.headers,
      },
    },
  });

  if (!r.ok) {
    throw new EvolutionError(`Falha ao criar a instância "${name}" (${r.status})`, r.status, r.data);
  }
  return { created: true, info: r.data };
}

// Registra (ou atualiza) o webhook da instância.
export async function setWebhook(name) {
  const cfg = webhookConfig();
  const path = `/webhook/set/${encodeURIComponent(name)}`;

  // A Evolution API v2 espera o corpo dentro de { webhook: {...} }.
  let r = await evoRequest(path, { method: 'POST', body: { webhook: cfg } });

  // Algumas versões aceitam os campos na raiz do corpo. Tenta como alternativa.
  if (!r.ok) {
    const flat = await evoRequest(path, { method: 'POST', body: cfg });
    if (flat.ok) return flat;
  }

  if (!r.ok) {
    throw new EvolutionError(`Falha ao configurar o webhook (${r.status})`, r.status, r.data);
  }
  return r;
}

// Pede o QR code (ou o estado atual) da instância.
export async function connectInstance(name) {
  return evoRequest(`/instance/connect/${encodeURIComponent(name)}`);
}
