# Last Call server (API + jobs). Build context is the REPO ROOT, because the image bakes in
# contracts/abi/*.json and contracts/deployments/*.json next to server/:
#
#   docker build -f server/Dockerfile -t lastcall-api .
#
# scripts/deploy-vps.sh stages a clean context (only the files below, never .env files) and runs this.
# Secrets are not in the image: CENTAUR_API_KEY and OPENER/AGENT/PROPOSER_PRIVATE_KEY come from the
# environment at run time (see server/docker-entrypoint.sh).

FROM node:22-slim AS build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/server/dist ./dist
COPY contracts/abi /app/contracts/abi
COPY contracts/deployments /app/contracts/deployments
COPY server/data/replay.json /app/seed/replay.json
COPY server/docker-entrypoint.sh /usr/local/bin/lastcall-entrypoint
RUN chmod 755 /usr/local/bin/lastcall-entrypoint \
 && mkdir -p /app/server/data /run/lastcall \
 && chown node:node /app/server/data /run/lastcall \
 && chmod 700 /run/lastcall

# Mount a named volume here: markets/, estimates/, answers/, state/ must survive restarts.
ENV PORT=8787 DATA_DIR=/app/server/data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["lastcall-entrypoint"]
