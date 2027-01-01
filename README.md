# SlotsOne: a QA automation portfolio on a real product

**Oleksander Pyavchik, QA Engineer**

SlotsOne is a working online casino demo: slots, roulette, a player wallet and an admin panel.
I use it to show how I test a complete product across web, API, mobile, performance and CI/CD.

**[Live site](https://pyavchikstream.online/)** ·
**[Play the demo, no sign-up](https://pyavchikstream.online/login?demo=1)** ·
**[CV (PDF)](https://pyavchikstream.online/QA_Oleksander_Pyavchik_CV.pdf)** ·
**[Playwright report](https://pyavchik.github.io/slotsone-playwright/)** ·
**[API test report](https://pyavchik.github.io/slotsone/)** ·
**[Swagger](https://pyavchikstream.online/api-docs/)**

## Start here

Short on time? These show the most:

1. **Fairness checks:** [`test_provably_fair.py`](qa-python/tests/api/test_provably_fair.py) recomputes the game's cryptographic proof independently of the backend.
2. **Network testing:** [`network-interception.spec.ts`](frontend/tests/e2e/network-interception.spec.ts) covers server errors, expired sessions, rate limits, timeouts and slow connections.
3. **Test design:** the [test plan](qa/docs/TEST_PLAN.md) and [test case matrix](qa/docs/TEST_CASE_MATRIX.md) use risk analysis, boundary values, decision tables and state transitions.

## Test suites

| Area | What is tested | Tools | Code |
| --- | --- | --- | --- |
| Web UI | Game flows, network failures, responsive layout, localization, visual regression | Playwright, TypeScript | [`frontend/tests/e2e`](frontend/tests/e2e) |
| Admin panel | Login, players, KYC, transactions, bonuses, risk, reports | Playwright, TypeScript | [`admin/e2e`](admin/e2e) |
| API (TypeScript) | Auth, games, wallet, history | Playwright, Node test runner | [`qa/tests`](qa/tests) |
| API and UI (Python) | Auth, game flow, schema validation, provably fair results | Pytest, Requests, Playwright | [`qa-python`](qa-python) |
| AWS | S3, SQS and CloudWatch checks | boto3, moto, LocalStack | [`qa-python/tests/aws`](qa-python/tests/aws) |
| API, UI and BDD (Java) | Auth, spins, history, Gherkin scenarios | Rest Assured, Selenide, Cucumber, TestNG | [`qa-java`](qa-java) |
| Mobile web | Auth, lobby, games, history on Android and iOS | Appium, WebdriverIO, BrowserStack | [`appium`](appium) |
| Payout (RTP) | Return to player over a configurable number of spins, 1,000,000 by default | JMeter, Groovy | [`jmeter`](jmeter) |
| Manual API regression | Happy path, negative and security cases | Postman, Newman | [`postman`](postman) |
| Unit and contract | Random number generator, game engines, API contract, UI components | Node test runner, Supertest, Vitest | [`backend/src/tests`](backend/src/tests), [`frontend/src`](frontend/src) |

## CI/CD

GitHub Actions workflows:

- **[CI](.github/workflows/ci.yml):** linting, builds, backend tests, OpenAPI contract checks and web UI tests on every pull request.
- **[TypeScript API](.github/workflows/qa-api-typescript.yml)** and **[Python API](.github/workflows/qa-python.yml):** run against a real backend and PostgreSQL, with Allure reports.
- **[AWS](.github/workflows/qa-python-aws.yml):** runs against LocalStack.
- **[Mobile](.github/workflows/appium-mobile.yml):** runs on BrowserStack.
- **[Deploy](.github/workflows/deploy.yml):** ships `main` to production, verifies the live release, and restores the previous images if the server-side checks fail.

The Java suite also includes [Jenkins](qa-java/Jenkinsfile) and [GitLab CI](qa-java/.gitlab-ci.yml) pipelines.

## The product

- **[`frontend/`](frontend):** React, TypeScript and PixiJS. Portfolio page, lobby, games and history.
- **[`backend/`](backend):** Node.js, Express and PostgreSQL. Decides every game result on the server.
- **[`admin/`](admin):** Next.js and Prisma. Back office for the operator.

It uses virtual credits only. No real money is involved.

## Run it locally

You need Node.js 20+, Docker and OpenSSL.

**1. Create the signing keys and config (once):**

```bash
cd backend
openssl genrsa -out jwt_private.pem 2048
openssl rsa -in jwt_private.pem -pubout -out jwt_public.pem
cp .env.development.example .env.development
printf 'JWT_PUBLIC_KEY="%s"\n' "$(awk '{printf "%s\\n", $0}' jwt_public.pem)" >> .env.development
cd ..
```

**2. Start everything:**

```bash
scripts/dev.sh
```

This starts PostgreSQL, the backend, the frontend and the admin panel.

- Game: http://localhost:5173
- API docs: http://localhost:3001/api-docs
- Admin: http://localhost:3002/admin

## Run the tests

Run each block from the repository root.

```bash
# Web UI (starts its own frontend and mocks the API)
cd frontend && npm install && npx playwright install chromium && npm run test:e2e
```

```bash
# TypeScript API (needs the backend running)
cd qa && npm install && npm run test:api:playwright
```

```bash
# Python API (needs the backend running)
cd qa-python && python3 -m venv .venv && . .venv/bin/activate && pip install -e . && pytest tests/api
```

```bash
# Java API (needs the backend running, Java 17+ and Maven)
cd qa-java && mvn clean test -Papi -Dbase.url=http://localhost:3001
```

More detail: [Python](qa-python/README.md), [Java](qa-java/README.md), [Postman](postman/README.md).

## Documentation

- [Architecture](docs/SLOT_ARCHITECTURE.md)
- [UI architecture](docs/SLOT_UI_ARCHITECTURE.md)
- [Security and compliance](docs/SLOT_SECURITY_AND_COMPLIANCE.md)
- [Design and art guide](docs/SLOT_DESIGN_SPEC_AND_ART_GUIDE.md)
- [Rebuilding game art](docs/REBUILD_AI_ASSETS.md)
- [Deployment](docs/DEPLOYMENT_PYAVCHIKSTREAM.md)
