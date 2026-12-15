# Imaginea frontend-ului (KAN-89). Construită de docker-compose.yml din
# proiectul de backend; manual:  docker build -t usv-sport-frontend .
#
# Etapa 1: construiește aplicația (npm run build) cu Node.
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Adresa backend-ului și modul mock se fixează la construire (Vite le pune în cod).
ARG VITE_API_BASE_URL=http://localhost:8000
ARG VITE_USE_MOCK_API=true
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_USE_MOCK_API=$VITE_USE_MOCK_API
RUN npm run build

# Etapa 2: doar fișierele construite, servite de nginx (fără Node și surse).
FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
