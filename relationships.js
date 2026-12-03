// The bundled graph is a partial collection index, not a complete genealogy.
const relationCache = new Map();
const relationRequests = new Map();
const relationKey = (id, chain = network) => `${chain}:${id}`;
const uniqueIds = ids => [...new Set(ids)].filter(id => typeof id === 'string' && /^[0-9a-f]{64}i\d+$/i.test(id));
async function readRelationPages(base, id, kind, fetcher = fetch) {
  const ids = new Set();
  let page = 0;
  while (true) {
    const response = await fetcher(`${base}/r/${kind}/${encodeURIComponent(id)}/${page}`, {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error(`${kind} request failed (${response.status})`);
    const data = await response.json();
    if (!Array.isArray(data.ids) || typeof data.more !== 'boolean') throw new Error(`Invalid ${kind} response`);
    const before = ids.size;
    uniqueIds(data.ids).forEach(value => ids.add(value));
    if (!data.more) return [...ids];
    if (ids.size === before) throw new Error(`Repeated ${kind} page`);
    page++;
  }
}
async function loadRelationships(id, chain = network) {
  const key = relationKey(id, chain);
  if (relationCache.has(key)) return relationCache.get(key);
  const saved = chain === network ? getActiveGraph()?.nodes?.[id] : null;
  if (saved?.relationshipsVerifiedAt && Date.now() - Date.parse(saved.relationshipsVerifiedAt) < 86400000) {
    const verified = {parents: saved.parents, children: saved.children, parentsComplete: true, childrenComplete: true, source: 'ord.net', checkedAt: saved.relationshipsVerifiedAt};
    relationCache.set(key,verified);
    return verified;
  }
  if (relationRequests.has(key)) return relationRequests.get(key);
  const base = chain === 'fractals' ? 'https://ordinals.fractalbitcoin.io' : 'https://ordinals.com';
  const request = Promise.allSettled([
    readRelationPages(base, id, 'parents'),
    readRelationPages(base, id, 'children')
  ]).then(([parents, children]) => {
    const result = {
      parents: parents.status === 'fulfilled' ? parents.value : null,
      children: children.status === 'fulfilled' ? children.value : null,
      parentsComplete: parents.status === 'fulfilled',
      source: 'ordinals.com',
      checkedAt: new Date().toISOString(),
      childrenComplete: children.status === 'fulfilled'
    };
    // Do not cache failures as empty families; another selection can retry them.
    if (result.parentsComplete && result.childrenComplete) relationCache.set(key,result);
    return result;
  }).finally(()=>relationRequests.delete(key));
  relationRequests.set(key,request);
  return request;
}
function localRelationships(id) {
  const graph = getActiveGraph()?.nodes || {};
  const parents = uniqueIds([...(graph[id]?.parents || []), ...Object.keys(graph).filter(parent => graph[parent].children?.includes(id))]);
  return {parents, children: uniqueIds(graph[id]?.children || [])};
}
function applyRelationships(data, relations) {
  const fallback = localRelationships(data.id);
  return {...data,
    parents: relations.parents ?? uniqueIds([...(data.parents || []), ...fallback.parents]),
    children: relations.children ?? uniqueIds([...(data.children || []), ...fallback.children]),
    parentsComplete: relations.parentsComplete,
    childrenComplete: relations.childrenComplete
  };
}
