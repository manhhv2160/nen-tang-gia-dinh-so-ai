# Build context là thư mục gốc của repo để image có cả shared/
FROM node:20-alpine
RUN apk add --no-cache postgresql16-client
WORKDIR /app
COPY shared ./shared
COPY gateway ./gateway
WORKDIR /app/gateway
RUN npm install --omit=dev
EXPOSE 8080
CMD ["node", "src/server.js"]
