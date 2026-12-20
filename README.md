# Evolution QR Bridge

Serviço que liga a **Evolution API** ao **Supabase** e ao seu site:

1. Cria a instância do WhatsApp na Evolution API (se não existir).
2. Cria o webhook `/webhook` na instância (eventos `QRCODE_UPDATED` e `CONNECTION_UPDATE`).
3. Recebe o QR code, salva no Supabase e mostra para o seu outro site.
4. Quando o WhatsApp conecta, limpa o QR e marca `status = open`.

## Painel web (front de testes)

Abra `https://SEU-SERVICO.onrender.com/` no navegador e entre com a `ADMIN_KEY`.
O painel tem abas para testar:

- **Conexão e QR**: status, QR ao vivo, conectar, reiniciar, desconectar.
- **Texto e mídia**: texto, imagem, vídeo, documento, áudio, sticker, vídeo redondo (PTV).
- **Botões e lista**: botões (resposta, link, ligar, copiar, PIX) com foto no topo, lista interativa, carrossel, enquete.
- **Extras**: localização, contato (vCard), reação em mensagem.
- **Grupos**: criar, listar, informações, participantes, convite, assunto, descrição, sair.
- **Chat e perfil**: verificar números, presença (digitando...), marcar como lida, bloquear, perfil, foto, nome, recado, contatos, conversas.
- **Instância e webhook**: listar instâncias, estado da conexão, ver e recriar webhook, reiniciar.

Os resultados de cada chamada aparecem no quadro "Resultado" no rodapé (status HTTP da Evolution API + JSON).
O painel usa a `ADMIN_KEY` no navegador; a API key da Evolution nunca vai para o navegador.

## Rotas

| Rota | Quem usa | O que faz |
| --- | --- | --- |
| `GET /` | Você | Painel web de testes |
| `GET /health` | Render / ping | Diz que o serviço está de pé |
| `GET /qr?instance=whatsapp` | Seu outro site | Devolve o QR atual em JSON |
| `GET /qr/image?instance=whatsapp` | Seu outro site | Devolve o QR como imagem PNG (use em `<img src>`) |
| `POST /connect` | Painel / você (`x-admin-key`) | Cria instância, cria webhook e gera o QR |
| `POST /webhook/setup` | Painel / você (`x-admin-key`) | Só (re)cria o webhook da instância |
| `POST /webhook` | Evolution API | Recebe os eventos e grava no Supabase |
| `GET /api/instance` | Painel (`x-admin-key`) | Estado da instância e webhook |
| `POST /api/action/:name` | Painel (`x-admin-key`) | Chama uma ação permitida na Evolution API |

## Passo 1 — Supabase

1. Crie um projeto em <https://supabase.com>.
2. Abra **SQL Editor** e rode o conteúdo de `supabase/schema.sql`.
3. Em **Project Settings > API**, copie:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (chave secreta, só para o servidor)

A tabela `whatsapp_qr` fica com leitura pública (chave `anon`) e escrita só pelo servidor.

## Passo 2 — Evolution API

A pasta `evolution/` tem um `Dockerfile` que sobe a Evolution API 2.3.8 (última versão sem licença) com uma correção: botões, listas e carrossel são enviados no formato novo que o WhatsApp aceita (o formato antigo com `viewOnceMessage` é descartado). A correção é o `evolution/buttons.patch`, um backport da 2.4 (a 2.4 exige licença paga e bloqueia a API sem ela). O carrossel usa a rota `POST /message/sendCarousel/:instance`.

Para hospedar no Render: crie um Web Service do tipo Docker apontando para este repositório, com Dockerfile `evolution/Dockerfile` e contexto `.`. Use as mesmas variáveis da Evolution (banco Postgres, `AUTHENTICATION_API_KEY`, `SERVER_URL`).

Copie a URL (`EVOLUTION_API_URL`) e a API key global (`EVOLUTION_API_KEY`, a variável `AUTHENTICATION_API_KEY` da Evolution).

## Passo 3 — Render (um clique)

1. Suba este projeto para um repositório no GitHub.
2. No Render: **New > Blueprint** e escolha o repositório. O arquivo `render.yaml` já está pronto.
3. Preencha as variáveis pedidas:
   - `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_KEY` (invente uma chave longa)
   - `WEBHOOK_SECRET` (invente outra chave longa)
4. Clique em **Apply**. O `RENDER_EXTERNAL_URL` é definido sozinho e usado para montar a URL do webhook.

O plano gratuito do Render dorme depois de ~15 minutos sem acesso. Para ficar sempre ligado, crie um monitor gratuito no [cron-job.org](https://cron-job.org) ou no [UptimeRobot](https://uptimerobot.com) que chame `https://SEU-SERVICO.onrender.com/health` a cada 5 minutos. Se usar domínio próprio, defina também `PUBLIC_URL` e rode `POST /webhook/setup` de novo.

## Passo 4 — Criar o webhook e o primeiro QR

```bash
curl -X POST https://SEU-SERVICO.onrender.com/connect \
  -H "x-admin-key: SUA_ADMIN_KEY"
```

Isso cria a instância `whatsapp`, registra o webhook `https://SEU-SERVICO.onrender.com/webhook` e salva o primeiro QR no Supabase. O QR também chega pelo webhook `QRCODE_UPDATED` a cada renovação (~40 s).

## Passo 5 — Mostrar o QR no seu outro site

Opção A — pelo endpoint (sem chave):

```html
<img id="qr" alt="QR do WhatsApp" />
<script>
  const APP = 'https://SEU-SERVICO.onrender.com';
  async function atualizar() {
    const r = await fetch(`${APP}/qr?instance=whatsapp`);
    const d = await r.json();
    const img = document.getElementById('qr');
    if (d.connected) {
      img.removeAttribute('src');
      img.style.display = 'none'; // conectado, não precisa mais do QR
    } else if (d.qrImage) {
      img.src = d.qrImage;        // data URL pronta para <img>
      img.style.display = 'block';
    }
  }
  atualizar();
  setInterval(atualizar, 5000);
</script>
```

Ou use direto `<img src="https://SEU-SERVICO.onrender.com/qr/image?instance=whatsapp">` e recarregue a cada 5 s.

Opção B — lendo direto do Supabase com a chave `anon`:

```js
const { data } = await supabase
  .from('whatsapp_qr')
  .select('status, qr_image, updated_at')
  .eq('instance_name', 'whatsapp')
  .single();
// data.status === 'open' -> conectado; senão data.qr_image tem o QR.
```

Valores de `status`: `waiting_qr`, `connecting`, `open` (conectado), `close` (desconectado).

## Testar localmente

```bash
cp .env.example .env   # preencha os valores
npm install
npm start
```

Observações:

- `PUBLIC_URL` precisa ser público para a Evolution API entregar o webhook (use um túnel, ex.: `cloudflared`, para testar local).
- Se mudar `WEBHOOK_SECRET`, rode `POST /webhook/setup` para reenviar o header novo para a Evolution API.
- Nunca exponha `SUPABASE_SERVICE_ROLE_KEY` nem `ADMIN_KEY` no site.
