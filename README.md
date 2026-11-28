# E-Commerce API Test Suite

A portfolio SDET automation project validating an Express mock e-commerce REST API using Postman Collection v2.1 suites, Newman, Ajv JSON Schema validation, data-driven CSV testing, HTML/JUnit reporting, and GitHub Actions CI.

## Stack

- **Runtime & Mock API**: Node.js 22 (`.nvmrc`), Express 5, `jsonwebtoken`, `bcryptjs`
- **Test Runner & Contracts**: Postman Collection v2.1, Newman, Ajv (JSON Schema draft-07)
- **Reporting & CI**: `newman-reporter-htmlextra`, Newman built-in `junit` reporter, `wait-on`, GitHub Actions

## Order Flow

```mermaid
sequenceDiagram
    autonumber
    participant Runner as Newman Runner
    participant API as Express Mock API
    participant Guard as Auth / Ownership / Validation

    Runner->>API: POST /auth/login (Primary & Secondary Users)
    API-->>Runner: 200 OK { token, user } (captures token & secondaryToken)

    Runner->>API: GET /products?limit=2&skip=0
    API-->>Runner: 200 OK (captures productId & integer-cent price; Ajv product.schema.json)

    Runner->>API: POST /carts (Bearer token)
    API-->>Runner: 201 Created (captures cartId; Ajv cart.schema.json)

    Runner->>Guard: POST /carts/:id/items (quantity: 0 / unknown product)
    Guard-->>Runner: 400 Bad Request / 404 Not Found

    Runner->>API: POST /carts/:id/items (productId, quantity: 2)
    API-->>Runner: 200 OK (exact integer subtotal = price * 2; Ajv cart.schema.json)

    Runner->>API: GET /carts/:id (Owner vs. Secondary User)
    API-->>Runner: 200 OK (Owner) / 403 Forbidden (Secondary User)

    Runner->>API: POST /orders { cartId }
    API-->>Runner: 201 Created (captures orderId; status: confirmed, totalAmount = price * 2)

    Runner->>API: GET /orders/:id (Bearer token)
    API-->>Runner: 200 OK (verifies orderId, cartId, items, totalAmount)
```

## Authoritative JUnit XML Coverage

Counts below are taken directly from the generated JUnit XML reports (`reports/*-junit.xml`), alongside execution metrics from the local `npm run report` run on `2026-11-29` against `http://localhost:3000`:

| Collection | Distinct Requests | Executed Requests (`<testsuites tests>`) | JUnit `<testcase>` Count | Executed Assertions (Newman CLI) | Failures / Errors | JUnit Request Time *(from local run on 2026-11-29)* | Newman Run Duration *(from local run on 2026-11-29)* |
|---|---:|---:|---:|---:|---:|---:|---:|
| `01-auth-catalog` | 11 | 11 | 36 | 36 | 0 / 0 | 0.169 s | 1188 ms |
| `02-cart-order-e2e` | 11 | 11 | 37 | 37 | 0 / 0 | 0.208 s | 1216 ms |
| `03-login-matrix` *(CSV x5)* | 1 | 5 | 12* | 20 | 0 / 0 | 0.170 s | 527 ms |
| **Total** | **23** | **27** | **85** | **93** | **0 / 0** | **0.547 s** | **2931 ms** |

*\*`03-login-matrix-junit.xml` executes 5 iterations (4 assertions each = 20 executed assertions in Newman CLI) and deduplicates the 2 identically named collection-level `<testcase>` entries across iterations, yielding 12 `<testcase>` elements.*

*Note: Generated HTML dashboard (`reports/02-cart-order-e2e.html`) was also visually inspected in Chrome (`11` requests, `37` assertions, `0` failed tests).*

### Covered Rules & Contracts

- **Authentication & JWT Guards**: `200` profile without `passwordHash`; `401` on missing, malformed, and pre-signed expired JWT (`test-data/expired-token.txt`); `400` on empty login fields; uniform `401` message (`"Invalid email or password"`) on wrong password, unknown user, and SQL-injection payload (`test-data/login-matrix.csv`).
- **Catalog & HTTP Semantics**: Exact seeded counts (`10` total products across `electronics` and `accessories`, `3` of `5` filtered electronics items), `404` on unknown product, `405` with `Allow: GET` on unsupported `/products` methods.
- **Cart, Order & Ownership**: Chained collection variables (`token`, `secondaryToken`, `productId`, `price`, `cartId`, `orderId`), integer-cent price arithmetic, `400` on `quantity <= 0`, `404` on unknown product, `403` when accessing another user's cart.
- **Global Guards & Schemas**: Collection-level `5xx` failure guard and configurable `< 500 ms` SLA (`maxResponseTimeMs`), plus Ajv contract validation against `schemas/product.schema.json` and `schemas/cart.schema.json`.

## Resume Bullets

- Built an in-memory Express 5 mock e-commerce API across 10 endpoints (`auth`, `products`, `carts`, `orders`, `health`) with bcryptjs/JWT authentication, ownership enforcement (`403`), and integer-cent pricing.
- Engineered 3 Postman v2.1 collections via Newman covering 23 distinct requests (27 executed) with 85 JUnit XML `<testcase>` checks (93 executed assertions, 0 failures), Ajv draft-07 schema validation (`2` schemas), a 5-case CSV login matrix, and a `< 500 ms` latency SLA.
- Automated GitHub Actions CI on Node.js 22 with `wait-on` `/health` gating and `npm run report` (`0.547 s` JUnit XML request time / `2931 ms` local runner duration on 2026-11-29), uploading 6 HTML (`htmlextra`) and JUnit XML report artifacts per run.

## Local Usage

```bash
npm install
npm run mock        # Terminal 1: starts Express API on http://localhost:3000
npm run report      # Terminal 2: runs all 3 Newman suites and writes HTML + JUnit XML to /reports
```

Available scripts:

- `npm run mock` — Starts `/mock-api/server.js` on port `3000`.
- `npm run test:auth` — Runs `01-auth-catalog` and exports HTML/JUnit reports.
- `npm run test:e2e` — Runs `02-cart-order-e2e` and exports HTML/JUnit reports.
- `npm run test:matrix` — Runs `03-login-matrix` with `test-data/login-matrix.csv` and exports HTML/JUnit reports.
- `npm test` — Runs `test:auth`, `test:e2e`, and `test:matrix` sequentially.
- `npm run report` — Cleans `reports/` and runs `npm test` to regenerate all HTML and JUnit XML reports.
