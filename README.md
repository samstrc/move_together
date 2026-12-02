# Move Together

A web app for roommates and couples to plan their move together: a shared
shopping list, a group budget, and Dolly, an AI shopping assistant.

**Team - The Relational Rebels:** Sam Strickler, Caius Price, Qiaozhi Yong

## Getting started

You only need [Docker Desktop](https://www.docker.com/products/docker-desktop/), and it has to be running.

**1. Create the backend settings file** (first time only):

```
cp backend/.env.example backend/.env
```

Open `backend/.env` and replace `SECRET_KEY=change-me` with the output of
`openssl rand -hex 32`.

**2. Start everything:**

```
docker compose up -d
```

The first run takes a minute or two while Docker builds everything and loads
the sample data.

**3. Open the app:** http://localhost:5173

Or start everything and open the app in one step (on a Mac; on Windows, use
`start` instead of `open`):

```
docker compose up -d && open http://localhost:5173
```

If the page doesn't load right away, wait a few seconds and refresh.

Log in with any sample account: `sam@example.com`, `caius@example.com`, or
`qiaozhi@example.com`. The password for all three is `password123`.

## What's running

| | Address | Code |
|---|---|---|
| App (React + Vite) | http://localhost:5173 | `frontend/` |
| API (FastAPI) | http://localhost:8000/docs | `backend/` |
| Database (PostgreSQL 18) | `localhost:5432` | `db/init.sql` |

Code changes show up on their own, so you don't need to restart anything.

## Database

Connect from your computer (VS Code PostgreSQL extension, `psql`, etc.) with:

```
postgresql://relationalrebels:password@localhost:5432/move_together
```

or enter the parts separately: host `localhost`, port `5432`, database
`move_together`, user `relationalrebels`, password `password`.

- **Tables and sample data** come from `db/init.sql`. It runs only once, when
  the database is first created, so after editing it (or pulling someone
  else's changes to it), reset the database:
  `docker compose down -v && docker compose up -d`. This deletes all data.
- **Your data is kept** between `docker compose down` and `up`. Only `down -v`
  wipes it.
- **Changing the schema**: also add the change as a numbered file in
  `db/migrations` (e.g. `002_add_something.sql`) that only adds things. The
  hosted database on Render keeps its data between deploys, so it never
  reruns `init.sql`; instead `backend/init_db.py` runs any migrations it
  hasn't had yet on every deploy.
- **Inside Docker, the backend uses `db` as the host instead of `localhost`**,
  because `localhost` inside a container means that container itself.
  `compose.yaml` sets this for you, so `backend/.env` keeps the `localhost`
  address.

## Useful commands

| Command | What it does |
|---|---|
| `docker compose up -d` | Start everything |
| `docker compose down` | Stop everything (your data is kept) |
| `docker compose logs -f api` | Show backend output and errors (`web` for the frontend) |
| `docker compose up -d --build` | Rebuild after changing `requirements.txt` or `package.json` |
| `docker compose down -v && docker compose up -d` | Reset the database to the sample data in `db/init.sql` |

## iOS app

The iOS app wraps the same React frontend with
[Capacitor](https://capacitorjs.com): a native iPhone/iPad app that shows
the web app. The native project is in `frontend/ios`. It talks to the
deployed API on Render (`frontend/.env.ios`), so you don't need Docker for it.

You need a Mac with Xcode. Then, from `frontend/`:

```
npm install
npm run ios          # builds the web app, copies it into the iOS project, opens Xcode
```

In Xcode, pick a simulator (or your iPhone) and press Run. To run on your own
iPhone, choose your Apple ID as the Team under Signing & Capabilities.
Publishing to the App Store needs a paid Apple Developer account.

After changing the frontend, run `npm run build:ios` (or `npm run ios`) again
so the app gets the new build.

## Troubleshooting

- **`env file ... not found`**: you skipped step 1.
- **The app loads but logging in fails**: run `docker compose logs api`. If it
  says to set `SECRET_KEY`, fix `backend/.env`, then run `docker compose up -d`
  again.
- **"Port is already allocated"**: something else is using port 5173, 8000, or
  5432, such as an `npm run dev` or `uvicorn` you started yourself. Stop it
  and try again.
- **Database changes from `git pull` aren't showing up**: reset the database
  (see [Database](#database)).

## Status

Working end to end with the database: sign up and log in; groups (create, join
with an invite code, edit details, manage members, owners, and shares, leave or
delete); the shared list (add, assign, check off, search, filter); category
budgets and expenses with even, partial, or custom splits; and editing your
profile. The dashboard includes budget alerts, a database-driven budget-versus-spending
chart, and largest/smallest expense summaries. Dolly (the AI assistant) can
chat, and each member's chats are saved, but she can't use the group's data
yet.

Planned work is tracked in [GitHub Issues](https://github.com/samstrc/move_together/issues).

## Dashboard

The Dashboard now includes a database-driven budget-versus-spending chart, automatic
budget alerts, and largest and smallest expense summaries for the selected
group.

Alerts compare each category's spending with its budget:

- **Below 80%:** within budget.
- **80% through 100%:** budget warning.
- **Above 100%:** over budget.

Spending against a zero budget is treated as over budget when spending is
greater than zero; zero spending remains within budget.

The backend uses PostgreSQL aggregate functions executed by the database:
`SUM()` for total spending, `MAX()` for the largest expense, and `MIN()` for
the smallest expense. Results are scoped to the selected move; expense
summaries return zero when there are no expenses.

## Updating frontend dependencies

Recharts is recorded in `frontend/package.json` and
`frontend/package-lock.json`, so team members should not install a separate
hard-coded version. After pulling dependency changes, run these commands
from the project root:

```
docker compose up -d --build
docker compose exec web npm install
docker compose restart web
```

Do not commit `node_modules`.
