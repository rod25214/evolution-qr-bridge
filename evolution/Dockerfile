# Evolution API 2.3.8 (última versão sem exigir licença) com correção de botões/listas:
# envia native flow interativo com o nó "biz" (o formato antigo com viewOnceMessage é descartado pelo WhatsApp).
FROM node:24-alpine AS builder

RUN apk update && apk add --no-cache git ffmpeg wget curl bash openssl patch

WORKDIR /evolution

# Código-fonte oficial da tag 2.3.8
RUN curl -fsSL https://codeload.github.com/EvolutionAPI/evolution-api/tar.gz/refs/tags/2.3.8 | tar -xz --strip-components=1

# Correção dos botões (porta o formato novo da 2.4)
COPY evolution/buttons.patch /tmp/buttons.patch
RUN patch -p1 < /tmp/buttons.patch

RUN cp .env.example .env
RUN chmod +x ./Docker/scripts/* && ./Docker/scripts/generate_database.sh

RUN npm ci --silent
RUN npm run build

FROM node:24-alpine AS final

RUN apk update && apk add --no-cache tzdata ffmpeg bash openssl

ENV TZ=America/Sao_Paulo
ENV DOCKER_ENV=true
# Mantém o processo dentro da memória do plano grátis do Render (512 MB).
ENV NODE_OPTIONS=--max-old-space-size=380

WORKDIR /evolution

COPY --from=builder /evolution/package.json ./package.json
COPY --from=builder /evolution/package-lock.json ./package-lock.json
COPY --from=builder /evolution/node_modules ./node_modules
COPY --from=builder /evolution/dist ./dist
COPY --from=builder /evolution/prisma ./prisma
COPY --from=builder /evolution/manager ./manager
COPY --from=builder /evolution/public ./public
COPY --from=builder /evolution/.env ./.env
COPY --from=builder /evolution/Docker ./Docker
COPY --from=builder /evolution/runWithProvider.js ./runWithProvider.js
COPY --from=builder /evolution/tsup.config.ts ./tsup.config.ts

EXPOSE 8080

ENTRYPOINT ["/bin/bash", "-c", ". ./Docker/scripts/deploy_database.sh && npm run start:prod"]
