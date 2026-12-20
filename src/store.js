// Persistência no Supabase (tabela public.whatsapp_qr, definida em supabase/schema.sql)

import { createClient } from '@supabase/supabase-js';

const TABLE = 'whatsapp_qr';
let client = null;

function getClient() {
  if (client) return client;
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    throw new Error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios no servidor');
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

// Salva um QR novo. Um registro por instância (upsert).
export async function saveQr({ instance, qrImage, qrCode, pairingCode }) {
  const row = {
    instance_name: instance,
    status: 'waiting_qr',
    qr_image: qrImage ?? null,
    qr_code: qrCode ?? null,
    pairing_code: pairingCode ?? null,
    updated_at: new Date().toISOString(),
  };
  const { error } = await getClient().from(TABLE).upsert(row, { onConflict: 'instance_name' });
  if (error) throw new Error(`Supabase (saveQr): ${error.message}`);
  return row;
}

// Atualiza o status da conexão. Quando conecta ("open"), limpa o QR salvo.
export async function saveStatus({ instance, status }) {
  const row = {
    instance_name: instance,
    status,
    updated_at: new Date().toISOString(),
  };
  if (status === 'open') {
    row.qr_image = null;
    row.qr_code = null;
    row.pairing_code = null;
  }
  const { error } = await getClient().from(TABLE).upsert(row, { onConflict: 'instance_name' });
  if (error) throw new Error(`Supabase (saveStatus): ${error.message}`);
  return row;
}

export async function getQr(instance) {
  const { data, error } = await getClient()
    .from(TABLE)
    .select('*')
    .eq('instance_name', instance)
    .maybeSingle();
  if (error) throw new Error(`Supabase (getQr): ${error.message}`);
  return data;
}
