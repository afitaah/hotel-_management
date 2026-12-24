# Railway builds this at the repository root. The Windows launchers stay native.
FROM node:22-alpine AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src ./src
COPY frontend/public/branding/*.png ./public/branding/
RUN VITE_ENABLE_DEMO_LOGIN=false npm run build

FROM golang:1.25-alpine AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/internal ./internal
COPY backend/cmd/api ./cmd/api
COPY --from=ui /ui/dist ./cmd/api/web
RUN CGO_ENABLED=0 go build -tags hotelweb -trimpath -ldflags="-s -w" -o /hotelhub ./cmd/api

FROM alpine:3.23
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 hotelhub
COPY --from=build /hotelhub /usr/local/bin/hotelhub
ENV HMS_ENV=production
USER hotelhub
EXPOSE 8080
CMD ["/usr/local/bin/hotelhub"]
