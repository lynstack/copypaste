import { diffArrays } from "diff";

/** Lines, each with its line break, so joined they give the text back as it was. */
const LINE = /[^\n]*\n|[^\n]+/g;
/** Words (letters with their marks, digits), runs of whitespace, and each other character alone. */
const TOKEN = /[\p{L}\p{M}\p{N}_]+|\s+|[^\p{L}\p{M}\p{N}_\s]/gu;

/** How long one merge may take: past it, it gives up rather than hold the page. */
const MERGE_TIME_LIMIT_MS = 200;

const split = (text: string, unit: RegExp) => text.match(unit) ?? [];

/**
 * A 3-way merge: the merged text, and what ours held in each stretch where both sides changed
 * the same tokens differently, which was left out for theirs. An entry is blank where ours only
 * deleted, or changed whitespace.
 */
export type TextMerge = { text: string; conflicts: string[] };

/**
 * Merges the changes `ours` and `theirs` each made to `base`: line by line, then word by word
 * within lines both changed. Where both changed the same words differently, theirs are kept.
 * Null when it can't finish within `timeLimitMs`.
 */
export function mergeText(
  base: string,
  ours: string,
  theirs: string,
  timeLimitMs = MERGE_TIME_LIMIT_MS,
): TextMerge | null {
  const deadline = Date.now() + timeLimitMs;
  const byLine = diff3(split(ours, LINE), split(base, LINE), split(theirs, LINE), deadline);
  if (!byLine) return null;
  const merged: string[] = [];
  const conflicts: string[] = [];
  for (const region of byLine) {
    if (!region.conflict) {
      merged.push(region.ok.join(""));
      continue;
    }
    const { a, o, b } = region.conflict;
    const byWord = diff3(
      split(a.join(""), TOKEN),
      split(o.join(""), TOKEN),
      split(b.join(""), TOKEN),
      deadline,
    );
    if (!byWord) return null;
    for (const part of byWord) {
      if (!part.conflict) {
        merged.push(part.ok.join(""));
        continue;
      }
      merged.push(part.conflict.b.join(""));
      conflicts.push(part.conflict.a.join(""));
    }
  }
  return { text: merged.join(""), conflicts };
}

/** A stretch of a 3-way merge: merged cleanly, or changed by both sides differently. */
type Region =
  | { ok: string[]; conflict?: undefined }
  | { ok?: undefined; conflict: { a: string[]; o: string[]; b: string[] } };

/** Where one side changed `o`: `o[oStart, oEnd)` became `side[start, end)`. */
type Hunk = { side: 0 | 1; oStart: number; oEnd: number; start: number; end: number };

/**
 * A 3-way merge of token lists, as `diff3` does: changes of `a` and `b` to `o` that overlap or
 * touch are one region, a conflict unless both made the same change. Null past `deadline`.
 */
function diff3(a: string[], o: string[], b: string[], deadline: number): Region[] | null {
  const ofA = hunks(o, a, 0, deadline);
  const ofB = ofA && hunks(o, b, 1, deadline);
  if (!ofA || !ofB) return null;
  const groups: { hunks: Hunk[]; lo: number; hi: number }[] = [];
  for (const hunk of [...ofA, ...ofB].sort((x, y) => x.oStart - y.oStart || x.oEnd - y.oEnd)) {
    const current = groups.at(-1);
    if (current && hunk.oStart <= current.hi) {
      current.hunks.push(hunk);
      current.hi = Math.max(current.hi, hunk.oEnd);
    } else groups.push({ hunks: [hunk], lo: hunk.oStart, hi: hunk.oEnd });
  }
  const sides = [a, b] as const;
  const regions: Region[] = [];
  let done = 0;
  for (const { hunks: group, lo, hi } of groups) {
    if (done < lo) regions.push({ ok: o.slice(done, lo) });
    // What a side made of o[lo, hi): around its own hunks it left o as it was.
    const spanOf = (side: 0 | 1) => {
      const own = group.filter((h) => h.side === side);
      const first = own[0];
      const last = own.at(-1);
      if (!first || !last) return null;
      return sides[side].slice(first.start - (first.oStart - lo), last.end + (hi - last.oEnd));
    };
    const spanA = spanOf(0);
    const spanB = spanOf(1);
    if (!spanA || !spanB) regions.push({ ok: spanA ?? spanB ?? [] });
    else regions.push(...bothChanged(spanA, o.slice(lo, hi), spanB));
    done = hi;
  }
  if (done < o.length) regions.push({ ok: o.slice(done) });
  return regions;
}

/**
 * A stretch both sides changed, as git's zealous merge resolves it: what both start or end with
 * is merged, and of the rest, a side that left it as `o` had it, or inserted nothing where `o`
 * had nothing, yields to the other.
 */
function bothChanged(a: string[], o: string[], b: string[]): Region[] {
  const { head, tail } = commonEnds(a, b);
  const restA = a.slice(head, a.length - tail);
  const restB = b.slice(head, b.length - tail);
  const same = (x: string[], y: string[]) => x.join("") === y.join("");
  const middle: Region =
    same(restA, restB) || same(restA, o) || (o.length === 0 && restA.length === 0)
      ? { ok: restB }
      : same(restB, o) || (o.length === 0 && restB.length === 0)
        ? { ok: restA }
        : { conflict: { a: restA, o, b: restB } };
  const regions: Region[] = [{ ok: a.slice(0, head) }, middle, { ok: a.slice(a.length - tail) }];
  return regions.filter((region) => region.conflict || region.ok.length > 0);
}

/** The stretches where `side` differs from `o`. Null past `deadline`. */
function hunks(o: string[], side: string[], which: 0 | 1, deadline: number): Hunk[] | null {
  const timeout = deadline - Date.now();
  if (timeout <= 0) return null;
  // Most of a text is unchanged: left out, the diff stays small (jsdiff skips only the start).
  const { head, tail } = commonEnds(o, side);
  const changes = diffArrays(o.slice(head, o.length - tail), side.slice(head, side.length - tail), {
    timeout,
  });
  if (!changes) return null;
  const found: Hunk[] = [];
  let open: Hunk | null = null;
  let oAt = head;
  let at = head;
  for (const change of changes) {
    if (!change.added && !change.removed) {
      if (open) found.push(open);
      open = null;
      oAt += change.count;
      at += change.count;
      continue;
    }
    open ??= { side: which, oStart: oAt, oEnd: oAt, start: at, end: at };
    if (change.removed) open.oEnd = oAt += change.count;
    else open.end = at += change.count;
  }
  if (open) found.push(open);
  return found;
}

/** How many tokens `x` and `y` share at their start (`head`) and, after it, at their end. */
function commonEnds(x: string[], y: string[]): { head: number; tail: number } {
  const most = Math.min(x.length, y.length);
  let head = 0;
  while (head < most && x[head] === y[head]) head++;
  let tail = 0;
  while (tail < most - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  return { head, tail };
}
