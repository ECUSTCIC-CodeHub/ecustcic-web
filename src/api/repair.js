const BASE = '/api/repair';

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, options);
  const data = await res.json().catch(() => ({ ret: 1, msg: '响应解析失败' }));
  if (!res.ok || data.ret !== 0) {
    const err = new Error(data.msg || `请求失败 (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function buildQuery(params) {
  const search = new URLSearchParams();
  Object.keys(params).forEach(key => {
    const value = params[key];
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, value);
    }
  });
  const query = search.toString();
  return query ? `?${query}` : '';
}

function requireToken(token) {
  if (typeof token !== 'string' || !token) {
    return Promise.reject(new Error('管理员凭证无效，请重新登录后再试'));
  }
  return null;
}

export function fetchRepairChallenge() {
  return request('/challenge').then(res => res.data);
}

export function submitRepairOrder(payload) {
  return request('/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(res => res.data);
}

export function getRepairOrders(options = {}) {
  const invalid = requireToken(options.token);
  if (invalid) return invalid;
  const query = buildQuery({
    status: options.status,
    keyword: options.keyword,
    from: options.from,
    to: options.to,
    limit: options.limit,
    offset: options.offset,
  });
  return request(`/list${query}`, { headers: authHeaders(options.token) })
    .then(res => res.data);
}

export function updateRepairOrder(order = {}, token) {
  const invalid = requireToken(token);
  if (invalid) return invalid;
  return request('/update', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify({
      id: order.id,
      status: order.status,
      staffNote: order.staffNote,
    }),
  }).then(res => res.data);
}

export function batchUpdateRepairOrders({ ids = [], status } = {}, token) {
  const invalid = requireToken(token);
  if (invalid) return invalid;
  return request('/batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify({ ids, status }),
  }).then(res => res.data);
}

export function batchDeleteRepairOrders(ids = [], token) {
  const invalid = requireToken(token);
  if (invalid) return invalid;
  const query = ids.length ? `?ids=${ids.join(',')}` : '';
  return request(`/batch${query}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  }).then(res => res.data);
}

export function deleteRepairOrder(id, token) {
  const invalid = requireToken(token);
  if (invalid) return invalid;
  return request(`/detail${buildQuery({ id })}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  }).then(() => undefined);
}
