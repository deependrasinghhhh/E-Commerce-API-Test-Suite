const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  users,
  products,
  carts,
  orders,
  nextCartId,
  nextOrderId,
  sanitizeUser,
} = require('./data');
const { JWT_SECRET, requireAuth } = require('./middleware/auth');

const app = express();
app.use(express.json());

function parseStrictInt(value, fallback) {
  if (value === undefined) {
    return fallback;
  }
  if (!/^-?\d+$/.test(String(value))) {
    return null;
  }
  return Number.parseInt(String(value), 10);
}

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};

  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    email.trim() === '' ||
    password === ''
  ) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = users.find((candidate) => candidate.email === normalizedEmail);
  const passwordValid = user ? bcrypt.compareSync(password, user.passwordHash) : false;

  if (!user || !passwordValid) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const token = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  return res.status(200).json({
    token,
    user: sanitizeUser(user),
  });
});

app.get('/auth/me', requireAuth, (req, res) => {
  const user = users.find((candidate) => candidate.id === req.user.id);
  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  return res.status(200).json(sanitizeUser(user));
});

app.get('/products', (req, res) => {
  const { category, limit: rawLimit, skip: rawSkip } = req.query;

  const limit = parseStrictInt(rawLimit, 10);
  const skip = parseStrictInt(rawSkip, 0);

  if (limit === null || skip === null || limit < 1 || limit > 100 || skip < 0) {
    return res.status(400).json({ error: 'Invalid pagination parameters' });
  }

  let filtered = products;
  if (typeof category === 'string' && category.trim() !== '') {
    const targetCategory = category.trim().toLowerCase();
    filtered = products.filter((p) => p.category === targetCategory);
  }

  const items = filtered.slice(skip, skip + limit);
  return res.status(200).json({
    items,
    total: filtered.length,
    limit,
    skip,
  });
});

app.all('/products', (req, res) => {
  return res
    .set('Allow', 'GET')
    .status(405)
    .json({ error: `Method ${req.method} not allowed on /products` });
});

app.get('/products/:id', (req, res) => {
  const product = products.find((item) => item.id === req.params.id);
  if (!product) {
    return res.status(404).json({ error: 'Product not found' });
  }
  return res.status(200).json(product);
});

app.post('/carts', requireAuth, (req, res) => {
  const cart = {
    id: nextCartId(),
    userId: req.user.id,
    items: [],
    subtotal: 0,
    totalItems: 0,
    createdAt: new Date().toISOString(),
  };
  carts.set(cart.id, cart);
  return res.status(201).json(cart);
});

app.post('/carts/:id/items', requireAuth, (req, res) => {
  const cart = carts.get(req.params.id);
  if (!cart) {
    return res.status(404).json({ error: 'Cart not found' });
  }

  if (cart.userId !== req.user.id) {
    return res.status(403).json({ error: "Forbidden: cannot access another user's cart" });
  }

  const { productId, quantity } = req.body || {};

  if (typeof productId !== 'string' || productId.trim() === '') {
    return res.status(400).json({ error: 'productId is required' });
  }

  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({ error: 'Quantity must be greater than zero' });
  }

  const product = products.find((item) => item.id === productId);
  if (!product) {
    return res.status(404).json({ error: 'Product not found' });
  }

  const existingItem = cart.items.find((item) => item.productId === product.id);
  if (existingItem) {
    existingItem.quantity += quantity;
    existingItem.lineTotal = existingItem.unitPrice * existingItem.quantity;
  } else {
    cart.items.push({
      productId: product.id,
      name: product.name,
      unitPrice: product.price,
      quantity,
      lineTotal: product.price * quantity,
    });
  }

  cart.subtotal = cart.items.reduce((sum, item) => sum + item.lineTotal, 0);
  cart.totalItems = cart.items.reduce((sum, item) => sum + item.quantity, 0);

  return res.status(200).json(cart);
});

app.get('/carts/:id', requireAuth, (req, res) => {
  const cart = carts.get(req.params.id);
  if (!cart) {
    return res.status(404).json({ error: 'Cart not found' });
  }

  if (cart.userId !== req.user.id) {
    return res.status(403).json({ error: "Forbidden: cannot access another user's cart" });
  }

  return res.status(200).json(cart);
});

app.post('/orders', requireAuth, (req, res) => {
  const { cartId } = req.body || {};
  if (typeof cartId !== 'string' || cartId.trim() === '') {
    return res.status(400).json({ error: 'cartId is required' });
  }

  const cart = carts.get(cartId);
  if (!cart) {
    return res.status(404).json({ error: 'Cart not found' });
  }

  if (cart.userId !== req.user.id) {
    return res.status(403).json({ error: "Forbidden: cannot access another user's cart" });
  }

  if (cart.items.length === 0) {
    return res.status(400).json({ error: 'Cannot create order from an empty cart' });
  }

  const order = {
    id: nextOrderId(),
    userId: req.user.id,
    cartId: cart.id,
    items: cart.items.map((item) => ({ ...item })),
    totalAmount: cart.subtotal,
    status: 'confirmed',
    createdAt: new Date().toISOString(),
  };

  orders.set(order.id, order);
  return res.status(201).json(order);
});

app.get('/orders/:id', requireAuth, (req, res) => {
  const order = orders.get(req.params.id);
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }

  if (order.userId !== req.user.id) {
    return res.status(403).json({ error: "Forbidden: cannot access another user's order" });
  }

  return res.status(200).json(order);
});

app.use((req, res) => {
  return res.status(404).json({ error: 'Route not found' });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  return res.status(500).json({ error: 'Internal server error' });
});

const PORT = Number.parseInt(process.env.PORT || '3000', 10);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Mock API listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
