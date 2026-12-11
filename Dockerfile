# Etapa 1: base común. Copiar solo los manifiestos aprovecha la caché de capas.
FROM node:24-trixie-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./

# Etapa 2: pruebas unitarias dentro del contenedor (no llega a producción).
FROM base AS test
RUN npm ci && chown node:node /app
COPY app.js index.js metrics.js logger.js app.test.js ./
USER node
CMD ["npm", "run", "test:ci"]

# Etapa 3: solo dependencias de producción.
FROM base AS deps
RUN npm ci --omit=dev

# Etapa 4: imagen final "distroless". Solo trae Node.js y sus librerías:
# no tiene shell, gestor de paquetes ni npm, así que hay menos que atacar.
FROM gcr.io/distroless/nodejs24-debian13:nonroot AS production

ENV NODE_ENV=production
ENV PORT=3000
ENV SERVICE_NAME=microservicio-evaluacion

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --chown=1000:1000 package.json app.js index.js metrics.js logger.js ./

# Trazabilidad: el commit queda en la imagen, en sus etiquetas y en /api/version.
ARG GIT_SHA=local
ENV GIT_SHA=${GIT_SHA}
LABEL org.opencontainers.image.title="microservicio-evaluacion" \
      org.opencontainers.image.description="Microservicio Express del curso DOY0101" \
      org.opencontainers.image.source="https://github.com/shovelisco1/devoops-007-olds-evaluacion" \
      org.opencontainers.image.revision="${GIT_SHA}"

# Ejecuta como usuario sin privilegios de administrador.
USER 1000:1000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "require('http').get('http://127.0.0.1:3000/api/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"]

ENTRYPOINT ["/nodejs/bin/node"]
CMD ["index.js"]
