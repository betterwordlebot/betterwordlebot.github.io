const ENDGAME_N = 10, PAST_WEIGHT = 0.05, WIN_BONUS = 1.0, ALL_GREEN = 242;
const DAY_ZERO = Date.UTC(2021, 5, 19);
const POW3 = [1, 3, 9, 27, 81];
const cnt = new Uint8Array(26);

function pat(ga, go, aa, ao) {
  cnt.fill(0);
  for (let i = 0; i < 5; i++) if (ga[go + i] !== aa[ao + i]) cnt[aa[ao + i]]++;
  let code = 0;
  for (let i = 0; i < 5; i++) {
    const g = ga[go + i];
    if (g === aa[ao + i]) code += 2 * POW3[i];
    else if (cnt[g] > 0) { cnt[g]--; code += POW3[i]; }
  }
  return code;
}

function encode(words) {
  const a = new Uint8Array(words.length * 5);
  words.forEach((w, i) => { for (let k = 0; k < 5; k++) a[i * 5 + k] = w.charCodeAt(k) - 97; });
  return a;
}

let S = null;

async function init() {
  const data = await (await fetch("words.json")).json();
  const day = new Map(data.answers.map((w, i) => [w, i]));
  const words = [...new Set([...data.answers, ...data.extra])].sort();
  const index = new Map(words.map((w, i) => [w, i]));
  const arr = encode(words);
  const ansIds = [];
  words.forEach((w, i) => { if (day.has(w)) ansIds.push(i); });
  const A = ansIds.length, G = words.length;
  const ansCol = new Int32Array(G).fill(-1);
  ansIds.forEach((id, c) => { ansCol[id] = c; });

  let past = null;
  try {
    const r = await fetch("past_solutions.txt");
    if (r.ok) past = new Set((await r.text()).split(/\r?\n/).map(s => s.trim().toLowerCase()).filter(Boolean));
  } catch (_) {}
  if (!past) {
    const n = new Date();
    const ti = Math.round((Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - DAY_ZERO) / 864e5);
    past = new Set(data.answers.filter((w, i) => i < ti));
  }
  const isPast = ansIds.map(id => past.has(words[id]));

  const ansArr = new Uint8Array(A * 5);
  ansIds.forEach((id, c) => ansArr.set(arr.subarray(id * 5, id * 5 + 5), c * 5));
  const P = new Uint8Array(G * A);
  for (let g = 0; g < G; g++) {
    const base = g * A;
    for (let c = 0; c < A; c++) P[base + c] = pat(arr, g * 5, ansArr, c * 5);
    if (g % 200 === 0) postMessage({ type: "progress", frac: g / G });
  }
  S = { words, index, arr, ansIds, ansCol, A, G, P, isPast, usePast: true };
}

function candidates(history) {
  const { P, A, ansIds, index, words, arr } = S;
  const ids = [];
  for (let c = 0; c < A; c++) {
    let ok = true;
    for (const [w, code] of history) if (P[index.get(w) * A + c] !== code) { ok = false; break; }
    if (ok) ids.push(ansIds[c]);
  }
  if (ids.length) return { ids, inList: true };
  const out = [];
  for (let i = 0; i < words.length; i++) {
    let ok = true;
    for (const [w, code] of history) if (pat(arr, index.get(w) * 5, arr, i * 5) !== code) { ok = false; break; }
    if (ok) out.push(i);
  }
  return { ids: out, inList: false };
}

function weightsFor(ids, inList) {
  const w = new Float64Array(ids.length).fill(1);
  if (S.usePast && inList && ids.length <= ENDGAME_N) {
    const past = ids.map(id => S.isPast[S.ansCol[id]]);
    if (!past.every(Boolean)) past.forEach((p, j) => { if (p) w[j] = PAST_WEIGHT; });
  }
  return w;
}

function bestGuess(ids, w, inList) {
  if (ids.length === 1) return ids[0];
  const { P, A, G, arr, ansCol } = S;
  const n = ids.length;
  let total = 0;
  for (let j = 0; j < n; j++) total += w[j];
  const cols = inList ? ids.map(id => ansCol[id]) : null;
  const mass = new Float64Array(243);
  let best = -Infinity, bestG = 0;
  for (let g = 0; g < G; g++) {
    mass.fill(0);
    if (inList) { const base = g * A; for (let j = 0; j < n; j++) mass[P[base + cols[j]]] += w[j]; }
    else for (let j = 0; j < n; j++) mass[pat(arr, g * 5, arr, ids[j] * 5)] += w[j];
    let ent = 0;
    for (let k = 0; k < 243; k++) if (mass[k] > 0) { const p = mass[k] / total; ent -= p * Math.log2(p); }
    const score = ent + WIN_BONUS * mass[ALL_GREEN] / total;
    if (score > best) { best = score; bestG = g; }
  }
  return bestG;
}

function step({ history, first, usePast }) {
  S.usePast = usePast;
  for (const [w] of history) if (!S.index.has(w)) return { error: `"${w}" isn't in the wordle word list` };
  const { ids, inList } = candidates(history);
  const w = weightsFor(ids, inList);
  const order = ids.map((_, j) => j).sort((a, b) => w[b] - w[a] || a - b);
  const cands = order.slice(0, 12).map(j => ({
    w: S.words[ids[j]], pu: inList && S.isPast[S.ansCol[ids[j]]],
  }));
  let guess = null;
  if (!history.length && first) guess = first;
  else if (ids.length) guess = S.words[bestGuess(ids, w, inList)];
  return { guess, cands, n: ids.length, inList };
}

const ready = init().then(() => postMessage({ type: "ready" }))
  .catch(e => postMessage({ type: "fatal", message: String(e) }));

onmessage = async (e) => {
  await ready;
  if (!S) return;
  postMessage({ type: "result", id: e.data.id, ...step(e.data) });
};