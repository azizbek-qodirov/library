# University Library

The public React app serves the catalog. The librarian React app manages books, borrowers, loans, and recommendations. Both use the Go HTTP gateway, which calls the Go library service over gRPC. PostgreSQL stores records and MinIO stores public cover images.

## Public landing page

The catalog homepage uses the same Oxus logo, navy/blue palette, locally hosted
fonts, and campus imagery as the librarian panel. Its reading-room display adapts
the supplied open-book design to live recommendations, cover images, availability,
and book details. It retains the supplied Reading Room's 24 hinged strips, cosine
easing, asymmetric paper curvature, per-strip lighting and moving cast shadow.
Turns last 1.5 seconds, start every 2.5 seconds and reverse at the end of the list.
Readers can pause, use the arrow buttons/keyboard, or swipe. Mouse interaction
briefly delays automatic turns; leaving the pointer over the book or a clicked
arrow no longer stops playback indefinitely. Keyboard focus, an open details
dialog, and a hidden browser tab suspend automatic turns. Keyboard pauses show a
message, and Play resumes even while its button remains focused.
Dragging follows the pointer continuously; releasing after a quarter-page turn
completes it, while shorter or cancelled drags settle back over 750 ms. Repeated
arrow presses queue their destination as in the original animation.
The **Animate page turns** checkbox makes the motion setting visible. By default,
the library follows the device's reduced-motion preference (including Windows
Animation effects), explains when it disables animation, and allows an explicit
override here without changing system settings. Animation and Play/Pause choices
survive refresh. With animation off, manual arrows swap immediately and autoplay
is disabled. All interface text is provided in Uzbek, English, and Russian.

After building and starting the stack, run `node deploy/landing_browser_smoke.cjs`
with Playwright available (`CHROMIUM_EXECUTABLE_PATH` can select system Chromium).
This read-only suite uses browser fixtures for animation, responsive layouts,
localization, search/sign-in links, missing covers and error recovery. Set
`QA_BROWSER=firefox` to run it in Playwright Firefox. The suite also emulates
reduced motion, enables the override, reloads saved preferences, and checks that
hovering and focused playback controls do not freeze automatic turns.

## Run locally

Install Go 1.26.11, Node 22, PostgreSQL, MinIO, and the `migrate` CLI with PostgreSQL support.

1. Start PostgreSQL and create an empty `library_db` database. Start MinIO and create credentials that can manage the cover bucket.
2. Copy each `.env.example` to `.env` in `backend/library-service/`, `backend/api-gateway/`, `frontend/`, and `librarian/`. Set your PostgreSQL, MinIO, and librarian credentials in the backend files.
3. Run `DATABASE_URL='postgres://USER:PASSWORD@localhost:5432/library_db?sslmode=disable' make migrate` with your PostgreSQL connection URL. URL-encode special characters in the connection string.
4. Install frontend dependencies with `(cd frontend && npm ci) && (cd librarian && npm ci)`.
5. Run `make run`. Open the catalog at [localhost:5173](http://localhost:5173), the librarian app at [localhost:5174](http://localhost:5174), and Swagger at [localhost:8088/api/swagger/index.html](http://localhost:8088/api/swagger/index.html). Press Ctrl+C to stop all four processes.

On Windows, install **Git for Windows** (including Git Bash), Go, and Node.js, then reopen your terminal. After completing the database, environment, migration, and npm setup above, run this from Command Prompt or PowerShell in the repository folder:

```bat
.\scripts\dev.cmd
```

The Windows launcher uses Git Bash, so `make` is not required to start the project. In Git Bash itself, use `bash scripts/dev.sh`. Command Prompt does not interpret `.sh` scripts; invoking one directly can open a file association and return without showing server output. For a custom Git installation, set `GIT_BASH` to its full `bin\bash.exe` path. Startup prints build progress and the service that stopped if the stack exits. Go dependencies can take time to download on the first build. The launcher starts the two Go services and two Vite servers; PostgreSQL, MinIO, and migrations are still prerequisites.

The gateway checks `STAFF_USERNAME` and `STAFF_PASSWORD` for staff routes. Unconfigured staff access is disabled. The browser keeps credentials in memory until sign-out or refresh. Use HTTPS for the public gateway in production. Keep the gRPC listener on loopback or a private service network accessible to the gateway only. Set `LIBRARY_GRPC_ADDRESS` and `GRPC_BIND_ADDRESS` when running across separate containers. Configure `MINIO_PUBLIC_URL` to the browser-accessible HTTPS base URL for the cover bucket. Use a bucket dedicated to public cover images.

## Reader accounts and email invitations

Both students and teachers are borrowers and use the same invitation, password setup, sign-in and personal account flow. Only a librarian can create or edit either type of borrower profile. The staff form collects full name, group, email, phone and borrower type (student or teacher). New registrations require an email and phone; the group is required for new students and optional for teachers. Existing borrower records can still be edited with missing contact or group fields. Creating a borrower with an email automatically attempts to send a password setup invitation. The Users list shows whether the password is pending or the account is active and provides **Resend invitation**. A saved borrower is retained if mail is unavailable; the UI explicitly reports that delivery failed so staff can fix the settings and retry.

Readers use **Sign in** in the public catalog. They enter their registered email first: an account without a password receives a setup email; an active account proceeds to the password form; an unknown email is directed to the librarian. There is no public registration endpoint. Librarians can continue lending to both students and teachers before their personal account is activated. Existing borrower IDs, types, loans and copy barcodes are preserved by the account migration. Setup links are single-use and expire after 24 hours. The email is filled from the validated link and cannot be changed on that page. My account displays the reader's profile and paginated loan history, including extended due dates. Personal details and loan actions remain librarian-only; internal lending notes are excluded from reader responses.

Configure these variables in the gateway `.env`, or the root `.env` for Compose:

- `READER_PUBLIC_URL`: the public catalog base URL that borrowers can open, such as `http://localhost:5173` for native development or `http://localhost:8080` for Compose. Set the actual HTTPS URL for deployment; it is used to build email links and validate browser origins.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`: your mail provider host, port and authorized sender address.
- `SMTP_USERNAME`, `SMTP_PASSWORD`: your provider credentials, if authentication is required.
- `SMTP_TLS_MODE`: `starttls` (default, typically port 587), `tls` (implicit TLS, typically 465), or `none` for an explicitly configured local development mail server. Certificate verification stays enabled.
- `READER_COOKIE_SECURE=true` when deploying behind HTTPS. HTTPS in `READER_PUBLIC_URL` also enables secure cookies automatically. Native HTTP development uses `false`.

The setup token is carried in the URL fragment and removed from browser history when the page opens. Passwords use bcrypt; setup and session tokens are random and stored only as hashes. Sessions expire after 12 hours and are revoked on sign-out. Changing a borrower's email revokes existing passwords, invitations and sessions, then attempts a fresh invitation to the new address. Correcting other profile fields preserves access. New duplicate emails are rejected case-insensitively. Existing duplicate legacy records are preserved by the migration, but their email cannot be used to sign in until a librarian resolves the ambiguity.

Apply migrations before upgrading the services. Missing SMTP configuration disables email delivery without stopping the catalog or existing active readers from signing in. For local testing, use a development SMTP inbox and `SMTP_TLS_MODE=none`; never substitute publicly readable storage for private reader messages.

### Test reader accounts without SMTP

Set `READER_DEV_SETUP_LINKS=true` in the root `.env` for Compose (or the gateway
`.env` for native development), then rebuild/restart the gateway and librarian UI.
Sign in to the librarian panel and use **Users → Setup without email (dev)** on a
borrower with an email and a pending password. Choose **Open password setup** or
copy the link, set a password, and sign in to the public catalog normally.

`READER_PUBLIC_URL` must point to your catalog, such as `http://localhost:8080`
for Compose or `http://localhost:5173` for native development. The feature defaults
to `false`; turn it off for production. Only authenticated staff can create or
view these links. Public sign-in never exposes them. Links use the existing
single-use, 24-hour setup tokens and resend throttle; active passwords are not
reset. No SMTP credentials, email delivery, or database reset are needed.

## Librarian statistics

Open **Statistics** in the librarian menu, or choose **Book statistics** on a book
row. Reports support inclusive date ranges, student/teacher filters, individual
books, and daily, Monday-based weekly, monthly, quarterly or yearly aggregation.
The default is the last 30 days; quick ranges cover 7, 30, 90 and 365 days or the
current year. Daily reports allow up to 366 days; larger intervals allow five
calendar years. First and last buckets can contain partial intervals.

The dashboard includes circulation trends, equal-length previous-period
comparisons, unique readers/titles, participation, repeat borrowing, on-time/late
returns, average and median recorded loan duration, weekday patterns, group and
category activity, popular/unused titles, overdue age bands, upcoming due dates,
and current inventory use. Individual books also show lifetime circulation,
unique borrowers, and first/last checkout dates. CSV downloads include the trend
data and visible rankings (up to 10 entries per ranking), with spreadsheet-formula
escaping and UTF-8 text.

Checkouts use `from_date`; returns use `returned_at`, including books issued
before the selected period. Effective deadlines include extensions. Missing
historical return dates are reported as a data-quality warning and excluded from
return timing. Calendar dates use the university day in Asia/Tashkent. Registration
timestamps follow the configured PostgreSQL time zone and are converted to that
day (including native installations whose database uses local time). Previous-period
growth is labelled as new activity when its baseline is zero.

Participation includes borrowers registered by the period end or with earlier
loan records, so backfilled borrowing does not create an impossible denominator.
Role/group breakdowns use current profiles. New registrations follow date/role
filters independently of a selected book. Categories can overlap. Quiet-title
rankings exclude reference-only titles and books added after the period.

Current loan status and inventory always describe today, rather than historical
stock. Inventory includes every borrower type even when circulation is filtered
to one role. Loans per copy use current lendable holdings. These are borrowing
statistics; reading time and completion are not tracked.

The staff-only API is `GET /api/statistics` with optional `from_date`, `to_date`,
`interval`, `role`, and `book_id` parameters. One PostgreSQL statement supplies a
consistent snapshot for each report. Migration 000011 adds supporting indexes.
CI runs `deploy/statistics_smoke.py`; `deploy/statistics_browser_smoke.cjs` tests
the translated interface with browser-only fixtures.

## Upgrade an existing database

Back up the database, then run `make migrate` before deploying both new Go services. Migration 000003 treats borrowed and lost records as outstanding copies. It sets availability to total copies minus those records and raises totals when there are already more outstanding records than copies. Review these counts against physical stock if the old catalog tracked missing or unavailable copies manually. Lost copies become available again only when marked returned.

A failed cover upload remains identifiable in the staff file list. After two minutes, retry cleanup with `DELETE /file/{id}`. Retry the same deletion if object storage is temporarily unavailable. A cover still attached to a catalog record cannot be deleted.

The repository previously tracked local service credentials and runtime logs. Rotate any previously committed credential that was used in a real environment.

## Check and regenerate

Run `make check` after installing dependencies. To exercise the PostgreSQL integration tests, set `LIBRARY_TEST_DATABASE_URL` to a disposable PostgreSQL database whose user can create schemas. The tests apply migrations in an isolated schema and clean it up.

The canonical protobuf source is `backend/proto/library_submodule/`. Install `protoc` 31.1, then install the matching Go generators and run `make proto_gen`.

```sh
go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.6
go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@v1.5.1
go install github.com/swaggo/swag/cmd/swag@v1.16.6
make proto_gen
make -C backend swag_gen
```

The tools must be on `PATH`. Generated Go is checked in for both modules. Existing protobuf field numbers and public JSON property names are preserved so the two frontends and other clients can upgrade together.

## Docker Compose and deployment

Use Docker Engine with the Compose v2 plugin. From the repository root, copy `.env.example` to `.env`, set the database, storage, and staff credentials, then run:

```sh
docker compose up --build -d --wait
```

Open [the catalog](http://localhost:8080/), [the librarian dashboard](http://localhost:8080/librarian/), or [Swagger](http://localhost:8080/api/swagger/index.html). The stack publishes only the web proxy. PostgreSQL, MinIO, and the gRPC service are reachable on the Compose network. The default web binding is `127.0.0.1:8080`. On the server, route your HTTPS reverse proxy to that port.

The Docker build regenerates and compares both sets of Go protobuf files, tests the Go modules, and builds and lints both React apps. Compose waits for PostgreSQL and object storage, runs the migrations, then runs the one-time catalog bootstrap and starts the application. The bootstrap inserts the demo into a new empty database. On an existing database with any catalog or borrower data, it skips the demo and marks the bootstrap complete. PostgreSQL and MinIO use named volumes. The deploy workflow reuses those volumes.

### Explicit database reset

This command replaces every catalog and circulation table, including users and borrowing history, with the sample catalog on the Docker database you select. It keeps the schema and previous objects in MinIO. Run it only where you intend to erase the records.

```sh
docker compose run --rm seed
```

The seed contains ten Uzbek editions, eight authors, five publishers, seven categories, ten covers, and three featured titles. Users and loans start empty. Edition years and page counts come from the linked listings. Physical stock and placement are sample values. The manifest and covers are in `backend/api-gateway/cmd/libraryctl/catalog/`. The versioned insertion SQL at `catalog/migrations/000001_insert_uzbek_catalog.sql` runs through `libraryctl` in the same transaction as the bootstrap marker, after MinIO has received the covers.

### Automated negative-operation checks

Both students and teachers may have **one outstanding book in total**. A borrowed
or lost book occupies that allowance until it is returned/resolved. Concurrent
checkout requests are serialized per borrower in PostgreSQL; a rejected request
does not consume stock. Retrying the same successful checkout remains idempotent.
Existing loan history is retained.

Both interfaces show success, information, warning and error notifications at the
top right in Uzbek, English or Russian. Notifications translate immediately when
the language changes, dismiss after 5 seconds (success/information) or 8 seconds
(warning/error), and pause while hovered or keyboard-focused. Forms keep useful
inline guidance. Server details are mapped to translated messages rather than
displaying raw responses. Destructive loan actions still require confirmation.

To check these browser flows without changing database records, install
Playwright and run `npm ci --prefix frontend`, then:

```bash
SMOKE_URL=http://127.0.0.1:8080 node deploy/notifications_smoke.cjs
```

Set `CHROMIUM_EXECUTABLE_PATH` if using a system Chromium installation. The suite
uses mocked API responses and covers all three languages, phone layouts, timer
pausing, inline dialogs, confirmations and the one-book-limit message.

Run the additional regression suite against a disposable test stack:

```bash
SMOKE_URL=http://127.0.0.1:18080 QA_ALLOW_WRITES=1 python3 deploy/negative_smoke.py
```

Set `STAFF_USERNAME` and `STAFF_PASSWORD` in the environment first. The suite creates temporary records, tests invalid input, unauthenticated access, cross-origin account requests, corrupt uploads, concurrent last-copy checkouts and invalid loan transitions, then removes its fixtures. Results are written to `qa-results/edge-results.json` (override with `QA_RESULTS_DIR`). Use a test SMTP inbox accepting `@example.test` or leave SMTP disabled. This suite also runs in CI.

### GitHub Actions

The single workflow validates pull requests to `main`. Its smoke checks exercise the seeded catalog, CRUD requests, filter validation, lending transitions, and cover storage on a disposable stack. A successful push to `main` ships the tested images and Compose configuration over SSH, then waits for the stack to become healthy. Use a Linux x86-64 server with Docker Engine and Compose v2. The SSH account must be able to run Docker and write to its own home directory. The active release is available in `~/library-deploy/current` after a successful deployment.

Set these repository secrets:

| Secret | Value |
|---|---|
| `SSH_HOST` | Deployment server hostname or IP address |
| `SSH_USER` | Deployment SSH user |
| `SSH_PRIVATE_KEY` | Private key accepted by the server for noninteractive login |
| `SSH_KNOWN_HOSTS` | Verified OpenSSH known-hosts entry for the server |
| `DEPLOY_ENV` | Complete Compose dotenv contents, using the root `.env.example` as the template |

For a custom SSH port, set the optional repository variable `SSH_PORT` and provide the matching `[host]:port` entry in `SSH_KNOWN_HOSTS`. Quote any dotenv values containing a dollar sign with single quotes. Keep database and storage settings stable between releases. Changing a PostgreSQL initialization password in dotenv does not rotate the password inside an existing volume.

When managing a release on the server, run Compose commands from `~/library-deploy/current`. Back up the database before an intentional reset or production schema upgrade. The workflow applies schema migrations on deploy and keeps reset as an explicit maintenance command.
