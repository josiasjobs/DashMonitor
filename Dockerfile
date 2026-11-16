FROM node:22-alpine
WORKDIR /app
# ffmpeg: leitura das câmeras IP (RTSP)
RUN apk add --no-cache ffmpeg
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p uploads && chown -R node:node uploads
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
