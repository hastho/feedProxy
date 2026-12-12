# node:22 is the newest Node.js line with armhf (linux/arm/v7) images and binaries,
# Debian bookworm provides glibc 2.36 as required by sharp's prebuilt armhf binaries.
FROM node:22-bookworm-slim
LABEL org.opencontainers.image.title="feedProxy" \
      org.opencontainers.image.description="HTTP proxy that makes modern news sites, feeds and forums readable in the GEOS browser" \
      org.opencontainers.image.source="https://github.com/hastho/feedProxy" \
      org.opencontainers.image.licenses="ISC"
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json /app/
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY . .
USER node
EXPOSE 8080
CMD ["node", "App.js", "8080"]
