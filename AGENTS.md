# Repository Guidelines

## Project Structure & Module Organization

This repository contains pdm-peek, a PowerDesigner PDM viewer with a FastAPI backend and React/TypeScript frontend.

- `backend/app/`: XML parsing (`pdm_parser.py`), Pydantic schemas, in-memory storage, DDL generation, and exporters. HTTP endpoints live in `routers/`.
- `backend/sample.pdm`: bundled sample model for development and smoke checks.
- `frontend/src/`: UI components in `components/`, API calls in `api/`, shared types in `types/`, and CSS in `styles/`.
- `docker-compose.yml` and per-service Dockerfiles: container deployment; `frontend/nginx.conf` handles static hosting and proxying.

## Build, Test, and Development Commands

Use Python 3.10+ and Node.js 18+.

- Backend setup: `cd backend`, then `python -m venv venv`, `source venv/bin/activate`, and `pip install -r requirements.txt`.
- Backend development: from `backend/`, run `uvicorn app.main:app --reload --port 8000`.
- Frontend setup: from `frontend/`, run `npm ci`.
- Frontend development: `npm run dev` serves port 5173 and proxies `/api` to port 8000.
- Frontend validation: `npm run build` runs TypeScript checking and creates `frontend/dist/`; `npm run preview` previews that build.
- Full stack: from the repository root, run `docker compose up -d --build`, then visit `http://localhost:8080`.

## Coding Style & Naming Conventions

Match existing code: Python uses four-space indentation, snake_case functions/modules, and PascalCase classes. TypeScript uses two-space indentation, single quotes, and generally omits semicolons. Use PascalCase component filenames and camelCase functions/variables. Keep shared API shapes aligned between backend schemas and frontend types. TypeScript strict mode is enabled; no dedicated formatter or linter is configured.

## Testing Guidelines

Frontend graph regression tests use Node’s built-in test runner via Vite. Place tests in `frontend/tests/*.test.mjs` and run `npm test` from `frontend/`. Backend export and parser tests use `unittest`: install `backend/requirements-dev.txt`, then run `python -m unittest discover -s tests -v` from `backend/`. No coverage threshold is configured. Run the frontend build and smoke-test affected behavior with `backend/sample.pdm`: loading/uploading, table and field search, ER layouts, inspector details, DDL, and exports. For parser changes, also check nested packages and malformed input. Record validation steps and results in the PR.

## Commit & Pull Request Guidelines

The short Git history uses Conventional Commit prefixes such as `chore:` and `feat(v1.0):`. Follow that pattern with a concise, action-oriented summary. PRs should explain behavior changes, link relevant issues, document validation, and include screenshots for UI changes. Update the multilingual README when changing documented features or setup.

## Data Handling

Models live in process memory, but failed or empty parses can write original uploads to `backend/debug_uploads/`. Keep those files, private PDM models, logs, and local environment files out of commits; use sanitized fixtures when sharing reproductions.
