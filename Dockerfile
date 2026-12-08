FROM node:22-slim

# Chromium (with its fonts) is used headlessly to read the CMA sites; the app drives it with puppeteer-core.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV BROWSER_PATH=/usr/bin/chromium \
    PUBLIC_MODE=1 \
    NODE_ENV=production

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .

EXPOSE 3000
CMD ["node", "server.mjs"]
