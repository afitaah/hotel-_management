FROM node:22-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
# Defaults keep production builds free of demo email shortcuts.
# Never bake credentials into the frontend bundle.
ARG VITE_ENABLE_DEMO_LOGIN=false
ENV VITE_ENABLE_DEMO_LOGIN=$VITE_ENABLE_DEMO_LOGIN
RUN npm run build
FROM nginx:alpine
RUN sed -i 's/server_tokens on;/server_tokens off;/' /etc/nginx/nginx.conf || true
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
