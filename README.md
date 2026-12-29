[![Deploy Build to Pages](https://github.com/mbukh/SandwiCheck/actions/workflows/deploy-to-pages.yml/badge.svg)](https://github.com/mbukh/SandwiCheck/actions/workflows/deploy-to-pages.yml)

# SandwiCheck

A family meal planner around sandwiches: build a sandwich from pictures, plan the week, and keep to everybody's diet.

**Live:** [sandwicheck.app](https://sandwicheck.app)

- `apps/client`: React, TanStack Router and TanStack Query, built with Vite
- `apps/server`: Hono with tRPC, MongoDB through Mongoose
- `packages/shared`: types, limits and request schemas for both

## Run it locally

You need [Node.js](https://nodejs.org/en/download) in the version of `.nvmrc`, [pnpm](https://pnpm.io/installation) 11
and [Docker](https://www.docker.com/get-started).

1. Install the packages, and start the database and a mailbox for test mails:
   ```bash
   pnpm install
   docker compose up -d
   ```
2. Copy the settings:
   ```bash
   cp apps/server/config/.env.example apps/server/config/.env
   cp apps/client/.env.example apps/client/.env
   ```
   Then change these lines in `apps/server/config/.env`:
   ```bash
   CLIENT_URL=http://localhost:5173
   MONGO_URI=mongodb://127.0.0.1:27018/sandwicheck
   MAIL_HOST=localhost
   MAIL_PORT=1025
   ```
3. Make the picture folders, then fill the database with the ingredients, demo users and demo sandwiches. Never do this
   with a real database:
   ```bash
   pnpm --filter @sandwicheck/server init-uploads
   pnpm init-db
   ```
4. Start the server and the site:
   ```bash
   pnpm dev
   ```

The site is at [localhost:5173](http://localhost:5173), and the mails it sends are at
[localhost:8025](http://localhost:8025). "Continue with Google" stays hidden until the three `GOOGLE_*` settings are
filled in.

## Deployment

Every change goes to `main` through a pull request with green checks.

- **Site:** a GitHub workflow builds it and publishes it to GitHub Pages.
- **Server:** the machine looks for new commits every five minutes, builds the Docker image and replaces the container.
  If the new one does not get healthy, the old one comes back. Setup: [redeploy.sh](scripts/deploy/redeploy.sh).

## Tests

- `pnpm --filter @sandwicheck/server test` runs the unit tests.
- `pnpm --filter @sandwicheck/server test:http` starts the real server and checks its behavior and security over HTTP.
  It needs a local MongoDB, creates its own database there and drops it at the end:
  ```bash
  docker compose up -d mongo_db
  TEST_MONGO_URI=mongodb://127.0.0.1:27018 pnpm --filter @sandwicheck/server test:http
  ```

Happy meal planning!
