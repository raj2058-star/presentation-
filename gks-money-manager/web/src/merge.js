// Pure conflict rules, kept free of Firebase so they can be tested directly.
//
// A record's "content" is plain JSON. In the cloud it also carries:
//   updatedAt  when a person last edited it (device clock, never running backwards)
//   rev        goes up by one with every cloud write; the security rules enforce this
//   deleted    a deletion is a marked record, so it can always be brought back
//   device, syncedAt
const META = ['updatedAt', 'rev', 'deleted', 'device', 'syncedAt'];
const isMap = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (isMap(v)) return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
export const same = (a, b) => stable(a) === stable(b);
export const contentOf = doc => Object.fromEntries(Object.entries(doc).filter(([k]) => !META.includes(k)));

// Field by field: whichever side changed a field keeps it; if both did, the later edit wins.
export function mergeFields(base, local, remote, localWins) {
  const out = {};
  let lost = false;
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const b = isMap(base) ? base[k] : undefined, l = local[k], r = remote[k];
    let v;
    if (same(l, r)) v = r;
    else if (isMap(l) && isMap(r)) { const m = mergeFields(b, l, r, localWins); v = m.value; lost = lost || m.lost; }
    else if (base && same(l, b)) v = r;
    else if (base && same(r, b)) v = l;
    else { v = localWins ? l : r; lost = true; }
    if (v !== undefined) out[k] = v;
  }
  return { value: out, lost };
}

// Budgets the user set always beat budgets the app worked out by itself, whichever was saved last.
export function mergeBudgets(base, local, remote, localWins) {
  const amt = {}, custom = {};
  let lost = false;
  const unit = (d, k) => d && [d.amt?.[k], !!d.custom?.[k]];
  for (const k of new Set([...Object.keys(remote.amt || {}), ...Object.keys(local.amt || {})])) {
    const b = unit(base, k), l = unit(local, k), r = unit(remote, k);
    let v;
    if (same(l, r) || (b && same(l, b))) v = r;
    else if (b && same(r, b)) v = l;
    else if (l[1] !== r[1]) v = l[1] ? l : r;
    else { v = localWins ? l : r; lost = lost || l[1]; }
    if (v[0] === undefined) v = v === l ? r : l;
    [amt[k], custom[k]] = v;
  }
  return { value: { amt, custom }, lost };
}

// Settings-like documents hold independent values, so edits to different fields can both be kept.
// Money records are kept whole: mixing the amount of one edit with the exchange rate of another would be wrong.
const FIELD_MERGED = new Set(['income', 'budgets', 'savingsGoals', 'bankAccounts', 'expenseCategories', 'settings',
  'employment', 'workSchedules', 'payrollAdjustments']);

/**
 * Decides what the cloud record should become.
 * base   the version this device last saw in the cloud, or null
 * local  { content, deleted, t } what this device wants
 * remote the current cloud record, or null
 * Returns { content, deleted, t, write, lost }; "lost" is a replaced version worth keeping in the conflict log.
 */
export function resolve(collection, base, local, remote) {
  if (!remote) return { content: local.content, deleted: local.deleted, t: local.t, write: true, lost: null };
  const theirs = contentOf(remote), rd = !!remote.deleted;
  const keep = { content: theirs, deleted: rd, t: remote.updatedAt, write: false, lost: null };
  if (rd === local.deleted && (rd || same(theirs, local.content))) return keep;
  // Nobody else changed it since this device last saw it.
  if (base && base.rev === remote.rev) return { content: local.deleted ? theirs : local.content, deleted: local.deleted, t: Math.max(local.t, remote.updatedAt + 1), write: true, lost: null };
  const newer = local.t > remote.updatedAt;
  if (rd !== local.deleted) {
    // One side deleted and the other edited: the later action wins, and nothing disappears without a copy.
    if (!newer) return { ...keep, lost: local.deleted ? null : local.content };
    return { content: local.deleted ? theirs : local.content, deleted: local.deleted, t: local.t, write: true, lost: null };
  }
  if (FIELD_MERGED.has(collection)) {
    const m = (collection === 'budgets' ? mergeBudgets : mergeFields)(base ? contentOf(base) : null, local.content, theirs, newer);
    return { content: m.value, deleted: false, t: Math.max(local.t, remote.updatedAt), write: !same(m.value, theirs), merged: !same(m.value, theirs) && !same(m.value, local.content), lost: m.lost ? (newer ? theirs : local.content) : null };
  }
  return newer
    ? { content: local.content, deleted: false, t: local.t, write: true, lost: theirs }
    : { ...keep, lost: local.content };
}

// Finds records on this device that look like copies of cloud records with a different id,
// for example the same old backup opened on two devices. Each cloud record is matched at most once.
export function findCopies(localDocs, cloudDocs) {
  const kinds = ['transactions', 'savingsContributions', 'remittances', 'reimbursements', 'ownTransfers'];
  const print = (path, c) => { const { id, ...rest } = c; return path.split('/')[0] + stable(rest); };
  const free = new Map();
  for (const [path, doc] of Object.entries(cloudDocs)) {
    if (doc.deleted || path in localDocs || !kinds.includes(path.split('/')[0])) continue;
    const k = print(path, contentOf(doc));
    if (!free.has(k)) free.set(k, []);
    free.get(k).push(path);
  }
  const copies = {};
  for (const [path, c] of Object.entries(localDocs)) {
    if (path in cloudDocs || !kinds.includes(path.split('/')[0])) continue;
    const match = free.get(print(path, c));
    if (match && match.length) copies[path] = match.shift();
  }
  return copies;
}
