const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');

const ROOT = path.resolve(__dirname, '..');
const SCHEMAS_DIR = path.join(ROOT, 'schemas');
const TEST_DATA_DIR = path.join(ROOT, 'test-data');
const COLLECTIONS_DIR = path.join(ROOT, 'collections');

const productSchema = JSON.parse(
  fs.readFileSync(path.join(SCHEMAS_DIR, 'product.schema.json'), 'utf8')
);
const cartSchema = JSON.parse(
  fs.readFileSync(path.join(SCHEMAS_DIR, 'cart.schema.json'), 'utf8')
);
const expiredToken = fs
  .readFileSync(path.join(TEST_DATA_DIR, 'expired-token.txt'), 'utf8')
  .trim();

// Verify schemas compile cleanly with Ajv before embedding.
const ajv = new Ajv({ allErrors: true });
ajv.compile(productSchema);
ajv.compile(cartSchema);

function toLines(fnBody) {
  const lines = fnBody.replace(/^\n/, '').trimEnd().split('\n');
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => line.match(/^ */)[0].length);
  const minIndent = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(minIndent));
}

function buildUrl(rawPath) {
  const [pathname, queryString] = rawPath.split('?');
  const segments = pathname.split('/').filter(Boolean);
  const url = {
    raw: `{{baseUrl}}${rawPath}`,
    host: ['{{baseUrl}}'],
    path: segments,
  };
  if (queryString) {
    url.query = queryString.split('&').map((pair) => {
      const [key, value = ''] = pair.split('=');
      return { key, value };
    });
  }
  return url;
}

function makeRequest({ name, method, path: rawPath, headers = [], body = null, prerequest = null, test = '' }) {
  const item = {
    name,
    event: [],
    request: {
      method,
      header: headers,
      url: buildUrl(rawPath),
    },
    response: [],
  };

  if (body !== null) {
    item.request.header = [
      { key: 'Content-Type', value: 'application/json' },
      ...headers,
    ];
    item.request.body = {
      mode: 'raw',
      raw: typeof body === 'string' ? body : JSON.stringify(body, null, 2),
    };
  }

  if (prerequest) {
    item.event.push({
      listen: 'prerequest',
      script: { type: 'text/javascript', exec: toLines(prerequest) },
    });
  }

  if (test) {
    item.event.push({
      listen: 'test',
      script: { type: 'text/javascript', exec: toLines(test) },
    });
  }

  return item;
}

function bearerHeader(tokenVar = '{{token}}') {
  return [{ key: 'Authorization', value: `Bearer ${tokenVar}` }];
}

function collectionGuardEvents() {
  return [
    {
      listen: 'test',
      script: {
        type: 'text/javascript',
        exec: toLines(`
          pm.test('Response status is not 5xx', function () {
            pm.expect(pm.response.code, 'Unexpected 5xx server error').to.be.below(500);
          });

          pm.test('Response time is under configured SLA', function () {
            const maxMs = Number(pm.environment.get('maxResponseTimeMs')) || 500;
            pm.expect(pm.response.responseTime).to.be.below(maxMs);
          });
        `),
      },
    },
  ];
}

function makeCollection({ name, description, variables, items }) {
  return {
    info: {
      name,
      description,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: variables.map(([key, value]) => ({ key, value, type: 'string' })),
    event: collectionGuardEvents(),
    item: items,
  };
}

const collection01 = makeCollection({
  name: '01 - Auth & Product Catalog',
  description: 'Health, JWT authentication guards, catalog filtering/pagination, and method/not-found rules.',
  variables: [
    ['token', ''],
    ['expiredToken', expiredToken],
    ['productSchema', JSON.stringify(productSchema)],
  ],
  items: [
    makeRequest({
      name: 'GET /health - Service Health',
      method: 'GET',
      path: '/health',
      test: `
        pm.test('Health check returns 200 with ok status', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.status).to.eql('ok');
          pm.expect(body.uptime).to.be.a('number');
        });
      `,
    }),
    makeRequest({
      name: 'POST /auth/login - Valid Primary User',
      method: 'POST',
      path: '/auth/login',
      body: { email: 'alice@mockshop.test', password: 'Password123!' },
      test: `
        pm.test('Login succeeds with 200 and returns JWT', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.token).to.be.a('string').and.not.be.empty;
          pm.expect(body.user.email).to.eql('alice@mockshop.test');
          pm.expect(body.user).to.not.have.property('passwordHash');
          pm.collectionVariables.set('token', body.token);
        });
      `,
    }),
    makeRequest({
      name: 'GET /auth/me - Valid Token',
      method: 'GET',
      path: '/auth/me',
      headers: bearerHeader('{{token}}'),
      test: `
        pm.test('Returns authenticated user profile without passwordHash', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.id).to.eql('u-1');
          pm.expect(body.email).to.eql('alice@mockshop.test');
          pm.expect(body.role).to.eql('customer');
          pm.expect(body).to.not.have.property('passwordHash');
        });
      `,
    }),
    makeRequest({
      name: 'GET /auth/me - Missing Token Returns 401',
      method: 'GET',
      path: '/auth/me',
      test: `
        pm.test('Missing token returns 401', function () {
          pm.response.to.have.status(401);
          const body = pm.response.json();
          pm.expect(body.error).to.eql('Authentication required');
        });
      `,
    }),
    makeRequest({
      name: 'GET /auth/me - Malformed Token Returns 401',
      method: 'GET',
      path: '/auth/me',
      headers: bearerHeader('not.a.valid.jwt.token'),
      test: `
        pm.test('Malformed token returns 401', function () {
          pm.response.to.have.status(401);
          const body = pm.response.json();
          pm.expect(body.error).to.eql('Invalid or expired token');
        });
      `,
    }),
    makeRequest({
      name: 'GET /auth/me - Expired Pre-Signed Token Returns 401',
      method: 'GET',
      path: '/auth/me',
      headers: bearerHeader('{{expiredToken}}'),
      test: `
        pm.test('Expired token returns 401', function () {
          pm.response.to.have.status(401);
          const body = pm.response.json();
          pm.expect(body.error).to.eql('Invalid or expired token');
        });
      `,
    }),
    makeRequest({
      name: 'GET /products - Default Seeded Catalog (Exact 10)',
      method: 'GET',
      path: '/products',
      test: `
        pm.test('Returns 200 with exact seeded total of 10 products', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.total).to.eql(10);
          pm.expect(body.items).to.have.lengthOf(10);
          pm.expect(body.limit).to.eql(10);
          pm.expect(body.skip).to.eql(0);
        });

        pm.test('All catalog items match product.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('productSchema')));
          const { items } = pm.response.json();
          items.forEach((item, idx) => {
            const valid = validate(item);
            pm.expect(valid, 'Item ' + idx + ': ' + ajv.errorsText(validate.errors)).to.be.true;
          });
        });
      `,
    }),
    makeRequest({
      name: 'GET /products - Filter Electronics With Pagination (Exact 3 of 5)',
      method: 'GET',
      path: '/products?category=electronics&limit=3&skip=1',
      test: `
        pm.test('Returns exact 3 electronics items from total 5 starting at prod-2', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.total).to.eql(5);
          pm.expect(body.limit).to.eql(3);
          pm.expect(body.skip).to.eql(1);
          pm.expect(body.items).to.have.lengthOf(3);
          pm.expect(body.items.map((p) => p.id)).to.eql(['prod-2', 'prod-3', 'prod-4']);
          body.items.forEach((p) => pm.expect(p.category).to.eql('electronics'));
        });

        pm.test('Filtered products match product.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('productSchema')));
          const { items } = pm.response.json();
          items.forEach((item, idx) => {
            const valid = validate(item);
            pm.expect(valid, 'Item ' + idx + ': ' + ajv.errorsText(validate.errors)).to.be.true;
          });
        });
      `,
    }),
    makeRequest({
      name: 'GET /products/prod-1 - Single Product Detail',
      method: 'GET',
      path: '/products/prod-1',
      test: `
        pm.test('Returns 200 with prod-1 details in integer cents', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.id).to.eql('prod-1');
          pm.expect(body.price).to.eql(12900);
        });

        pm.test('Product detail matches product.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('productSchema')));
          const valid = validate(pm.response.json());
          pm.expect(valid, ajv.errorsText(validate.errors)).to.be.true;
        });
      `,
    }),
    makeRequest({
      name: 'GET /products/prod-999 - Unknown Product Returns 404',
      method: 'GET',
      path: '/products/prod-999',
      test: `
        pm.test('Unknown product returns 404', function () {
          pm.response.to.have.status(404);
          pm.expect(pm.response.json().error).to.eql('Product not found');
        });
      `,
    }),
    makeRequest({
      name: 'POST /products - Unsupported Method Returns 405',
      method: 'POST',
      path: '/products',
      body: {},
      test: `
        pm.test('Unsupported method on /products returns 405 with Allow: GET', function () {
          pm.response.to.have.status(405);
          pm.expect(pm.response.headers.get('Allow')).to.include('GET');
        });
      `,
    }),
  ],
});

const collection02 = makeCollection({
  name: '02 - Cart & Order E2E',
  description: 'End-to-end chained flow capturing token, productId, price, cartId, and orderId with negative & ownership checks.',
  variables: [
    ['token', ''],
    ['secondaryToken', ''],
    ['productId', ''],
    ['price', ''],
    ['cartId', ''],
    ['orderId', ''],
    ['productSchema', JSON.stringify(productSchema)],
    ['cartSchema', JSON.stringify(cartSchema)],
  ],
  items: [
    makeRequest({
      name: 'POST /auth/login - Capture Primary Token',
      method: 'POST',
      path: '/auth/login',
      body: { email: 'alice@mockshop.test', password: 'Password123!' },
      test: `
        pm.test('Primary login succeeds and captures token', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.token).to.be.a('string').and.not.be.empty;
          pm.expect(body.user.id).to.eql('u-1');
          pm.collectionVariables.set('token', body.token);
        });
      `,
    }),
    makeRequest({
      name: 'POST /auth/login - Capture Secondary User Token',
      method: 'POST',
      path: '/auth/login',
      body: { email: 'bob@mockshop.test', password: 'Password123!' },
      test: `
        pm.test('Secondary user login succeeds and captures secondaryToken', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.token).to.be.a('string').and.not.be.empty;
          pm.expect(body.user.id).to.eql('u-2');
          pm.collectionVariables.set('secondaryToken', body.token);
        });
      `,
    }),
    makeRequest({
      name: 'GET /products - Capture productId and Integer Price',
      method: 'GET',
      path: '/products?limit=2&skip=0',
      test: `
        pm.test('Returns exact 2 products and captures productId & integer price', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.items).to.have.lengthOf(2);
          const first = body.items[0];
          pm.expect(first.price).to.be.a('number').and.satisfy(Number.isInteger);
          pm.collectionVariables.set('productId', first.id);
          pm.collectionVariables.set('price', String(first.price));
        });

        pm.test('Captured product matches product.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('productSchema')));
          const valid = validate(pm.response.json().items[0]);
          pm.expect(valid, ajv.errorsText(validate.errors)).to.be.true;
        });
      `,
    }),
    makeRequest({
      name: 'POST /carts - Create Cart & Capture cartId',
      method: 'POST',
      path: '/carts',
      headers: bearerHeader('{{token}}'),
      body: {},
      test: `
        pm.test('Creates empty cart with 201 and captures cartId', function () {
          pm.response.to.have.status(201);
          const body = pm.response.json();
          pm.expect(body.id).to.be.a('string').and.not.be.empty;
          pm.expect(body.items).to.have.lengthOf(0);
          pm.expect(body.subtotal).to.eql(0);
          pm.collectionVariables.set('cartId', body.id);
        });

        pm.test('Created cart matches cart.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('cartSchema')));
          const valid = validate(pm.response.json());
          pm.expect(valid, ajv.errorsText(validate.errors)).to.be.true;
        });
      `,
    }),
    makeRequest({
      name: 'POST /carts/{{cartId}}/items - Quantity Zero Returns 400',
      method: 'POST',
      path: '/carts/{{cartId}}/items',
      headers: bearerHeader('{{token}}'),
      body: { productId: '{{productId}}', quantity: 0 },
      test: `
        pm.test('Quantity of zero returns 400', function () {
          pm.response.to.have.status(400);
          pm.expect(pm.response.json().error).to.eql('Quantity must be greater than zero');
        });
      `,
    }),
    makeRequest({
      name: 'POST /carts/{{cartId}}/items - Unknown Product Returns 404',
      method: 'POST',
      path: '/carts/{{cartId}}/items',
      headers: bearerHeader('{{token}}'),
      body: { productId: 'prod-unknown', quantity: 1 },
      test: `
        pm.test('Unknown product returns 404', function () {
          pm.response.to.have.status(404);
          pm.expect(pm.response.json().error).to.eql('Product not found');
        });
      `,
    }),
    makeRequest({
      name: 'POST /carts/{{cartId}}/items - Add Quantity 2',
      method: 'POST',
      path: '/carts/{{cartId}}/items',
      headers: bearerHeader('{{token}}'),
      body: { productId: '{{productId}}', quantity: 2 },
      test: `
        pm.test('Adds item to cart and computes exact integer-cent subtotal', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          const unitPrice = Number(pm.collectionVariables.get('price'));
          pm.expect(body.totalItems).to.eql(2);
          pm.expect(body.subtotal).to.eql(unitPrice * 2);
          pm.expect(body.items).to.have.lengthOf(1);
          pm.expect(body.items[0].lineTotal).to.eql(unitPrice * 2);
        });

        pm.test('Updated cart matches cart.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('cartSchema')));
          const valid = validate(pm.response.json());
          pm.expect(valid, ajv.errorsText(validate.errors)).to.be.true;
        });
      `,
    }),
    makeRequest({
      name: 'GET /carts/{{cartId}} - Retrieve Cart As Owner',
      method: 'GET',
      path: '/carts/{{cartId}}',
      headers: bearerHeader('{{token}}'),
      test: `
        pm.test('Owner retrieves cart with 200 and matching line item', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          pm.expect(body.id).to.eql(pm.collectionVariables.get('cartId'));
          pm.expect(body.items[0].productId).to.eql(pm.collectionVariables.get('productId'));
        });

        pm.test('Retrieved cart matches cart.schema.json', function () {
          const Ajv = require('ajv');
          const ajv = new Ajv({ allErrors: true });
          const validate = ajv.compile(JSON.parse(pm.collectionVariables.get('cartSchema')));
          const valid = validate(pm.response.json());
          pm.expect(valid, ajv.errorsText(validate.errors)).to.be.true;
        });
      `,
    }),
    makeRequest({
      name: 'GET /carts/{{cartId}} - Secondary User Access Returns 403',
      method: 'GET',
      path: '/carts/{{cartId}}',
      headers: bearerHeader('{{secondaryToken}}'),
      test: `
        pm.test('Another user reading cart returns 403 Forbidden', function () {
          pm.response.to.have.status(403);
          pm.expect(pm.response.json().error).to.eql("Forbidden: cannot access another user's cart");
        });
      `,
    }),
    makeRequest({
      name: 'POST /orders - Checkout Cart & Capture orderId',
      method: 'POST',
      path: '/orders',
      headers: bearerHeader('{{token}}'),
      body: { cartId: '{{cartId}}' },
      test: `
        pm.test('Creates order with 201 and exact integer-cent totalAmount', function () {
          pm.response.to.have.status(201);
          const body = pm.response.json();
          const unitPrice = Number(pm.collectionVariables.get('price'));
          pm.expect(body.id).to.be.a('string').and.not.be.empty;
          pm.expect(body.status).to.eql('confirmed');
          pm.expect(body.totalAmount).to.eql(unitPrice * 2);
          pm.collectionVariables.set('orderId', body.id);
        });
      `,
    }),
    makeRequest({
      name: 'GET /orders/{{orderId}} - Verify Created Order',
      method: 'GET',
      path: '/orders/{{orderId}}',
      headers: bearerHeader('{{token}}'),
      test: `
        pm.test('Returns created order matching cartId and exact integer totalAmount', function () {
          pm.response.to.have.status(200);
          const body = pm.response.json();
          const unitPrice = Number(pm.collectionVariables.get('price'));
          pm.expect(body.id).to.eql(pm.collectionVariables.get('orderId'));
          pm.expect(body.cartId).to.eql(pm.collectionVariables.get('cartId'));
          pm.expect(body.items).to.have.lengthOf(1);
          pm.expect(body.totalAmount).to.eql(unitPrice * 2);
        });
      `,
    }),
  ],
});

const collection03 = makeCollection({
  name: '03 - Data-Driven Login Matrix',
  description: 'Data-driven POST /auth/login suite powered by test-data/login-matrix.csv.',
  variables: [['loginPayload', '{}']],
  items: [
    makeRequest({
      name: 'POST /auth/login - {{caseName}}',
      method: 'POST',
      path: '/auth/login',
      body: '{{loginPayload}}',
      prerequest: `
        const payload = {
          email: pm.iterationData.get('email') || '',
          password: pm.iterationData.get('password') || '',
        };
        pm.collectionVariables.set('loginPayload', JSON.stringify(payload));
      `,
      test: `
        const expectedStatus = Number(pm.iterationData.get('expectedStatus'));
        const expectedError = pm.iterationData.get('expectedError') || '';
        const caseName = pm.iterationData.get('caseName');

        pm.test('Status matches expectedStatus (' + expectedStatus + ') for ' + caseName, function () {
          pm.response.to.have.status(expectedStatus);
        });

        pm.test('Response contract matches expected outcome for ' + caseName, function () {
          const body = pm.response.json();
          if (expectedStatus === 200) {
            pm.expect(body.token).to.be.a('string').and.not.be.empty;
            pm.expect(body.user.email).to.eql(pm.iterationData.get('email'));
          } else {
            pm.expect(body.error).to.eql(expectedError);
          }
        });
      `,
    }),
  ],
});

fs.mkdirSync(COLLECTIONS_DIR, { recursive: true });

const outputs = [
  ['01-auth-catalog.postman_collection.json', collection01],
  ['02-cart-order-e2e.postman_collection.json', collection02],
  ['03-login-matrix.postman_collection.json', collection03],
];

for (const [filename, collection] of outputs) {
  const outPath = path.join(COLLECTIONS_DIR, filename);
  fs.writeFileSync(outPath, JSON.stringify(collection, null, 2) + '\n', 'utf8');
  console.log(`Generated ${path.relative(ROOT, outPath)} (${collection.item.length} requests)`);
}
