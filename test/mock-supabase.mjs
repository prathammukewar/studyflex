// A small Supabase for the sync tests: password sign-in and the two
// table routes sync.js uses, in memory, on a random port. It copies the
// habits of the real thing that have caused bugs: at most 1000 rows per
// request, object keys handed back in a different order, and no access
// for signed-in users until the tables have been granted to them.

import { createServer } from 'node:http';

const reorder = x => (Array.isArray(x) ? x.map(reorder)
  : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map(k => [k, reorder(x[k])]))
    : x);

export function startMock({ granted = true } = {}) {
  const users = {};   // email -> {password, id}
  const tokens = {};  // access_token -> user id
  const logs = [];    // {seq, user_id, k, entry}
  const states = {};  // user_id -> {updated_at, data}
  const calls = [];
  let seq = 0, tokenN = 0;

  function session(id, email) {
    const access = `tok-${++tokenN}`;
    tokens[access] = id;
    return {
      access_token: access, refresh_token: `ref-${id}`, token_type: 'bearer',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id, email },
    };
  }

  const server = createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const send = (code, data) => {
        res.writeHead(code, { 'content-type': 'application/json',
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
          'access-control-allow-headers': 'apikey, authorization, content-type, prefer' });
        res.end(data === undefined ? '' : JSON.stringify(data));
      };
      if (req.method === 'OPTIONS') return send(204);
      calls.push(`${req.method} ${url.pathname}`);
      const data = body ? JSON.parse(body) : null;
      const grant = url.searchParams.get('grant_type');

      if (url.pathname === '/auth/v1/signup') {
        if (users[data.email]) return send(400, { msg: 'User already registered' });
        const id = `user-${Object.keys(users).length + 1}`;
        users[data.email] = { password: data.password, id };
        return send(200, session(id, data.email));
      }
      if (url.pathname === '/auth/v1/token' && grant === 'password') {
        const u = users[data.email];
        if (!u || u.password !== data.password) return send(400, { msg: 'Invalid login credentials' });
        return send(200, session(u.id, data.email));
      }
      if (url.pathname === '/auth/v1/token' && grant === 'refresh_token') {
        return send(200, session(data.refresh_token.replace('ref-', ''), 'refreshed'));
      }

      const uid = tokens[(req.headers.authorization || '').replace('Bearer ', '')];
      if (!uid) return send(401, { message: 'no token' });
      if (!granted) return send(403, { code: '42501', message: `permission denied for table ${url.pathname.split('/').pop()}` });

      if (url.pathname === '/rest/v1/sf_logs' && req.method === 'GET') {
        const after = Number((url.searchParams.get('seq') || 'gt.0').replace('gt.', ''));
        const limit = Math.min(1000, Number(url.searchParams.get('limit') || 1000));
        return send(200, logs.filter(r => r.user_id === uid && r.seq > after).slice(0, limit)
          .map(r => ({ seq: r.seq, k: r.k, entry: reorder(r.entry) })));
      }
      if (url.pathname === '/rest/v1/sf_logs' && req.method === 'POST') {
        const have = new Set(logs.filter(r => r.user_id === uid).map(r => r.k));
        for (const row of data) if (!have.has(row.k)) logs.push({ seq: ++seq, user_id: uid, k: row.k, entry: row.entry });
        return send(201);
      }
      if (url.pathname === '/rest/v1/sf_state' && req.method === 'GET') {
        return send(200, states[uid] ? [{ ...states[uid], data: reorder(states[uid].data) }] : []);
      }
      if (url.pathname === '/rest/v1/sf_state' && req.method === 'POST') {
        states[uid] = { updated_at: data[0].updated_at, data: data[0].data };
        return send(201);
      }
      send(404, { message: `no route ${req.method} ${url.pathname}` });
    });
  });

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => server.close(),
      calls,
    }));
  });
}
