// A faster drop-in for makefun-diff 1.0.0: run(input) returns exactly the patch makefun-diff's
// diffPatch returns for { old, new }, byte for byte, by the same rule (the reference's header):
// lines cut after every "\n" (a "\r" is part of its line; a last line with no "\n" is a line too;
// lines equal only as whole code units, newline included); the common prefix kept, then the common
// suffix of the rest; between them Myers's greedy search that keeps on each diagonal the path
// reaching furthest into the old text, the deletion winning a tie, no move past either end, no
// edge pruning, snakes followed to their end, the first path to reach both ends the script. The
// patch: header line, then hunks of change runs (deletions before insertions in a run, 3 kept
// lines of context, runs at most 6 kept lines apart sharing a hunk); a line with no trailing
// newline is written with one and followed by a "%" line. Identical texts are the header alone.
//
// The search below is the reference's recurrence exactly — the same candidates, the same
// furthest-into-the-old-text choice with the deletion winning ties, the same validity limits —
// but it keeps only each round's frontier of furthest old positions (one Int32Array per round)
// and rebuilds the winning path's runs by walking the rounds back, re-deriving each step's
// choice from the stored frontier with the same comparison. Lines are interned to integer ids
// so the hot loop compares integers and allocates nothing per step.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

// Run kinds.
const KEEP = 0;
const DEL = 1;
const INS = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const lines = [];
  let start = 0;
  let idx = text.indexOf('\n');
  while (idx !== -1) {
    lines.push(text.slice(start, idx + 1));
    start = idx + 1;
    idx = text.indexOf('\n', start);
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

/** makefun-diff 1.0.0's patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Intern every line to an integer id (one map for both texts), so equality is an int compare.
  const ids = new Map();
  const aIds = new Int32Array(n);
  const bIds = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    const line = a[i];
    let id = ids.get(line);
    if (id === undefined) { id = ids.size; ids.set(line, id); }
    aIds[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const line = b[i];
    let id = ids.get(line);
    if (id === undefined) { id = ids.size; ids.set(line, id); }
    bIds[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  // The edit runs of the middle, as (kind, count) pairs in order.
  const runKinds = [];
  const runCounts = [];
  if (prefix > 0) { runKinds.push(KEEP); runCounts.push(prefix); }
  editRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix), runKinds, runCounts);
  if (suffix > 0) { runKinds.push(KEEP); runCounts.push(suffix); }

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const chO = [];
  const chP = [];
  const chD = [];
  const chI = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let r = 0; r < runKinds.length; r++) {
    const kind = runKinds[r];
    const count = runCounts[r];
    if (kind === KEEP) { o += count; p += count; continue; }
    const last = chO.length - 1;
    if (last < 0 || chO[last] + chD[last] !== o || chP[last] + chI[last] !== p) {
      chO.push(o); chP.push(p); chD.push(0); chI.push(0);
    }
    const ci = chO.length - 1;
    if (kind === DEL) { chD[ci] += count; o += count; deleted += count; }
    else { chI[ci] += count; p += count; inserted += count; }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunkFirst = [];
  const hunkLast = [];
  for (let ci = 0; ci < chO.length; ci++) {
    const hi = hunkLast.length - 1;
    if (hi >= 0) {
      const prev = hunkLast[hi];
      if (chO[ci] - (chO[prev] + chD[prev]) <= 2 * CONTEXT) { hunkLast[hi] = ci; continue; }
    }
    hunkFirst.push(ci); hunkLast.push(ci);
  }

  const aBare = n > 0 && !a[n - 1].endsWith('\n');
  const bBare = m > 0 && !b[m - 1].endsWith('\n');
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunkFirst.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunkFirst.length; hi++) {
    const first = hunkFirst[hi];
    const last = hunkLast[hi];
    const oldStart = Math.max(0, chO[first] - CONTEXT);
    const newStart = chP[first] - (chO[first] - oldStart);
    const after = Math.min(CONTEXT, n - (chO[last] + chD[last]));
    const oldEnd = chO[last] + chD[last] + after;
    const newEnd = chP[last] + chI[last] + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = first; ci <= last; ci++) {
      for (; at < chO[ci]; at++) out.push(written('=', a[at], aBare && at === n - 1));
      for (let i = 0; i < chD[ci]; i++) { const at2 = chO[ci] + i; out.push(written('-', a[at2], aBare && at2 === n - 1)); }
      for (let i = 0; i < chI[ci]; i++) { const at2 = chP[ci] + i; out.push(written('+', b[at2], bBare && at2 === m - 1)); }
      at = chO[ci] + chD[ci];
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at], aBare && at === n - 1));
  }
  return out.join('');
}

/** A line as the patch writes it: its op, the line, and "%" on its own line when it had no newline. */
function written(op, line, bare) {
  return bare ? `${op}${line}\n%\n` : `${op}${line}`;
}

/**
 * The edit runs of aIds into bIds (the two middles, already trimmed), appended to (kinds, counts).
 * Forward: for d = 0, 1, 2, ... and each diagonal k of d's parity, the furthest old position a
 * path of d edits reaches on k, by the reference's rule; each round's frontier is kept. Backward:
 * from the first (d, k) that reached both ends, re-derive each step from the stored frontier.
 * Positions are the reference's: oldPos the last old line consumed (-1 for none); -2 is no path.
 */
function editRuns(aIds, bIds, kinds, counts) {
  const oldLen = aIds.length;
  const newLen = bIds.length;

  // Round 0: the initial path on diagonal 0 and its snake. A round's array holds diagonal k at
  // index k + d + 2, with two sentinel slots (-2, no path) at each end so the step below reads
  // its sources without a bounds branch.
  let oldPos = -1;
  let newPos = -1;
  while (newPos + 1 < newLen && oldPos + 1 < oldLen && aIds[oldPos + 1] === bIds[newPos + 1]) {
    newPos++; oldPos++;
  }
  const round0 = new Int32Array(5).fill(-2);
  round0[2] = oldPos;
  const rounds = [round0];
  if (oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
    if (oldPos >= 0) { kinds.push(KEEP); counts.push(oldPos + 1); }
    return;
  }

  let foundD = -1;
  let foundK = 0;
  for (let d = 1; foundD < 0; d++) {
    const prev = rounds[d - 1];
    const cur = new Int32Array(2 * d + 5);
    cur[0] = -2; cur[1] = -2; cur[2 * d + 3] = -2; cur[2 * d + 4] = -2;
    rounds.push(cur);
    // idx is diagonal k's slot in cur, k = idx - d - 2 running from -d to d in steps of 2; the
    // deletion's source (diagonal k - 1 of round d - 1) sits at prev[idx - 2], the insertion's
    // source (diagonal k + 1) at prev[idx].
    const lastIdx = 2 * d + 2;
    for (let idx = 2; idx <= lastIdx; idx += 2) {
      const remOld = prev[idx - 2];
      const addOld = prev[idx];
      const canRemove = remOld !== -2 && remOld + 1 < oldLen;
      const canAdd = addOld !== -2 && addOld - (idx - d - 2) < newLen;
      if (!canRemove && !canAdd) { cur[idx] = -2; continue; }
      const byDeletion = canRemove ? remOld + 1 : -2;
      const byInsertion = canAdd ? addOld : -2;
      let pOld = byDeletion >= byInsertion ? remOld + 1 : addOld;
      // The snake along diagonal k.
      let pNew = pOld - (idx - d - 2);
      while (pNew + 1 < newLen && pOld + 1 < oldLen && aIds[pOld + 1] === bIds[pNew + 1]) {
        pNew++; pOld++;
      }
      cur[idx] = pOld;
      if (pOld + 1 >= oldLen && pNew + 1 >= newLen) { foundD = d; foundK = idx - d - 2; break; }
    }
    if (d > oldLen + newLen) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Walk back from (foundD, foundK), collecting segments newest first. In round d - 1's array
  // the sources of a step on diagonal k sit at indices k + d (deletion's) and k + d + 2
  // (insertion's), by the same layout.
  const segKinds = [];
  const segCounts = [];
  let x = oldLen - 1;
  let y = newLen - 1;
  let k = foundK;
  for (let d = foundD; d >= 1; d--) {
    const prev = rounds[d - 1];
    const remOld = prev[k + d];
    const addOld = prev[k + d + 2];
    const canRemove = remOld !== -2 && remOld + 1 < oldLen;
    const canAdd = addOld !== -2 && addOld - k < newLen;
    const byDeletion = canRemove ? remOld + 1 : -2;
    const byInsertion = canAdd ? addOld : -2;
    let lx;
    let ly;
    let kind;
    if (byDeletion >= byInsertion) { lx = remOld + 1; ly = lx - k; kind = DEL; }
    else { lx = addOld; ly = lx - k; kind = INS; }
    const snake = x - lx;
    if (snake > 0) { segKinds.push(KEEP); segCounts.push(snake); }
    segKinds.push(kind); segCounts.push(1);
    if (kind === DEL) { x = lx - 1; y = ly; }
    else { x = lx; y = ly - 1; }
    k = x - y;
  }
  // The round-0 snake: from (-1, -1) to (x, y), all kept lines.
  if (x >= 0) { segKinds.push(KEEP); segCounts.push(x + 1); }
  // Reverse into (kinds, counts), merging neighbours of a kind.
  for (let i = segKinds.length - 1; i >= 0; i--) {
    const kind = segKinds[i];
    const count = segCounts[i];
    const last = kinds.length - 1;
    if (last >= 0 && kinds[last] === kind) counts[last] += count;
    else { kinds.push(kind); counts.push(count); }
  }
}
