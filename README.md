# USV Sport – Frontend

Aplicația web pentru rezervarea facilităților sportive ale USV (teren de fotbal, sală fitness,
bazin, sală de sport). Utilizatorii văd disponibilitatea, rezervă și plătesc intervale, intră pe
lista de așteptare, primesc notificări și trimit sesizări; administratorul gestionează orarul,
facilitățile, rezervările, plățile și utilizatorii.

Backend-ul (FastAPI + PostgreSQL) este în proiectul separat **Backend**.

## Tehnologii folosite

| Zonă | Ce folosim |
|---|---|
| Interfață | React 19, TypeScript |
| Construire și server de dezvoltare | Vite 8 |
| Rutare | React Router 7 |
| Stil | Tailwind CSS 4 |
| Teste unitare | Vitest, Testing Library |
| Teste end-to-end | Cypress |
| Verificarea codului | oxlint |
| Rulare în producție / Docker | nginx (imaginea din `Dockerfile`) |

## Cerințe

- **Node.js 22 LTS** (minimum 20.19; Vite 8 nu pornește pe versiuni mai vechi). Verificare: `node -v`.
- **npm** (vine cu Node.js). Verificare: `npm -v`.
- Pentru varianta cu backend real: proiectul **Backend** pornit (local sau cu Docker).
- Pentru varianta Docker: [Docker Desktop](https://www.docker.com/products/docker-desktop/), pornit.

## Două moduri de lucru

Aplicația poate rula în două moduri, alese din variabilele de mediu:

| Mod | Când îl folosești | Ce se întâmplă |
|---|---|---|
| **Mock** (date de test) | lucrezi doar la interfață, fără backend | toate cererile primesc răspuns din `src/mock/`, în browser; nimic nu se salvează pe server |
| **Backend real** | vrei aplicația completă | cererile merg la API-ul backend-ului (`/v1/...`), cu baza de date reală |

Modul mock este activ când `VITE_API_BASE_URL` lipsește **sau** `VITE_USE_MOCK_API=true`.

## Varianta A: local (fără Docker)

Toate comenzile de mai jos se rulează într-un terminal deschis **în folderul acestui proiect**
(unde este `package.json`), de exemplu terminalul din VS Code / WebStorm.

### 1. Instalarea pachetelor

```bash
npm install
```

Se rulează o singură dată și apoi după fiecare `git pull` în care s-a schimbat `package.json`.

### 2. Configurarea (`.env`)

Copiază fișierul de exemplu:

```bash
copy .env.example .env        # Windows (cmd / PowerShell)
cp .env.example .env          # macOS / Linux
```

Apoi completează `.env` după modul dorit.

**Cu backend-ul real** (rulat local, pe portul 8000):

```bash
VITE_API_BASE_URL=http://localhost:8000/v1
VITE_USE_MOCK_API=false
```

> Atenție la `/v1` la final: toate rutele backend-ului sunt sub `/v1`. Fără el, autentificarea
> răspunde „Cererea nu a reușit. Încearcă din nou.”

**Doar cu date de test (mock):**

```bash
VITE_USE_MOCK_API=true
```

Fișierul `.env` nu se urcă pe Git (este în `.gitignore`). Vite citește `.env` **doar la pornire**:
după orice modificare, oprește serverul (Ctrl+C) și pornește-l din nou.

### 3. Pornirea backend-ului (doar pentru modul cu backend real)

Pornește backend-ul după README-ul proiectului **Backend** (Varianta B: local). Verificare:
<http://localhost:8000/docs> trebuie să se deschidă.

Backend-ul acceptă implicit cereri doar de la `http://localhost:5173` (CORS). Deschide deci
aplicația exact la această adresă, nu la `127.0.0.1:5173` sau pe alt port.

### 4. Pornirea frontend-ului

```bash
npm run dev
```

Aplicația este la <http://localhost:5173>. Modificările din cod apar imediat în browser.

### 5. Conturi pentru autentificare

**În modul mock:**

| Rol | Cum intri |
|---|---|
| Student | „Continuă cu contul USV” → `andrei.munteanu@student.usv.ro`, parola `demo1234` |
| Cont USV nou | „Continuă cu contul USV” → „Creează unul”, cu o adresă `@student.usv.ro` sau `@usm.ro` (se păstrează în browser) |
| Public extern | „Intră sau creează un cont extern” → „Creează unul”, apoi linkul „Deschide verificarea demonstrativă” |
| Administrator | nu are formular în mock: în browser, F12 → Console, rulează `localStorage.setItem("authToken", "mock-token-admin")` și reîncarcă pagina |

Datele de test (rezervări, plăți, notificări) se resetează la reîncărcarea paginii.

**Cu backend-ul real:**

| Rol | Cum intri |
|---|---|
| Student / cadru didactic | „Continuă cu contul USV” → „Creează unul”, cu o adresă `@student.usv.ro` (student) sau `@usm.ro` (cadru didactic) |
| Public extern | „Intră sau creează un cont extern” → „Creează unul”; linkul de verificare vine pe e-mail (în dezvoltare: Mailpit, <http://localhost:8025>) |
| Administrator | contul `admin@usm.ro`, cu parola setată din backend: `python -m app.cli seteaza-parola admin@usm.ro` (nu se poate crea din aplicație) |

După 5 parole greșite la rând, contul se blochează 15 minute.

## Varianta B: Docker

### Tot proiectul (recomandat)

Frontend-ul, backend-ul, PostgreSQL și Mailpit pornesc împreună din folderul proiectului
**Backend** (unde este `docker-compose.yml`). Structura de foldere așteptată:

```
Proiect/
├── Backend/Backend/      ← docker-compose.yml
└── Frontend/Frontend/    ← acest proiect
```

(Pentru altă structură, setează `FRONTEND_DIR` în `.env`-ul backend-ului.)

1. În `.env`-ul **backend-ului** completează `JWT_SECRET` și, ca frontend-ul să folosească backend-ul
   real (nu datele de test):

   ```bash
   FRONTEND_USE_MOCK_API=false
   ```

2. Într-un terminal deschis în folderul **Backend**:

   ```bash
   docker compose up --build
   ```

3. Adrese:

   | Serviciu | Adresă |
   |---|---|
   | Frontend | <http://localhost:5173> |
   | API (Swagger) | <http://localhost:8000/docs> |
   | E-mailuri (Mailpit) | <http://localhost:8025> |

4. Parola administratorului se setează în containerul backend-ului (baza din Docker este separată
   de cea din pgAdmin):

   ```bash
   docker compose exec backend python -m app.cli seteaza-parola admin@usm.ro
   ```

Oprire: Ctrl+C sau `docker compose down`. `docker compose down -v` șterge și baza de date din Docker.

> Adresa backend-ului și modul mock se fixează **la construirea imaginii** (Vite le pune în cod).
> După orice schimbare în `.env` sau în cod, rulează din nou `docker compose up --build`.
> Adresa trimisă frontend-ului (`VITE_API_BASE_URL` în `docker-compose.yml`) trebuie să fie
> `http://localhost:8000/v1`.

### Doar imaginea frontend-ului

Imaginea se construiește din `Dockerfile`: aplicația este compilată cu Node (`npm run build`), iar
fișierele rezultate sunt servite de nginx (`nginx.conf`, cu rutele React Router redirecționate spre
`index.html` și antete de securitate de bază).

```bash
docker build -t usv-sport-frontend --build-arg VITE_API_BASE_URL=http://localhost:8000/v1 --build-arg VITE_USE_MOCK_API=false .
docker run --rm -p 5173:80 usv-sport-frontend
```

Aplicația este la <http://localhost:5173> (backend-ul trebuie pornit separat).

## Comenzi

| Comandă | Ce face |
|---|---|
| `npm run dev` | serverul de dezvoltare, pe <http://localhost:5173> |
| `npm run dev:e2e` | serverul pentru testele Cypress, pe <http://localhost:5174>, mereu cu date de test |
| `npm run build` | verifică tipurile (TypeScript) și construiește aplicația în `dist/` |
| `npm run preview` | servește local aplicația construită din `dist/` |
| `npm run lint` | verifică codul cu oxlint |
| `npm test` | rulează testele unitare (Vitest) o dată |
| `npm run test:watch` | testele unitare, reluate la fiecare modificare |
| `npm run cy:open` | deschide Cypress (alegi testele din interfață) |
| `npm run cy:run` | rulează toate testele Cypress, cu fereastra browserului vizibilă |

## Teste

### Teste unitare (Vitest)

```bash
npm test
```

Fișierele de test sunt lângă componente (`src/**/*.test.tsx`).

### Teste end-to-end (Cypress)

Testele rulează pe aplicația în modul mock, deci nu au nevoie de backend și dau aceleași rezultate
la fiecare rulare. Sunt încetinite intenționat (pauză între pași, text scris literă cu literă), ca să
poată fi urmărite pe ecran.

1. Într-un terminal pornește aplicația pentru teste (portul 5174, separat de `npm run dev`):

   ```bash
   npm run dev:e2e
   ```

2. În alt terminal:

   ```bash
   npm run cy:open      # alegi E2E, un browser și apoi fișierul de test
   # sau
   npm run cy:run       # rulează toate testele
   ```

Structura:

| Folder | Conținut |
|---|---|
| `cypress/e2e/` | testele, câte un fișier pe funcționalitate (autentificare, rezervare, plăți etc.) |
| `cypress/seturi-de-date/` | seturile de date ale testelor (date corecte și greșite) |
| `cypress/support/` | încetinirea pașilor și comenzile comune (ex. `cy.deschideCaStudent`) |

Viteza se schimbă în `cypress/support/e2e.ts` (`slowCypressDown(700)`: milisecunde între pași;
`false` = viteză normală) și în `cypress.config.ts` (`keystrokeDelay`: pauza dintre taste).

## Structura proiectului

```
src/
├── admin/        zona de administrare (pagini, componente, apeluri API)
├── api/          apelurile către backend (client.ts: adresa, tokenul, modul mock)
├── assets/       imagini
├── components/   componentele comune (layout, rezervare, notificări, evaluări, sesizări)
├── context/      starea comună (autentificare, rezervări)
├── hooks/        hook-uri reutilizabile
├── mock/         datele și răspunsurile modului mock
├── pages/        paginile utilizatorului
├── test/         configurarea testelor unitare
├── types/        tipuri TypeScript comune
└── utils/        funcții ajutătoare (date, carduri, texte)
```

Contractul API (Swagger) folosit de frontend este în `src/campus_sports_api.json`.

## Probleme frecvente

| Problemă | Cauză și rezolvare |
|---|---|
| „Cererea nu a reușit. Încearcă din nou.” la autentificare | `VITE_API_BASE_URL` fără `/v1`, backend-ul nu rulează sau contul e blocat temporar. Verifică `.env`, repornește `npm run dev` și vezi în consola backend-ului codul cererii `POST /v1/auth/login` |
| „E-mailul sau parola nu este corectă.” | date greșite; administratorul are parola setată doar din backend (`seteaza-parola`) |
| Eroare CORS în consola browserului (F12) | aplicația nu este deschisă la `http://localhost:5173`; altă adresă trebuie adăugată în `CORS_ORIGINS` în backend |
| Modificarea din `.env` nu are efect | Vite citește `.env` doar la pornire: oprește și repornește `npm run dev` (cu Docker: `docker compose up --build`) |
| Aplicația arată date de test deși backend-ul rulează | `VITE_USE_MOCK_API=true` sau `VITE_API_BASE_URL` lipsește din `.env`; cu Docker, `FRONTEND_USE_MOCK_API` lipsește din `.env`-ul backend-ului |
| `npm run dev` dă eroare de versiune Node | instalează Node.js 22 LTS |
| `npm run dev:e2e`: portul 5174 este ocupat | o altă instanță rulează deja; închide-o sau folosește-o pe cea pornită |
| Cypress nu se deschide după `npm install` | rulează `npx cypress install` (descarcă aplicația Cypress) |
