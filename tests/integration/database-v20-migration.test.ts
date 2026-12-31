import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createUserScope,
  filterByArea,
  getOccurrencesForDate,
  resolveAreas,
} from '@/lib/domain';
import { TickDatabase } from '@/lib/db/database';

const scope = createUserScope('account-user');
const metadata = {
  scopeId: scope.id,
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z',
  deletedAt: null,
  syncStatus: 'synced',
  remoteRevision: 4,
  clientUpdatedAt: '2026-11-20T10:00:00.000Z',
};
const storesV19 = {
  checklistItems:
    'id, scopeId, dailyEntryId, parentId, updatedAt, deletedAt, [scopeId+dailyEntryId], [scopeId+parentId], [scopeId+updatedAt]',
  recurrences: 'id, scopeId, updatedAt, deletedAt, [scopeId+updatedAt]',
  recurrenceResponses:
    'id, scopeId, recurrenceId, date, updatedAt, deletedAt, [scopeId+recurrenceId], [scopeId+date], [scopeId+updatedAt]',
  syncOutbox:
    'id, scopeId, status, createdAt, [scopeId+status], [scopeId+createdAt]',
};

describe('Dexie area and flexible routine migration', () => {
  afterEach(async () => {
    await Dexie.delete('tick');
  });

  it('keeps previous data untouched and visible without an area', async () => {
    const legacy = new Dexie('tick');
    const item = {
      ...metadata,
      id: 'old-item',
      dailyEntryId: 'day',
      parentId: null,
      text: 'Old',
    };
    const recurrence = {
      ...metadata,
      id: 'old-recurrence',
      text: 'Water',
      children: [],
      schedule: [
        {
          from: null,
          rule: { kind: 'interval', everyDays: 1, anchorDate: '2026-11-01' },
        },
      ],
      contentHistory: [],
      measure: null,
    };
    const operation = {
      id: 'pending-operation',
      scopeId: scope.id,
      status: 'pending',
      createdAt: '2026-11-20T10:00:00.000Z',
      mutations: [],
    };

    legacy.version(19).stores(storesV19);
    await legacy.open();
    await legacy.table('checklistItems').add(item);
    await legacy.table('recurrences').add(recurrence);
    await legacy.table('syncOutbox').add(operation);
    legacy.close();

    const migrated = new TickDatabase();
    await migrated.open();

    const items = await migrated.checklistItems.toArray();
    const recurrences = await migrated.recurrences.toArray();

    expect(items).toEqual([item]);
    expect(recurrences).toEqual([recurrence]);
    await expect(migrated.syncOutbox.toArray()).resolves.toEqual([operation]);
    await expect(migrated.areas.count()).resolves.toBe(0);
    await expect(migrated.recurrenceAdjustments.count()).resolves.toBe(0);

    const areas = resolveAreas(scope.id, []);

    expect(filterByArea(items, areas, 'all')).toHaveLength(1);
    expect(filterByArea(items, areas, 'unassigned')).toHaveLength(1);
    expect(filterByArea(items, areas, areas[0].id)).toHaveLength(0);
    expect(
      getOccurrencesForDate({
        date: '2026-11-21',
        recurrences,
        responses: [],
      }),
    ).toHaveLength(1);
    migrated.close();
  });
});
