const bcrypt = require('bcryptjs');

const PASSWORD_HASH = bcrypt.hashSync('Password123!', 10);

const users = [
  {
    id: 'u-1',
    email: 'alice@mockshop.test',
    name: 'Alice Mercer',
    role: 'customer',
    passwordHash: PASSWORD_HASH,
  },
  {
    id: 'u-2',
    email: 'bob@mockshop.test',
    name: 'Bob Patel',
    role: 'customer',
    passwordHash: PASSWORD_HASH,
  },
];

// Prices are stored in integer cents to avoid floating-point rounding errors.
const products = [
  {
    id: 'prod-1',
    sku: 'EL-1001',
    name: 'Wireless Mechanical Keyboard',
    category: 'electronics',
    price: 12900,
    stock: 40,
  },
  {
    id: 'prod-2',
    sku: 'EL-1002',
    name: 'Ergonomic Optical Mouse',
    category: 'electronics',
    price: 5900,
    stock: 60,
  },
  {
    id: 'prod-3',
    sku: 'EL-1003',
    name: '27-Inch 4K Monitor',
    category: 'electronics',
    price: 34900,
    stock: 15,
  },
  {
    id: 'prod-4',
    sku: 'EL-1004',
    name: 'USB-C Multiport Hub',
    category: 'electronics',
    price: 4500,
    stock: 80,
  },
  {
    id: 'prod-5',
    sku: 'EL-1005',
    name: 'Noise-Canceling Headphones',
    category: 'electronics',
    price: 19900,
    stock: 25,
  },
  {
    id: 'prod-6',
    sku: 'AC-2001',
    name: 'Braided USB-C Cable 2m',
    category: 'accessories',
    price: 1900,
    stock: 120,
  },
  {
    id: 'prod-7',
    sku: 'AC-2002',
    name: 'Aluminum Laptop Stand',
    category: 'accessories',
    price: 4900,
    stock: 50,
  },
  {
    id: 'prod-8',
    sku: 'AC-2003',
    name: 'Neoprene Laptop Sleeve 14',
    category: 'accessories',
    price: 2500,
    stock: 75,
  },
  {
    id: 'prod-9',
    sku: 'AC-2004',
    name: 'Desk Cable Organizer',
    category: 'accessories',
    price: 1500,
    stock: 100,
  },
  {
    id: 'prod-10',
    sku: 'AC-2005',
    name: 'Microfiber Screen Cleaning Kit',
    category: 'accessories',
    price: 1200,
    stock: 90,
  },
];

const carts = new Map();
const orders = new Map();

let cartSequence = 1;
let orderSequence = 1;

function nextCartId() {
  const id = `cart-${cartSequence}`;
  cartSequence += 1;
  return id;
}

function nextOrderId() {
  const id = `order-${orderSequence}`;
  orderSequence += 1;
  return id;
}

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

module.exports = {
  users,
  products,
  carts,
  orders,
  nextCartId,
  nextOrderId,
  sanitizeUser,
};
