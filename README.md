# ENOL – Motor Claims

A liability triage tool for motor claims reported through Aviva's online ENOL journey
(Electronic Notification of Loss).

- **Claimants** sign in with Google, add their cars, report claims with photos and documents,
  view their reports, and withdraw claims that haven't been decided.
- **Liability Handlers** see every claim with a priority, an AI-suggested liability
  (fault / non-fault / split) and cause code, what the AI read from each attachment, and a
  workload overview. They review and decide each claim, and can ask **Jarvis**, the built-in
  assistant, questions by typing or speaking.

Nothing is final until a handler decides. Every important step is kept in an audit log.

## Tech

| Part | Built with |
|---|---|
| Backend | Python 3.11+, FastAPI, SQLModel, psycopg 3 |
| Frontend | React 19, TypeScript, Vite, React Router, TanStack Query |
| Database and sign-in | Supabase (Postgres, Google sign-in) |
| AI | Groq: answers and suggestions, photo reading, speech to text, text to speech |
| Hosting | Render (free plan), see `render.yaml` |

## Run it on your computer

You need **Python 3.11+** and **Node.js 20.19+**. On macOS or Linux, type `python3` instead of `python`.

```bash
python dev.py setup     # install everything (first time only)
python dev.py seed      # load the sample claims (see "Sample data" below)
python dev.py test      # run the backend tests
python dev.py start     # start the app
```

Then open **http://localhost:5173** (the app) or **http://localhost:8000/docs** (the API).
Press Ctrl+C to stop.

`setup` creates two settings files from their examples. Fill in `backend/.env` (below);
`frontend/.env.local` only holds public values and is ready to use.

## Sample data

The 50 sample ENOL claims were supplied by Aviva for this task and are confidential, so they
are not in this repository. Put the file at `data/enol_claims.json` before running
`python dev.py seed`. Without it the app still runs (claimants can report new claims), and
the few tests that check the sample data are skipped.

## Settings

**`backend/.env`** (secret, never share or commit it):

| Setting | What it is |
|---|---|
| `DATABASE_URL` | Supabase → Connect → "Session pooler" connection string, with your database password |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_JWT_SECRET` | Leave empty (the project uses public signing keys) |
| `FRONTEND_ORIGIN` | Where the app runs, e.g. `http://localhost:5173` |
| `HANDLER_EMAIL_DOMAINS` | Work email domains allowed to be handlers, e.g. `aviva.com` |
| `HANDLER_SIGNUP_OPEN` | `true` while testing (any Google account can be a handler), `false` for live use |
| `GROQ_API_KEY` | Free key from console.groq.com. Optional: without it, simple rules are used |
| `GROQ_MODEL` | Optional. Leave empty and the best available model is picked |

**`frontend/.env.local`** (public values only): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
(the publishable key, safe in a browser) and `VITE_API_BASE_URL` (the backend's address).

## Put it online (Render)

1. Push this folder to a GitHub repository.
2. In Render: **New → Blueprint**, pick the repository. `render.yaml` creates two services:
   `enol-api` (the backend) and `enol-web` (the website).
3. In each service's **Environment** tab, fill in the settings marked as secret (the same
   names as above). Set `FRONTEND_ORIGIN` on the API to the website's address, and
   `VITE_API_BASE_URL` on the website to the API's address.
4. In Supabase: **Authentication → URL Configuration**, add the website's address to the
   redirect URLs, so Google sign-in returns to it.

The free plan sleeps after 15 minutes without visits; the first visit after that takes
about a minute to wake up.

## Folder structure

```
enol-motor-claims/
├── README.txt              short unzip-and-run guide
├── dev.py                  run the project on any computer (setup, seed, test, start)
├── docs/                   code-map (files and links) and app-map (pages and features), SVG + PNG
├── render.yaml             how Render builds and runs the two services
├── data/                   put Aviva's enol_claims.json here (not published)
├── supabase/migrations/    the database, step by step (0001 … 0011)
├── backend/                Python API
└── frontend/               React website
```

### Backend (`backend/`)

| File | What it does |
|---|---|
| `app/main.py` | Starts the API, connects all the parts |
| `app/config.py` | Reads the settings from `.env` |
| `app/db.py` | Database connection |
| `app/auth.py` | Checks the sign-in token on every request |
| `app/models.py` | The database tables, as Python classes |
| `app/schemas.py` | The shape of data going in and out of the API |
| `app/api/account.py` | The signed-in person's own account (`/api/me`): who they are, choosing Claimant or Handler |
| `app/api/customer.py` | Customer pages: profile, vehicles, claims, report, withdraw |
| `app/api/handler.py` | Handler pages: claims, reviews, fresh AI suggestions, files, live updates |
| `app/api/jarvis.py` | Jarvis questions, typed or spoken, and spoken replies |
| `app/api/vehicles.py` | Finds a 3D model for a car |
| `app/services/customers.py` | Customer accounts, vehicles and claims (IDs carry on from the sample data) |
| `app/services/roles.py` | One role per Google account, never changed |
| `app/services/ingest.py` | Turns one ENOL record into database rows |
| `app/services/rules.py` | The 10 cause codes, keyword rules, and the priority score with reasons |
| `app/services/suggestions.py` | The AI's suggested liability and cause code for a claim |
| `app/services/files.py` | Checks uploads, cleans photos, and has the AI read photos and documents |
| `app/services/handler_claims.py` | Everything a handler sees about each claim, in one place |
| `app/services/jarvis.py` | How Jarvis plans a search, finds claims and answers |
| `app/services/time_words.py` | "Latest", "today", "last 24 hours" and similar in questions |
| `app/services/places.py` | Finds the town in a location, even with small typos |
| `app/services/voice.py` | Speech to text and spoken replies |
| `app/services/ai.py` | Talks to the AI service and picks the best model |
| `app/services/car_models.py` | Searches Sketchfab for a matching 3D car |
| `app/services/live.py` | Tells open handler pages when a claim changes |
| `scripts/seed.py` | Loads the sample claims into the database |
| `tests/` | Automated tests (`python dev.py test`) |

### Frontend (`frontend/src/`)

| File | What it does |
|---|---|
| `main.tsx`, `App.tsx` | Starts the website, the splash screen and the pages |
| `lib/api.ts` | Calls the backend; the shapes of its data |
| `lib/supabase.ts` | Google sign-in through Supabase |
| `lib/sketchfab.ts` | Loads the 3D car viewer |
| `lib/backStack.ts` | Back button and back swipe close the open panel before leaving the page |
| `lib/keepOnScreen.ts` | Slides a dropdown menu back inside the screen on small phones |
| `auth/` | Who is signed in, and where each role lands |
| `theme/` | Light and dark mode |
| `styles/` | Colours and shared styles |
| `components/Header.tsx` | The yellow Aviva bar and account menu, on every page |
| `components/EdgeSwipeBack.tsx` | iPhone home-screen app: swipe from the left edge to go back |
| `components/Car3D.tsx` | The claimant's car in 3D (`CarImage.tsx` draws one if there's no model) |
| `components/` (others) | Splash screen, logo, page background, theme switch, page guards |
| `pages/Login.tsx` | Log in or register as a Claimant or Handler |
| `pages/AuthCallback.tsx` | Finishes Google sign-in |
| `pages/customer/CustomerPage.tsx` | The claimant's home: cars, claims, to-do list |
| `pages/customer/ClaimForm.tsx` | Report a claim, with photos and documents |
| `pages/customer/ClaimReport.tsx` | View a submitted report, or withdraw it |
| `pages/customer/ProfileForm.tsx` | First-time set-up, edit profile, add or edit a car |
| `pages/handler/HandlerPage.tsx` | The handler's workspace |
| `pages/handler/ClaimTiles.tsx`, `ClaimList.tsx` | Claims as tiles or as a list |
| `pages/handler/Toolbar.tsx`, `filters.ts` | Search, sort and filters |
| `pages/handler/Overview.tsx` | Workload numbers and charts |
| `pages/handler/ReviewSheet.tsx` | Review a claim and decide (or change a decision) |
| `pages/handler/Attachments.tsx` | Photos and documents, what the AI read, and claim status |
| `pages/handler/Jarvis.tsx`, `useVoice.ts` | The Jarvis assistant, with voice |
| `pages/handler/useLiveClaims.ts` | Live updates from the server |
| `pages/handler/useFreshSuggestion.ts` | Asks the AI again for a claim |

### Database (`supabase/migrations/`)

| Table | Holds |
|---|---|
| `profiles` | Sign-in accounts: role, photo link and readable ID (`CUST-1050`, `H-0001`) |
| `customers` | Policyholders |
| `policies` | One per insured car, with the car's details |
| `claims` | Each claim and its status (new, in review, decided) |
| `claim_files` | Photos and documents, and what the AI read from each |
| `claim_assessments` | The AI's suggestion, the handler's decision, and the review status |
| `audit_events` | A history of everything important (can't be edited or deleted) |
| `vehicles` (view) | Every car with its owner, cover and number of claims |

## Security

- The browser only uses Supabase to sign in; all data goes through the API, which checks every request.
- Row Level Security is on for every table; browsers can read only their own profile.
- Secrets live in `backend/.env` locally and in Render's settings online, never in the code.
- Uploaded files are checked by their content and served only to signed-in users who may see them.
