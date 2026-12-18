const express = require('express');

const app = express();
const PORT = process.env.PORT || 8080;

const CATEGORIES = ['Electronics', 'Books', 'Clothing', 'Home', 'Sports'];
const SORT_FIELDS = ['name', 'price', 'stock'];

let products = [];
let nextId = 1;

app.use(express.json());

// ---------- validation ----------
function validateField(key, value) {
  switch (key) {
    case 'name':
    case 'brand': {
      const [min, max] = key === 'name' ? [3, 60] : [2, 40];
      if (typeof value !== 'string') return { error: `${key} must be a string` };
      const t = value.trim();
      if (t.length < min || t.length > max)
        return { error: `${key} must be ${min} to ${max} characters` };
      return { value: t };
    }
    case 'category':
      if (typeof value !== 'string' || !CATEGORIES.includes(value))
        return { error: `category must be one of ${CATEGORIES.join(', ')}` };
      return { value };
    case 'price':
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100000)
        return { error: 'price must be a number greater than 0 and at most 100000' };
      return { value };
    case 'stock':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10000)
        return { error: 'stock must be an integer from 0 to 10000' };
      return { value };
    case 'inStock':
      if (typeof value !== 'boolean') return { error: 'inStock must be a boolean' };
      return { value };
  }
}

const FIELDS = ['name', 'brand', 'category', 'price', 'stock', 'inStock'];

function isObject(b) {
  return b !== null && typeof b === 'object' && !Array.isArray(b);
}

// Validate all required fields (POST / PUT)
function validateFull(body) {
  if (!isObject(body)) return { error: 'Request body must be a JSON object' };
  const out = {};
  for (const f of FIELDS) {
    if (!(f in body) || body[f] === undefined) return { error: `${f} is required` };
    const r = validateField(f, body[f]);
    if (r.error) return r;
    out[f] = r.value;
  }
  return { value: out };
}

// Validate only recognised fields that were sent (PATCH)
function validatePartial(body) {
  if (!isObject(body)) return { error: 'Request body must be a JSON object' };
  const out = {};
  for (const f of FIELDS) {
    if (f in body) {
      const r = validateField(f, body[f]);
      if (r.error) return r;
      out[f] = r.value;
    }
  }
  if (Object.keys(out).length === 0) return { error: 'No recognised fields supplied' };
  return { value: out };
}

const bad = (res, msg) => res.status(400).json({ error: msg });
const notFound = (res) => res.status(404).json({ error: 'Record not found' });
const findIndex = (id) => products.findIndex((p) => String(p.id) === String(id));

// ---------- create ----------
app.post('/api/products', (req, res) => {
  const r = validateFull(req.body);
  if (r.error) return bad(res, r.error);
  const record = { id: nextId++, ...r.value };
  products.push(record);
  res.status(201).json(record);
});

// ---------- list ----------
function qStr(v) {
  return typeof v === 'string' ? v : undefined; // arrays / objects are invalid
}

app.get('/api/products', (req, res) => {
  const q = req.query;

  // page / limit
  let page = 1;
  let limit = 10;
  if ('page' in q) {
    const v = qStr(q.page);
    if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1) return bad(res, 'page must be a positive integer');
    page = Number(v);
  }
  if ('limit' in q) {
    const v = qStr(q.limit);
    if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 50)
      return bad(res, 'limit must be a positive integer, maximum 50');
    limit = Number(v);
  }

  // filters
  let category;
  if ('category' in q) {
    const v = qStr(q.category);
    if (v === undefined || !CATEGORIES.includes(v)) return bad(res, 'invalid category');
    category = v;
  }
  let inStock;
  if ('inStock' in q) {
    const v = qStr(q.inStock);
    if (v !== 'true' && v !== 'false') return bad(res, 'inStock must be true or false');
    inStock = v === 'true';
  }
  const num = (name) => {
    const v = qStr(q[name]);
    if (v === undefined || v.trim() === '' || !Number.isFinite(Number(v))) return { error: true };
    return { value: Number(v) };
  };
  let minPrice;
  let maxPrice;
  if ('minPrice' in q) {
    const r = num('minPrice');
    if (r.error) return bad(res, 'minPrice must be a number');
    minPrice = r.value;
  }
  if ('maxPrice' in q) {
    const r = num('maxPrice');
    if (r.error) return bad(res, 'maxPrice must be a number');
    maxPrice = r.value;
  }

  // search
  let search = '';
  if ('search' in q) {
    const v = qStr(q.search);
    if (v === undefined) return bad(res, 'search must be text');
    search = v.trim().toLowerCase();
  }

  // sort / order
  let sort;
  if ('sort' in q) {
    const v = qStr(q.sort);
    if (v === undefined || !SORT_FIELDS.includes(v)) return bad(res, 'sort must be name, price or stock');
    sort = v;
  }
  let order = 'asc';
  if ('order' in q) {
    const v = qStr(q.order);
    if (v !== 'asc' && v !== 'desc') return bad(res, 'order must be asc or desc');
    order = v;
  }

  // filters -> search -> sort -> pagination
  let result = products.filter((p) => {
    if (category !== undefined && p.category !== category) return false;
    if (inStock !== undefined && p.inStock !== inStock) return false;
    if (minPrice !== undefined && p.price < minPrice) return false;
    if (maxPrice !== undefined && p.price > maxPrice) return false;
    return true;
  });

  if (search) {
    result = result.filter(
      (p) => p.name.toLowerCase().includes(search) || p.brand.toLowerCase().includes(search)
    );
  }

  if (sort) {
    const dir = order === 'desc' ? -1 : 1;
    result = result
      .map((p, i) => ({ p, i }))
      .sort((a, b) => {
        let x = a.p[sort];
        let y = b.p[sort];
        if (typeof x === 'string') {
          x = x.toLowerCase();
          y = y.toLowerCase();
        }
        if (x < y) return -1 * dir;
        if (x > y) return 1 * dir;
        return a.i - b.i; // stable: creation order on ties
      })
      .map((o) => o.p);
  }

  const total = result.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const data = result.slice(start, start + limit);

  res.status(200).json({ data, page, limit, total, totalPages });
});

// ---------- read one ----------
app.get('/api/products/:id', (req, res) => {
  const i = findIndex(req.params.id);
  if (i === -1) return notFound(res);
  res.status(200).json(products[i]);
});

// ---------- replace ----------
app.put('/api/products/:id', (req, res) => {
  const i = findIndex(req.params.id);
  if (i === -1) return notFound(res);
  const r = validateFull(req.body);
  if (r.error) return bad(res, r.error);
  products[i] = { id: products[i].id, ...r.value };
  res.status(200).json(products[i]);
});

// ---------- partial update ----------
app.patch('/api/products/:id', (req, res) => {
  const i = findIndex(req.params.id);
  if (i === -1) return notFound(res);
  const r = validatePartial(req.body);
  if (r.error) return bad(res, r.error);
  products[i] = { ...products[i], ...r.value, id: products[i].id };
  res.status(200).json(products[i]);
});

// ---------- delete ----------
app.delete('/api/products/:id', (req, res) => {
  const i = findIndex(req.params.id);
  if (i === -1) return notFound(res);
  products.splice(i, 1);
  res.status(204).end();
});

// ---------- fallbacks ----------
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status === 500 ? 500 : 400).json({
    error: status === 500 ? 'Internal server error' : 'Invalid request body',
  });
});

app.listen(PORT, () => console.log(`Product Catalog API listening on port ${PORT}`));
