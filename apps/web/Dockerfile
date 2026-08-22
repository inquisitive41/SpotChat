# Stage 1: Build React static bundle
FROM node:20-slim AS builder

WORKDIR /app

# Enable npm workspace dependencies fetching
COPY package*.json ./
COPY apps/web/package*.json apps/web/
COPY packages/config/package*.json packages/config/

RUN npm ci --include=dev

COPY . .

# Run build command for web workspace
RUN npm run build --workspace=apps/web

# Stage 2: Nginx high-performance static server
FROM nginx:1.25-alpine-slim

# Copy custom Nginx configuration
COPY <<EOF /etc/nginx/conf.d/default.conf
server {
    listen 80;
    server_name localhost;

    location / {
        root /usr/share/nginx/html;
        index index.html index.htm;
        try_files \$uri \$uri/ /index.html;
    }

    error_page 500 502 503 504 /50x.html;
    location = /50x.html {
        root /usr/share/nginx/html;
    }
}
EOF

# Copy static assets from build stage
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
