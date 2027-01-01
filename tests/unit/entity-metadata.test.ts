import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGuestScope, createUserScope } from '@/lib/domain';
import {
  createSyncMetadata,
  getEntitySyncStatus,
  createTimestamp,
  touchEntity,
} from '@/lib/db/entity-metadata';

describe('entity metadata timestamps', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('separates local guest metadata from pending authenticated metadata', () => {
    const timestamp = '2026-11-03T12:00:00.000Z';
    const guest = createGuestScope('metadata-device');
    const account = createUserScope('metadata-user');
    expect(getEntitySyncStatus(guest)).toBe('local');
    expect(getEntitySyncStatus(account)).toBe('pending');
    expect(createSyncMetadata(account, timestamp)).toEqual({
      syncStatus: 'pending',
      remoteRevision: null,
      clientUpdatedAt: timestamp,
    });
    expect(createSyncMetadata(guest, timestamp)).toEqual({
      syncStatus: 'local',
      remoteRevision: null,
      clientUpdatedAt: timestamp,
    });
  });

  it('creates distinct version tokens for changes in the same millisecond', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-30T12:00:00.000Z'));

    const firstTimestamp = createTimestamp();
    const secondTimestamp = createTimestamp();

    expect(secondTimestamp).not.toBe(firstTimestamp);
    expect(secondTimestamp > firstTimestamp).toBe(true);
  });

  it('follows the clock when it is ahead of the last token', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2090-01-01T00:00:00.000Z'));

    expect(createTimestamp()).toBe('2090-01-01T00:00:00.000Z');
  });

  it('marks a changed entity without losing its values or revision', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2091-01-01T00:00:00.000Z'));
    const entity = {
      id: 'entity',
      clientUpdatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      remoteRevision: 4,
      syncStatus: 'synced' as const,
      title: 'Kept',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const changedAt = '2091-01-01T00:00:00.000Z';

    expect(touchEntity(createUserScope('metadata-user'), entity)).toEqual({
      ...entity,
      clientUpdatedAt: changedAt,
      syncStatus: 'pending',
      updatedAt: changedAt,
    });
  });
});
