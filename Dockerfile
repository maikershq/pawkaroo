FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8787 \
    ZOO_DISCOVERY_DIR=/data/discoveries

WORKDIR /app

# Install the pinned Solana and Kamino runtime graph in a separately cached layer.
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY packages/core ./packages/core
COPY apps/proxy ./apps/proxy
COPY apps/web ./apps/web
COPY infra/android ./infra/android

RUN addgroup -S zoofolio \
    && adduser -S -G zoofolio -h /app zoofolio \
    && chmod -R a+rX /app/apps /app/packages /app/infra \
    && mkdir -p /data/discoveries \
    && chown -R zoofolio:zoofolio /data

USER zoofolio
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>{if(!r.ok) process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "apps/proxy/src/server.mjs"]
