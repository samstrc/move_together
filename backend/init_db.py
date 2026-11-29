"""Set up the database: create it from db/init.sql if it's empty, then bring
it up to date with db/migrations.

Docker does the first part for local development. A hosted database (e.g. on
Render) starts empty and is kept between deploys, so the server runs this
before starting:

    python init_db.py && uvicorn main:app ...

Migrations: init.sql only runs on an empty database, so a database made
before a schema change (like the one on Render) wouldn't get it. Each change
also goes in db/migrations as a numbered .sql file (001_..., 002_...). This
runs the ones the database hasn't had yet, in order, each in its own
transaction, and records them in schema_migrations. A database just made
from init.sql already has everything, so its migrations are only recorded.

Safe to run on every start: it never wipes a database, and migrations only
add things.
"""

import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv

load_dotenv()

DB_DIR = Path(__file__).resolve().parent.parent / "db"
INIT_SQL = DB_DIR / "init.sql"
MIGRATIONS = DB_DIR / "migrations"


def main() -> None:
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn:
        exists = conn.execute("SELECT to_regclass('public.users') IS NOT NULL").fetchone()[0]
        if not exists:
            with conn.transaction():
                conn.execute(INIT_SQL.read_text())
            print("init_db: created tables and seed data from db/init.sql")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                name       TEXT        PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """
        )
        applied = {row[0] for row in conn.execute("SELECT name FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in applied:
                continue
            with conn.transaction():
                if exists:  # a new database got this from init.sql already
                    conn.execute(path.read_text())
                conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
            print(f"init_db: {'ran' if exists else 'recorded'} migration {path.name}")


if __name__ == "__main__":
    main()
