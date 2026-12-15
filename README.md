# USV Campus Frontend

Frontend-ul aplicației pentru facilitățile sportive USV, cu rezervări, disponibilitate, listă de așteptare și pagină administrativă mockată.

## Tehnologii folosite

- React 19
- Vite
- TypeScript
- React Router
- Tailwind CSS
- Mock API local pentru dezvoltare fără backend

## Cerințe locale

- Node.js 18+
- npm


## Endpoint-uri principale

Fluxul de rezervare este construit pe următoarele endpoint-uri:

- `GET /users/me/quota`
- `GET /facilities`
- `GET /facilities/:id/availability?date=YYYY-MM-DD`
- `POST /bookings`
- `GET /bookings/:id`


## Docker (KAN-89)

Imaginea frontend-ului se construiește din `Dockerfile`: aplicația este compilată cu Node
(`npm run build`), iar fișierele rezultate sunt servite de nginx (`nginx.conf`, cu rutele
React Router redirecționate spre `index.html`).

Tot proiectul (frontend, backend, PostgreSQL, Mailpit) pornește din folderul de **backend**:

```
docker compose up --build
```

Frontend-ul este apoi la http://localhost:5173. Detalii în README-ul backend-ului, secțiunea
„Docker Compose (KAN-89)”.

Variabilele `VITE_API_BASE_URL` și `VITE_USE_MOCK_API` se dau la construirea imaginii (Vite le pune
în cod); în compose, `VITE_USE_MOCK_API` este `true` până când autentificarea este legată de backend.
