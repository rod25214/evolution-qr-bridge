import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';

import { ACTIONS } from './actions.js';
import {
  EvolutionError,
  connectInstance,
  ensureInstance,
  evoRequest,
  findInstance,
  instanceName,
  instanceState,
  setWebhook,
  webhookConfig,
} from './evolution.js';
import { getQr, saveQr, saveStatus } from './store.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const app = express();
app.disable('x-powered-by');
// Limite alto porque fotos vão em base64 (botões e cartões de carrossel).
app.use(express.json({ limit: '20mb' }));

// CORS aberto: o seu outro site lê o QR por GET /qr ou GET /qr/image.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-admin-key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Endpoints de administração (/connect, /webhook/setup) exigem o header x-admin-key.
function requireAdmin(req, res, next) {
  const expected = (process.env.ADMIN_KEY || '').trim();
  if (!expected) {
    return res.status(500).json({ ok: false, error: 'ADMIN_KEY não configurado no servidor' });
  }
  const given = req.get('x-admin-key') || '';
  if (!given || !safeEqual(given, expected)) {
    return res.status(401).json({ ok: false, error: 'x-admin-key inválido' });
  }
  next();
}

function sendError(res, err) {
  if (err instanceof EvolutionError) {
    console.error('[erro]', err.message, JSON.stringify(err.data));
    return res.status(502).json({
      ok: false,
      error: err.message,
      evolutionStatus: err.status,
      evolution: err.data,
    });
  }
  console.error('[erro]', err);
  return res.status(500).json({ ok: false, error: err.message || 'erro interno' });
}

function targetInstance(req) {
  const fromQuery = typeof req.query.instance === 'string' ? req.query.instance.trim() : '';
  return fromQuery || instanceName();
}

function normalizeEvent(event) {
  return String(event || '')
    .trim()
    .toUpperCase()
    .replace(/[.\s-]+/g, '_');
}

function normalizeState(state) {
  const value = String(state ?? '').trim().toLowerCase();
  if (['open', 'connected'].includes(value)) return 'open';
  if (['close', 'closed', 'disconnected'].includes(value)) return 'close';
  if (value === 'connecting') return 'connecting';
  return value || null;
}

function toImageSrc(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v) return null;
  if (v.startsWith('data:')) return v;
  if (v.startsWith('http://') || v.startsWith('https://')) return v;
  return `data:image/png;base64,${v}`;
}

async function imageFromCode(code) {
  if (!code) return null;
  return QRCode.toDataURL(String(code), { width: 512, margin: 2, errorCorrectionLevel: 'M' });
}

// Extrai imagem/código do QR de payloads de webhook ou da resposta de /instance/connect.
function extractQr(data) {
  if (typeof data === 'string') {
    const image = toImageSrc(data);
    return { image, code: data.startsWith('data:') ? null : data, pairingCode: null };
  }
  const qr = data?.qrcode ?? data ?? {};
  const image = toImageSrc(
    qr.base64 ?? qr.image ?? qr.url ?? data?.base64 ?? data?.image ?? data?.url ?? null,
  );
  const code = qr.code ?? data?.code ?? null;
  const pairingCode = qr.pairingCode ?? data?.pairingCode ?? null;
  return { image, code, pairingCode };
}

function payloadInstance(body) {
  const i = body?.instance;
  if (typeof i === 'string' && i.trim()) return i.trim();
  if (typeof i?.instanceName === 'string' && i.instanceName.trim()) return i.instanceName.trim();
  return instanceName();
}

// Salva o QR vindo do webhook. Se o payload não trouxer imagem, gera a partir do código.
async function handleQrEvent(instance, data) {
  const { image, code, pairingCode } = extractQr(data);
  const finalImage = image || (await imageFromCode(code));
  if (!finalImage && !code) return false;
  await saveQr({ instance, qrImage: finalImage, qrCode: code, pairingCode });
  return true;
}

// Busca o QR diretamente na Evolution API (usado por /connect e como reserva no webhook).
async function pullQr(instance) {
  const r = await connectInstance(instance);
  if (!r.ok) {
    throw new EvolutionError(`Falha ao conectar a instância "${instance}" (${r.status})`, r.status, r.data);
  }

  const data = r.data ?? {};
  const { image, code, pairingCode } = extractQr(data);
  const finalImage = image || (await imageFromCode(code));

  if (finalImage || code) {
    await saveQr({ instance, qrImage: finalImage, qrCode: code, pairingCode });
    return { hasQr: true, pairingCode };
  }

  // Sem QR na resposta: provavelmente a instância já está conectada.
  const info = await findInstance(instance);
  const state = normalizeState(instanceState(info) ?? data.state);
  if (state) await saveStatus({ instance, status: state });
  return { hasQr: false, state };
}

// Painel web (front) e arquivos estáticos.
app.use(express.static(publicDir, { index: false }));
app.get(['/', '/painel'], (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.get('/api', (req, res) => {
  res.json({
    ok: true,
    service: 'evolution-qr-bridge',
    panel: 'GET /',
    endpoints: {
      health: 'GET /health',
      qr: 'GET /qr?instance=whatsapp',
      qrImage: 'GET /qr/image?instance=whatsapp',
      connect: 'POST /connect (header x-admin-key)',
      webhookSetup: 'POST /webhook/setup (header x-admin-key)',
      webhook: 'POST /webhook (recebe eventos da Evolution API)',
      instanceInfo: 'GET /api/instance (header x-admin-key)',
      action: 'POST /api/action/:name (header x-admin-key)',
    },
  });
});

app.get('/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// QR atual salvo no Supabase (para o seu outro site).
app.get('/qr', async (req, res) => {
  const instance = targetInstance(req);
  try {
    const row = await getQr(instance);
    res.setHeader('Cache-Control', 'no-store');
    if (!row) {
      return res.status(404).json({
        ok: false,
        instance,
        status: 'not_found',
        connected: false,
        qrImage: null,
      });
    }
    return res.json({
      ok: true,
      instance: row.instance_name,
      status: row.status,
      connected: row.status === 'open',
      qrImage: row.qr_image,
      qrCode: row.qr_code,
      pairingCode: row.pairing_code,
      updatedAt: row.updated_at,
    });
  } catch (err) {
    return sendError(res, err);
  }
});

// Imagem PNG do QR, para usar direto em <img src=".../qr/image">.
app.get('/qr/image', async (req, res) => {
  const instance = targetInstance(req);
  try {
    const row = await getQr(instance);
    const image = row?.qr_image;
    res.setHeader('Cache-Control', 'no-store');
    if (!image) {
      return res.status(404).json({ ok: false, error: 'Sem QR disponível para esta instância' });
    }
    if (!image.startsWith('data:')) {
      return res.redirect(image);
    }
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(image);
    if (!match) {
      return res.status(500).json({ ok: false, error: 'QR salvo em formato inválido' });
    }
    const mime = match[1] || 'image/png';
    const buffer = match[2]
      ? Buffer.from(match[3], 'base64')
      : Buffer.from(decodeURIComponent(match[3]));
    return res.type(mime).send(buffer);
  } catch (err) {
    return sendError(res, err);
  }
});

// Cria a instância (se preciso), registra o webhook e gera o QR.
app.post('/connect', requireAdmin, async (req, res) => {
  const instance = instanceName();
  try {
    const ensured = await ensureInstance(instance);
    await setWebhook(instance);
    const qr = await pullQr(instance);
    return res.json({
      ok: true,
      instance,
      instanceCreated: ensured.created,
      webhook: webhookConfig().url,
      webhookEvents: webhookConfig().events,
      qrSaved: qr.hasQr,
      status: qr.hasQr ? 'waiting_qr' : qr.state || 'unknown',
      pairingCode: qr.pairingCode ?? null,
    });
  } catch (err) {
    return sendError(res, err);
  }
});

// Só (re)configura o webhook da instância. Rode de novo depois de mudar PUBLIC_URL ou WEBHOOK_SECRET.
app.post('/webhook/setup', requireAdmin, async (req, res) => {
  const instance = instanceName();
  try {
    const ensured = await ensureInstance(instance);
    await setWebhook(instance);
    const cfg = webhookConfig();
    return res.json({
      ok: true,
      instance,
      instanceCreated: ensured.created,
      webhook: cfg.url,
      webhookEvents: cfg.events,
      authorized: Boolean(cfg.headers['x-webhook-token']),
    });
  } catch (err) {
    return sendError(res, err);
  }
});

// Webhook: a Evolution API envia QRCODE_UPDATED e CONNECTION_UPDATE para cá.
app.post('/webhook', async (req, res) => {
  const secret = (process.env.WEBHOOK_SECRET || '').trim();
  if (secret) {
    const token = req.get('x-webhook-token') || '';
    if (!token || !safeEqual(token, secret)) {
      return res.status(401).json({ ok: false, error: 'token do webhook inválido' });
    }
  }

  const body = req.body ?? {};
  const event = normalizeEvent(body.event ?? body.type);
  const instance = payloadInstance(body);

  // Responde rápido; a Evolution API não precisa esperar a gravação.
  res.json({ ok: true, event: event || null });

  try {
    if (event === 'QRCODE_UPDATED') {
      const saved = await handleQrEvent(instance, body.data);
      console.log(`[webhook] QRCODE_UPDATED instance=${instance} qrSalvo=${saved}`);
      if (!saved) await pullQr(instance);
    } else if (event === 'CONNECTION_UPDATE') {
      const state = normalizeState(body.data?.state ?? body.data?.instance?.state ?? body.data?.status);
      if (state) {
        await saveStatus({ instance, status: state });
        console.log(`[webhook] CONNECTION_UPDATE instance=${instance} status=${state}`);
      }
    } else {
      const ids = body.data?.keyIds ?? (body.data?.key?.id ? [body.data.key.id] : []);
      const st = body.data?.status ?? '';
      console.log(`[webhook] ${event || '(vazio)'} instance=${instance} status=${st} ids=${ids.join(',')}`);
    }
  } catch (err) {
    console.error(`[webhook] erro ao processar ${event}:`, err.message);
  }
});

// Informações da instância para o painel.
app.get('/api/instance', requireAdmin, async (req, res) => {
  const instance = instanceName();
  const out = { ok: true, instance, exists: false, state: null, info: null, webhook: null };
  try {
    const info = await findInstance(instance);
    out.exists = Boolean(info);
    out.state = normalizeState(instanceState(info));
    out.info = info;
    const wh = await evoRequest(`/webhook/find/${encodeURIComponent(instance)}`);
    if (wh.ok) out.webhook = wh.data;
  } catch (err) {
    out.ok = false;
    out.error = err.message;
  }
  return res.json(out);
});

// Repassa uma ação do painel para a Evolution API (somente ações da lista em actions.js).
app.post('/api/action/:name', requireAdmin, async (req, res) => {
  const action = ACTIONS[req.params.name];
  if (!action) {
    return res.status(404).json({ ok: false, error: `ação desconhecida: ${req.params.name}` });
  }

  const envelope = req.body && typeof req.body === 'object' ? req.body : {};
  const payload = envelope.body ?? {};
  const query = envelope.query ?? {};
  const instance = instanceName();

  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    qs.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const sendsBody = !['GET', 'DELETE', 'HEAD'].includes(action.method);

  try {
    let last = null;
    for (let i = 0; i < action.paths.length; i += 1) {
      const route = action.paths[i].replace(':instance', encodeURIComponent(instance));
      last = await evoRequest(route + suffix, {
        method: action.method,
        body: sendsBody ? payload : undefined,
      });
      // 404 pode ser "rota não existe nesta versão": tenta o próximo caminho.
      if (last.ok || last.status !== 404) break;
    }

    if (req.params.name === 'logout' && last.ok) {
      await saveStatus({ instance, status: 'close' }).catch((err) =>
        console.error('[logout] falha ao atualizar status no Supabase:', err.message),
      );
    }

    return res.json({ ok: last.ok, evolutionStatus: last.status, data: last.data });
  } catch (err) {
    console.error('[action]', req.params.name, err.message);
    return res.json({ ok: false, evolutionStatus: 0, error: err.message });
  }
});

app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'rota não encontrada' });
});

// Erros de JSON inválido e outros erros do Express.
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'JSON inválido na requisição' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'corpo da requisição muito grande' });
  }
  console.error('[erro]', err);
  return res.status(500).json({ ok: false, error: 'erro interno' });
});

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');

app.listen(port, host, () => {
  console.log(`evolution-qr-bridge ouvindo em http://${host}:${port}`);
  const missing = ['EVOLUTION_API_URL', 'EVOLUTION_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_KEY'].filter(
    (name) => !(process.env[name] || '').trim(),
  );
  if (missing.length) console.warn(`Variáveis ainda não configuradas: ${missing.join(', ')}`);
});
