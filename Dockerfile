# Scholar's Almanac — production image
FROM node:20-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY db ./db
COPY server ./server
COPY public ./public

EXPOSE 3000
CMD ["node", "server/index.js"]
