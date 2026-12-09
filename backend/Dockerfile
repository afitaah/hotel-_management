FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN go mod tidy && CGO_ENABLED=0 go build -trimpath -o /hms ./cmd/api
FROM alpine:3.21
RUN adduser -D -u 10001 hms
COPY --from=build /hms /usr/local/bin/hms
USER hms
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/hms"]
