# No build step: the image is Node, the physics engine and the source.
FROM node:26-alpine
# TRUST_PROXY=1: made to run behind one reverse proxy (Coolify's). Set it to 0 when the port is open to the internet.
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data TRUST_PROXY=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server ./server
COPY public ./public
# Polls and recorded races are files in /data: mount a persistent volume there to keep them across deployments.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "server/main.js"]
