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

## Test Coverage

**93 assertions executed across 27 requests (Newman), 0 failed** (`23` distinct requests across `3` collections, measured in local `npm run report` run on `2026-11-29` against `http://localhost:3000`):

| Collection | Distinct Requests | Iterations | Executed Requests | Assertions Executed (Newman) | Passed | Failed | Run Duration *(from local run on 2026-11-29)* |
|---|---:|---:|---:|---:|---:|---:|---:|
| `01-auth-catalog` | 11 | 1 | 11 | 36 | 36 | 0 | 1188 ms |
| `02-cart-order-e2e` | 11 | 1 | 11 | 37 | 37 | 0 | 1216 ms |
| `03-login-matrix` *(CSV x5)* | 1 | 5 | 5 | 20 | 20 | 0 | 527 ms |
| **Total** | **23** | **7** | **27** | **93** | **93** | **0** | **2931 ms** |

*Note: Each run exports HTML (`newman-reporter-htmlextra`) and JUnit XML reports to `reports/` (which GitHub Actions uploads as the `newman-reports` artifact). The generated `reports/02-cart-order-e2e.html` dashboard was also inspected in Chrome (`11` requests, `37` assertions, `0` failed tests).*

### Covered Rules & Contracts

- **Authentication & JWT Guards**: `200` profile without `passwordHash`; `401` on missing, malformed, and pre-signed expired JWT (`test-data/expired-token.txt`); `400` on empty login fields; uniform `401` message (`"Invalid email or password"`) across wrong password, unknown user, and SQL-injection scenarios in `test-data/login-matrix.csv` (`5` scenarios).
- **Catalog & HTTP Semantics**: Exact seeded counts (`10` total products across `electronics` and `accessories`, `3` of `5` filtered electronics items), `404` on unknown product, `405` with `Allow: GET` on unsupported `/products` methods.
- **Cart, Order & Ownership**: Chained collection variables (`token`, `secondaryToken`, `productId`, `price`, `cartId`, `orderId`), integer-cent price arithmetic, `400` on `quantity <= 0`, `404` on unknown product, `403` when accessing another user's cart.
- **Global Guards & Ajv Schemas**: Collection-level `5xx` failure guard and configurable `< 500 ms` latency SLA (`maxResponseTimeMs`), plus Ajv draft-07 schema validation against `schemas/product.schema.json` and `schemas/cart.schema.json` (`2` schemas).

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
