FROM node:20-slim

# Install OpenSSL needed for Prisma engine
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies
COPY server/package*.json ./
RUN npm install

# Generate Prisma client
COPY server/prisma ./prisma
RUN npx prisma generate

# Build TypeScript
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

ENV NODE_ENV=production
EXPOSE 4000

CMD ["npm", "start"]

