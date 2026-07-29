# Build stage
FROM golang:1.25-alpine AS builder
WORKDIR /app
COPY . .
# go mod tidy meresolusi dependency baru (lib/pq, excelize) & memperbarui go.sum saat build
RUN go mod tidy && go build -o main .

# Run stage
FROM alpine:latest
WORKDIR /root/
COPY --from=builder /app/main .
EXPOSE 8080
CMD ["./main"]