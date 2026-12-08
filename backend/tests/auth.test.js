const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createContext, SECRET, USERS } = require('./helpers');

let ctx;
beforeEach(() => { ctx = createContext(); });
afterEach(() => ctx.close());

describe('Login and token handling', () => {
  test('health check works without login', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  test.each([
    ['clerk1', 'clerk123', 'clerk', null],
    ['owner1', 'owner123', 'owner', null],
    ['trader1', 'trader123', 'trader', 1],
  ])('A0 valid login %s returns token and the right role', async (username, password, role, trader_id) => {
    const res = await ctx.api(null).post('/auth/login', { username, password });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({ username, role, trader_id });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i); // hash must never leak
  });

  test('A1 wrong password -> 401', async () => {
    const res = await ctx.api(null).post('/auth/login', { username: 'clerk1', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong username or password');
  });

  test('unknown username -> 401 (same message, no user enumeration)', async () => {
    const res = await ctx.api(null).post('/auth/login', { username: 'nobody', password: 'x' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong username or password');
  });

  test('empty username and password -> 401', async () => {
    const res = await ctx.api(null).post('/auth/login', { username: '', password: '' });
    expect(res.status).toBe(401);
  });

  test('SQL injection attempt in login is rejected', async () => {
    const a = await ctx.api(null).post('/auth/login', { username: "clerk1' OR '1'='1", password: 'x' });
    const b = await ctx.api(null).post('/auth/login', { username: 'clerk1', password: "' OR '1'='1" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
  });

  test('A2 no token -> 401 Login required', async () => {
    const res = await ctx.api(null).get('/lots');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Login required');
  });

  test('wrong Authorization scheme -> 401', async () => {
    const res = await request(ctx.app).get('/api/lots').set('Authorization', 'Token abc');
    expect(res.status).toBe(401);
  });

  test('garbage token -> 401', async () => {
    const res = await request(ctx.app).get('/api/lots').set('Authorization', 'Bearer not.a.token');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid or expired token');
  });

  test('token signed with a different secret -> 401', async () => {
    const forged = jwt.sign(USERS.owner, 'some-other-secret');
    const res = await request(ctx.app).get('/api/events/verify').set('Authorization', 'Bearer ' + forged);
    expect(res.status).toBe(401);
  });

  test('expired token -> 401', async () => {
    const expired = jwt.sign(USERS.clerk, SECRET, { expiresIn: -10 });
    const res = await request(ctx.app).get('/api/lots').set('Authorization', 'Bearer ' + expired);
    expect(res.status).toBe(401);
  });

  test('token payload with role changed but not re-signed is rejected', async () => {
    const [h, p, s] = ctx.tokens.trader.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    payload.role = 'owner';
    const tampered = [h, Buffer.from(JSON.stringify(payload)).toString('base64url'), s].join('.');
    const res = await request(ctx.app).get('/api/events/verify').set('Authorization', 'Bearer ' + tampered);
    expect(res.status).toBe(401);
  });

  test('login token lasts 8 hours', async () => {
    const res = await ctx.api(null).post('/auth/login', { username: 'clerk1', password: 'clerk123' });
    const { iat, exp } = jwt.decode(res.body.token);
    expect(exp - iat).toBe(8 * 3600);
  });

  test('GET /auth/me returns the logged-in user', async () => {
    const res = await ctx.api('trader').get('/auth/me');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ username: 'trader1', role: 'trader', trader_id: 1 });
  });
});

// Who may call what (README section 4). A trader must get 403 on every staff action.
const STAFF = [
  ['GET', '/traders'], ['POST', '/traders'], ['POST', '/lots'], ['POST', '/readings'],
  ['POST', '/readings/csv'], ['GET', '/readings?chamber_id=1'], ['POST', '/bills'], ['POST', '/payments'],
  ['POST', '/gatepass/check'], ['POST', '/gatepass/issue'],
];
describe('Role-based access', () => {
  test.each(STAFF)('A3 trader is forbidden: %s %s', async (method, path) => {
    const r = ctx.api('trader').raw(method.toLowerCase(), path);
    const res = method === 'POST' ? await r.send({}) : await r;
    expect(res.status).toBe(403);
  });

  test.each(STAFF)('clerk and owner are allowed (not 401/403): %s %s', async (method, path) => {
    for (const role of ['clerk', 'owner']) {
      const r = ctx.api(role).raw(method.toLowerCase(), path);
      const res = method === 'POST' ? await r.send({}) : await r;
      expect([401, 403]).not.toContain(res.status);
    }
  });

  test.each(STAFF)('no token is rejected with 401: %s %s', async (method, path) => {
    const r = ctx.api(null).raw(method.toLowerCase(), path);
    const res = method === 'POST' ? await r.send({}) : await r;
    expect(res.status).toBe(401);
  });

  test('F5-4 clerk cannot verify history, owner can', async () => {
    expect((await ctx.api('clerk').get('/events/verify')).status).toBe(403);
    expect((await ctx.api('trader').get('/events/verify')).status).toBe(403);
    expect((await ctx.api('owner').get('/events/verify')).status).toBe(200);
  });

  test('trader can view crops and chambers', async () => {
    expect((await ctx.api('trader').get('/crops')).status).toBe(200);
    expect((await ctx.api('trader').get('/chambers')).status).toBe(200);
  });

  test('trader sees only own lots in the list', async () => {
    ctx.insertLot({ trader_id: 2, crop_id: 3, chamber_id: 1, crates: 10, value: 10000 });
    const res = await ctx.api('trader').get('/lots');
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body.every((l) => l.trader_id === 1)).toBe(true);
    const staff = await ctx.api('clerk').get('/lots');
    expect(staff.body.length).toBe(2);
  });

  test('trader cannot open another trader\'s lot, history, exposure, spoilage report', async () => {
    const other = ctx.insertLot({ trader_id: 2, crop_id: 3, chamber_id: 1, crates: 10, value: 10000 });
    for (const p of [`/lots/${other}`, `/lots/${other}/history`, `/lots/${other}/exposure`, `/reports/spoilage/${other}`]) {
      const res = await ctx.api('trader').get(p);
      expect([p, res.status, res.body.error]).toEqual([p, 403, 'Not your lot']);
    }
  });

  test('A4 trader cannot read another trader\'s balance or settlement', async () => {
    const bal = await ctx.api('trader').get('/traders/2/balance');
    expect(bal.status).toBe(403);
    expect(bal.body.error).toBe('Not your account');
    const rep = await ctx.api('trader').get('/reports/settlement/2');
    expect(rep.status).toBe(403);
    expect(rep.body.error).toBe('Not your account');
  });

  test('trader can read own lot, balance and settlement', async () => {
    expect((await ctx.api('trader').get('/lots/1')).status).toBe(200);
    expect((await ctx.api('trader').get('/traders/1/balance')).status).toBe(200);
    expect((await ctx.api('trader').get('/reports/settlement/1')).status).toBe(200);
  });
});
