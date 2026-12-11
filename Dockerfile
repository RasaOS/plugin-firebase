# The Firebase plugin sidecar (Mode 0). One public build, nothing outside this repo:
#
#   docker build -t rasa-firebase-bridge .
#
# The bus contract is the pinned copy in vendor/bus-contract/; nothing is fetched except npm packages at build time.
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund --ignore-scripts
COPY src ./src
COPY vendor ./vendor
COPY database.rules.json firebase.json ./
USER node
CMD ["node", "src/main.js"]
