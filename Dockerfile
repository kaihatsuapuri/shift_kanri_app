# シフト管理アプリの Docker イメージ
# 1段目：画面をビルド / 2段目：実行に必要なものだけ（外部ライブラリなし）

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DB_FILE=/app/data/shift.db
# サーバーは Node.js の標準機能だけで動くので node_modules は不要
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY scripts ./scripts
COPY package.json ./
RUN mkdir -p /app/data && chown -R node:node /app/data
# 起動時に data フォルダの持ち主を直してから一般ユーザー（node）で動かす
ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
VOLUME ["/app/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+(process.env.BASE_PATH||'')+'/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
