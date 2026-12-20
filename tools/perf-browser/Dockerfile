# Independent browser driver image, never copied into the EnvShelf runtime.
FROM node:24.24.0-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /opt/envshelf-perf
COPY package.json package-lock.json ./
RUN npm install --global npm@11.21.3 \
    && npm ci --omit=dev \
    && ./node_modules/.bin/playwright-core install --with-deps chromium \
    && chmod -R a+rX /ms-playwright \
    && rm -rf /var/lib/apt/lists/* /root/.npm
COPY src/ ./src/
ENV HOME=/tmp
USER node
ENTRYPOINT ["node", "src/deployment-cli.mjs"]
CMD ["--help"]
