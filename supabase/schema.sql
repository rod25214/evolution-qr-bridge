-- Rode este arquivo no SQL Editor do Supabase (uma vez).

-- Um registro por instância do WhatsApp.
create table if not exists public.whatsapp_qr (
  instance_name text primary key,           -- nome da instância na Evolution API (ex.: "whatsapp")
  status text not null default 'disconnected', -- waiting_qr | connecting | open | close
  qr_image text,                             -- imagem do QR pronta para <img src> (data URL base64)
  qr_code text,                              -- texto do QR (string "2@...")
  pairing_code text,                         -- código de pareamento por telefone (opcional)
  updated_at timestamptz not null default now()
);

-- Segurança (RLS):
--  - qualquer site pode LER o QR com a chave anon (seu outro site);
--  - somente o servidor ESCREVE, usando a chave service_role (que ignora RLS).
alter table public.whatsapp_qr enable row level security;

drop policy if exists "whatsapp_qr_leitura_publica" on public.whatsapp_qr;
create policy "whatsapp_qr_leitura_publica"
  on public.whatsapp_qr
  for select
  to anon, authenticated
  using (true);
