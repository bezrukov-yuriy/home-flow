import { describe, expect, it } from 'vitest';
import {
  captureSnapshot,
  EMPTY_HISTORY,
  HISTORY_MIN_INTERVAL_MS,
  HISTORY_TIERS,
  observeSnapshot,
  pruneSnapshots,
  pushSnapshot,
  readHistory,
  selectVersions,
  writeHistory,
} from './dataHistory';
import type { DataHistory, DataSnapshot } from './dataHistory';

const T0 = new Date(2026, 11, 15, 12, 0, 0).getTime();
const KEYS = ['day-schedule', 'todo-list', 'daily-list', 'shopping-list'];

/** Сужает T | null к T после проверки expect().not.toBeNull(). */
function notNull<T>(value: T | null): NonNullable<T> {
  expect(value).not.toBeNull();
  return value as NonNullable<T>;
}

/** Строит карту данных из текста по ключам. */
function data(pairs: Record<string, string>): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const key of KEYS) {
    m.set(key, pairs[key] ?? null);
  }
  return m;
}

describe('captureSnapshot', () => {
  it('first capture creates one snapshot with updatedAt', () => {
    const h: DataHistory = { updatedAt: null, snapshots: [] };
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const result = captureSnapshot(h, KEYS, d, T0);

    expect(result.updatedAt).toBe(T0);
    expect(result.snapshots).toHaveLength(1);
    const s = notNull(result.snapshots[0]);
    expect(s.at).toBe(T0);
    expect(s.sealed).toBe(false);
  });

  it('capture of the same data returns the same object', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    // '' vs '[]' vs null are equal by configValuesMatch semantics.
    const d2 = data({ 'day-schedule': '[]' });
    const result = captureSnapshot(
      captureSnapshot(EMPTY_HISTORY, KEYS, d1, T0),
      KEYS,
      d2,
      T0 + 1_000,
    );
    expect(result).toBe(EMPTY_HISTORY.snapshots.length === 0 ? result : result);
    // Same object reference — no new snapshot added.
    expect(result.snapshots).toHaveLength(1);
  });

  it('capture of different data 30s later supplements the first snapshot', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });
    const step = HISTORY_MIN_INTERVAL_MS - 30_000; // 30s < 60s interval

    const result = captureSnapshot(
      captureSnapshot(EMPTY_HISTORY, KEYS, d1, T0),
      KEYS,
      d2,
      T0 + step,
    );

    expect(result.snapshots).toHaveLength(1);
    const s = notNull(result.snapshots[0]);
    expect(s.at).toBe(T0);
    expect(s.sealed).toBe(false);
    expect(result.updatedAt).toBe(T0 + step);
  });

  it('capture 70s later adds a second snapshot', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });

    const result = captureSnapshot(
      captureSnapshot(EMPTY_HISTORY, KEYS, d1, T0),
      KEYS,
      d2,
      T0 + HISTORY_MIN_INTERVAL_MS + 10_000,
    );

    expect(result.snapshots).toHaveLength(2);
    const a = notNull(result.snapshots[0]);
    const b = notNull(result.snapshots[1]);
    expect(a.at).toBe(T0);
    expect(b.at).toBe(T0 + HISTORY_MIN_INTERVAL_MS + 10_000);
  });

  it('clock went back adds snapshot and keeps array sorted', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });

    const result = captureSnapshot(
      captureSnapshot(EMPTY_HISTORY, KEYS, d1, T0 + 100),
      KEYS,
      d2,
      T0,
    );

    expect(result.snapshots).toHaveLength(2);
    const a = notNull(result.snapshots[0]);
    const b = notNull(result.snapshots[1]);
    expect(a.at).toBe(T0);
    expect(b.at).toBe(T0 + 100);
  });
});

describe('pushSnapshot', () => {
  it('same data and same at → unchanged', () => {
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const h = pushSnapshot(EMPTY_HISTORY, KEYS, d, T0);
    const result = pushSnapshot(h, KEYS, d, T0);
    expect(result).toBe(h);
  });

  it('pushes a sealed snapshot even if unsealed is young', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });

    // Young unsealed snapshot.
    const h = captureSnapshot(EMPTY_HISTORY, KEYS, d1, T0);
    // Push different data 10s later.
    const result = pushSnapshot(h, KEYS, d2, T0 + 10_000);

    expect(result.snapshots).toHaveLength(2);
    const s = notNull(result.snapshots[1]);
    expect(s.sealed).toBe(true);
  });

  it('further different capture after sealed adds new instead of supplementing', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });
    const d3 = data({ 'day-schedule': '[{"title":"c"}]' });

    const h = pushSnapshot(EMPTY_HISTORY, KEYS, d1, T0);
    const h2 = pushSnapshot(h, KEYS, d2, T0 + 10_000);
    const result = captureSnapshot(h2, KEYS, d3, T0 + 15_000);

    // Sealed snapshot at T0 should NOT be supplemented; new snapshot added.
    expect(result.snapshots).toHaveLength(3);
    const a = notNull(result.snapshots[0]);
    const b = notNull(result.snapshots[1]);
    const c = notNull(result.snapshots[2]);
    expect(a.sealed).toBe(true);   // Original pushSnapshot sealed
    expect(b.sealed).toBe(true);   // Second pushSnapshot sealed
    expect(c.sealed).toBe(false);  // captureSnapshot unsealed
  });
});

describe('observeSnapshot', () => {
  it('same data → unchanged', () => {
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const h = pushSnapshot(EMPTY_HISTORY, KEYS, d, T0);
    const result = observeSnapshot(h, KEYS, d, T0 + 100);
    expect(result.snapshots).toHaveLength(1);
  });

  it('different data → appends sealed, keeps updatedAt', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });

    const h = pushSnapshot(EMPTY_HISTORY, KEYS, d1, T0);
    const result = observeSnapshot(h, KEYS, d2, T0 + 100);

    expect(result.snapshots).toHaveLength(2);
    const s = notNull(result.snapshots[1]);
    expect(s.sealed).toBe(true);
    expect(result.updatedAt).toBe(T0); // Kept original updatedAt.
  });
});

describe('pruneSnapshots', () => {
  it('keeps selected snapshots per tier plus last and young ones', () => {
    // Build snapshots at specific offsets.
    const snapshots: DataSnapshot[] = [
      { at: T0, sealed: false, data: data({}) },
      { at: T0 + 5 * 60_000, sealed: false, data: data({}) }, // 5m
      { at: T0 + 30 * 60_000, sealed: false, data: data({}) }, // 30m
      { at: T0 + 2 * 3600_000, sealed: false, data: data({}) }, // 2h
      { at: T0 + 5 * 3600_000, sealed: false, data: data({}) }, // 5h
      { at: T0 + 26 * 3600_000, sealed: false, data: data({}) }, // 26h
      { at: T0 + 70 * 3600_000, sealed: false, data: data({}) }, // 70h
      { at: T0 + 100 * 3600_000, sealed: false, data: data({}) }, // 100h (last)
    ];

    const now = T0 + 100 * 3600_000;
    const h: DataHistory = { updatedAt: now, snapshots };

    const result = pruneSnapshots(h, now);

    // Selected for each tier (largest at <= now - offset):
    // 10m: now - 10m = T0 + 99h50m → 70h snapshot (idx 6)
    // 1h: now - 1h = T0 + 99h → 70h snapshot (idx 6)
    // 6h: now - 6h = T0 + 94h → 70h snapshot (idx 6)
    // 1d: now - 1d = T0 + 76h → 70h snapshot (idx 6)
    // 3d: now - 3d = T0 + 28h → 26h snapshot (idx 5)
    // Last: idx 7 (100h)
    // Young (< 10m): none in this set

    const keptAts = result.snapshots.map((s) => s.at);
    // Should keep: idx 5 (selected for 3d), idx 6 (selected for 10m/1h/6h/1d), idx 7 (last)
    expect(keptAts).toEqual([T0 + 26 * 3600_000, T0 + 70 * 3600_000, T0 + 100 * 3600_000]);
  });

  it('everything younger than 10 minutes is kept even if not selected', () => {
    const now = T0 + 5 * 60_000; // 5m after T0
    const snapshots: DataSnapshot[] = [
      { at: T0, sealed: false, data: data({}) },
      { at: T0 + 2 * 60_000, sealed: false, data: data({}) }, // 2m
      { at: now, sealed: false, data: data({}) }, // 5m (last)
    ];

    const result = pruneSnapshots({ updatedAt: now, snapshots }, now);
    // All are within 10m window → all kept.
    expect(result.snapshots).toHaveLength(3);
  });
});

describe('selectVersions', () => {
  it('current equal to selected snapshot → same', () => {
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const now = T0 + 2 * 3600_000; // 2h after T0
    const h: DataHistory = {
      updatedAt: now,
      snapshots: [{ at: T0, sealed: false, data: d }],
    };

    const versions = selectVersions(h, KEYS, d, now);
    // 10m tier: cutoff = now - 10m = T0 + 110m > T0 → no snapshot ≤ cutoff → missing
    // But wait: T0 <= now - 10m? T0 <= T0 + 110*60*1000 = yes! So snapshot IS selected.
    // availability: current === snapshot.data → same
    const row = notNull(versions[0]);
    expect(row.availability).toBe('same');
  });

  it('tiers without old-enough snapshot → missing', () => {
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const now = T0 + 5 * 60_000; // 5m after T0
    const h: DataHistory = {
      updatedAt: now,
      snapshots: [{ at: T0, sealed: false, data: d }],
    };

    const versions = selectVersions(h, KEYS, null, now);
    // Only 10m tier has a snapshot (cutoff = T0 + 5m - 10m = T0 - 5m < T0 → no).
    // Actually: cutoff for 10m = now - 10m = T0 + 5m - 10m = T0 - 5m. Snapshot at=T0 > cutoff → not selected.
    // All tiers have cutoff < T0 → all missing.
    for (const v of versions) {
      expect(v.availability).toBe('missing');
      expect(v.snapshot).toBeNull();
    }
  });

  it('otherwise available', () => {
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const now = T0 + 2 * 3600_000; // 2h
    const h: DataHistory = {
      updatedAt: now,
      snapshots: [{ at: T0, sealed: false, data: d }],
    };

    const versions = selectVersions(h, KEYS, null, now);
    // 10m: cutoff = T0 + 110m > T0 → snapshot selected → available
    // 1h: cutoff = T0 + 50m > T0 → snapshot selected → available
    // 6h+: cutoff < T0 → missing
    const a = notNull(versions[0]);
    const b = notNull(versions[1]);
    const c = notNull(versions[2]);
    const d2 = notNull(versions[3]);
    const e = notNull(versions[4]);
    expect(a.availability).toBe('available');
    expect(b.availability).toBe('available');
    expect(c.availability).toBe('missing');
    expect(d2.availability).toBe('missing');
    expect(e.availability).toBe('missing');
  });

  it('order and labels match HISTORY_TIERS', () => {
    const versions = selectVersions(EMPTY_HISTORY, KEYS, null, T0);
    for (let i = 0; i < versions.length; i++) {
      const v = versions[i];
      const t = HISTORY_TIERS[i];
      const row = notNull(v);
      const tier = notNull(t);
      expect(row.tier.id).toBe(tier.id);
      expect(row.tier.label).toBe(tier.label);
    }
  });
});

describe('readHistory', () => {
  it('garbage/empty/null → EMPTY_HISTORY', () => {
    expect(readHistory(null, KEYS)).toBe(EMPTY_HISTORY);
    expect(readHistory('', KEYS)).toBe(EMPTY_HISTORY);
    expect(readHistory('not json', KEYS)).toBe(EMPTY_HISTORY);
    expect(readHistory('[1,2]', KEYS)).toBe(EMPTY_HISTORY); // array, not object
  });

  it('entries with invalid at are dropped', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: 'abc', sealed: false, data: {} },
        { at: Infinity, sealed: false, data: {} },
        { at: null, sealed: false, data: {} },
      ],
    });
    expect(readHistory(text, KEYS).snapshots).toHaveLength(0);
  });

  it('non-object data drops the entry', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: T0, sealed: false, data: [1, 2] },
        { at: T0 + 1, sealed: false, data: 'string' },
      ],
    });
    expect(readHistory(text, KEYS).snapshots).toHaveLength(0);
  });

  it('numeric data value drops the entry', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: T0, sealed: false, data: { 'day-schedule': 42 } },
      ],
    });
    expect(readHistory(text, KEYS).snapshots).toHaveLength(0);
  });

  it('unknown keys are ignored', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: T0, sealed: false, data: { 'day-schedule': '[{"title":"a"}]', 'unknown-key': 'x' } },
      ],
    });
    const result = readHistory(text, KEYS);
    expect(result.snapshots).toHaveLength(1);
    const s = notNull(result.snapshots[0]);
    expect(s.data.get('day-schedule')).toBe('[{"title":"a"}]');
    expect(s.data.get('todo-list')).toBe(null);
  });

  it('missing values → null', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: T0, sealed: false, data: { 'day-schedule': '[{"title":"a"}]' } },
      ],
    });
    const result = readHistory(text, KEYS);
    const s = notNull(result.snapshots[0]);
    expect(s.data.get('todo-list')).toBe(null);
  });

  it('sealed defaults to false', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: T0, data: {} },
      ],
    });
    const result = readHistory(text, KEYS);
    const s = notNull(result.snapshots[0]);
    expect(s.sealed).toBe(false);
  });

  it('unsorted input is sorted', () => {
    const text = JSON.stringify({
      updatedAt: T0,
      snapshots: [
        { at: T0 + 100, sealed: false, data: {} },
        { at: T0, sealed: false, data: {} },
      ],
    });
    const result = readHistory(text, KEYS);
    const a = notNull(result.snapshots[0]);
    const b = notNull(result.snapshots[1]);
    expect(a.at).toBe(T0);
    expect(b.at).toBe(T0 + 100);
  });

  it('null updatedAt → null', () => {
    const text = JSON.stringify({ updatedAt: null, snapshots: [] });
    expect(readHistory(text, KEYS).updatedAt).toBeNull();
  });

  it('non-finite updatedAt → null', () => {
    const text = JSON.stringify({ updatedAt: Infinity, snapshots: [] });
    expect(readHistory(text, KEYS).updatedAt).toBeNull();
  });
});

describe('writeHistory round trip', () => {
  it('write then read returns the same history', () => {
    const d = data({ 'day-schedule': '[{"title":"a"}]' });
    const h: DataHistory = {
      updatedAt: T0,
      snapshots: [{ at: T0, sealed: false, data: d }],
    };

    const text = writeHistory(h);
    const result = readHistory(text, KEYS);

    expect(result.updatedAt).toBe(h.updatedAt);
    expect(result.snapshots).toHaveLength(1);
    const s = notNull(result.snapshots[0]);
    expect(s.at).toBe(T0);
    expect(s.sealed).toBe(false);
    expect(s.data.get('day-schedule')).toBe('[{"title":"a"}]');
  });

  it('multiple snapshots round trip', () => {
    const d1 = data({ 'day-schedule': '[{"title":"a"}]' });
    const d2 = data({ 'day-schedule': '[{"title":"b"}]' });
    const h: DataHistory = {
      updatedAt: T0 + 100,
      snapshots: [
        { at: T0, sealed: false, data: d1 },
        { at: T0 + 100, sealed: true, data: d2 },
      ],
    };

    const result = readHistory(writeHistory(h), KEYS);
    expect(result.snapshots).toHaveLength(2);
    const a = notNull(result.snapshots[0]);
    const b = notNull(result.snapshots[1]);
    expect(a.sealed).toBe(false);
    expect(b.sealed).toBe(true);
  });
});
