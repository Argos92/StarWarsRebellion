FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && mkdir -p /app/data /backups && chown -R node:node /app/data /backups && chmod 700 /app/data /backups
ENV NODE_ENV=production PORT=3000 DB_PATH=/app/data/rebellion.sqlite BACKUP_DIR=/backups
USER node
EXPOSE 3000
CMD ["npm","start"]
