# watch365 data job (jobs/publish-data.mjs). Built ON k3s-arm (arm64) by build.sh:
#   git archive → ssh → sudo podman build → sudo podman save | sudo k3s ctr images import
# Only what the job imports goes in: src/, jobs/, web/dailyData.js and the production node_modules.
FROM docker.io/library/node:22-slim
ENV NODE_ENV=production NPM_CONFIG_UPDATE_NOTIFIER=false TZ=Asia/Taipei
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src/ ./src/
COPY jobs/ ./jobs/
COPY web/dailyData.js ./web/dailyData.js
# src/hfAdapter.js keeps downloaded parquet files under /app/cache (an emptyDir in the pod; root fs is read-only).
RUN mkdir -p /app/cache && chown 1000:1000 /app/cache
USER 1000
ENTRYPOINT ["node", "jobs/publish-data.mjs"]
