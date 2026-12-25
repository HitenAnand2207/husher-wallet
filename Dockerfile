FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
COPY src ./src
COPY client ./client
COPY public ./public
RUN npm run build
USER node
EXPOSE 3000
CMD ["node", "src/server.ts"]
