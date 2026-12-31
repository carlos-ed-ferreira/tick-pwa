import { describe, expect, it } from 'vitest';
import {
  buildBuiltinAreaId,
  createBuiltinArea,
  createGuestScope,
  createUserScope,
  filterByArea,
  filterCategoryTagsForArea,
  filterTreeByArea,
  getAreaName,
  getEnabledAreas,
  resolveAreaFilter,
  resolveAreas,
  resolveCreationAreaId,
  validateAreaName,
  type Area,
  type CategoryTag,
} from '@/lib/domain';

const scope = createGuestScope('areas');
const names = { personal: 'Pessoal', studies: 'Estudos', work: 'Trabalho' };
const workId = buildBuiltinAreaId(scope.id, 'work');
const personalId = buildBuiltinAreaId(scope.id, 'personal');
const studiesId = buildBuiltinAreaId(scope.id, 'studies');

function custom(overrides: Partial<Area> = {}): Area {
  return {
    ...createBuiltinArea(scope.id, 'work'),
    id: 'custom',
    builtinKey: null,
    name: 'Voluntariado',
    position: 'k',
    ...overrides,
  };
}

const disabledStudies = {
  ...createBuiltinArea(scope.id, 'studies'),
  enabled: false,
};
const areas = resolveAreas(scope.id, [disabledStudies, custom()]);

describe('areas', () => {
  it('offers the built-in areas without storing anything', () => {
    const builtins = resolveAreas(scope.id, []);

    expect(builtins.map((area) => area.builtinKey)).toEqual([
      'personal',
      'work',
      'studies',
    ]);
    expect(builtins.every((area) => area.enabled)).toBe(true);
    expect(builtins[0].syncStatus).toBe('local');
    expect(createBuiltinArea(createUserScope('u').id, 'work').syncStatus).toBe(
      'synced',
    );
  });

  it('replaces built-in areas by their stored version and sorts by rank', () => {
    expect(areas.map((area) => area.id)).toEqual([
      personalId,
      workId,
      studiesId,
      'custom',
    ]);
    expect(getEnabledAreas(areas).map((area) => area.id)).not.toContain(
      studiesId,
    );
  });

  it('names an area by its own name or by the locale', () => {
    expect(getAreaName(areas[1], names)).toBe('Trabalho');
    expect(getAreaName(custom(), names)).toBe('Voluntariado');
    expect(getAreaName(custom({ name: '' }), names)).toBe('');
  });

  it('validates area names', () => {
    const validate = (name: string, areaId?: string) =>
      validateAreaName({ areaId, areas, builtinNames: names, name });

    expect(validate('  ')).toBe('required');
    expect(validate('x'.repeat(41))).toBe('too_long');
    expect(validate(' trabalho ')).toBe('duplicate');
    expect(validate('Trabalho', workId)).toBeNull();
    expect(validate('Igreja')).toBeNull();
  });

  it('consolidates enabled and unassigned items and isolates one area', () => {
    const items = [
      { areaId: workId },
      { areaId: studiesId },
      { areaId: null },
      { areaId: 'unknown' },
      {},
    ];

    expect(filterByArea(items, areas, 'all')).toHaveLength(4);
    expect(filterByArea(items, areas, workId)).toEqual([{ areaId: workId }]);
    expect(filterByArea(items, areas, 'unassigned')).toHaveLength(3);
  });

  it('lets the root decide the area of the whole tree', () => {
    const tree = [
      { id: 'root', parentId: null, areaId: workId },
      { id: 'child', parentId: 'root', areaId: personalId },
      { id: 'orphan', parentId: 'missing', areaId: personalId },
      { id: 'loop-a', parentId: 'loop-b', areaId: null },
      { id: 'loop-b', parentId: 'loop-a', areaId: null },
    ];

    expect(
      filterTreeByArea(tree, areas, workId).map((item) => item.id),
    ).toEqual(['root', 'child']);
    expect(filterTreeByArea(tree, areas, 'all')).toHaveLength(5);
  });

  it('falls back to every area when the stored filter is unavailable', () => {
    expect(resolveAreaFilter(areas, workId)).toBe(workId);
    expect(resolveAreaFilter(areas, studiesId)).toBe('all');
    expect(resolveAreaFilter(areas, null)).toBe('all');
    expect(resolveAreaFilter(areas, 'unassigned')).toBe('unassigned');
  });

  it('chooses the area of a new item without guessing', () => {
    const resolve = (filter: string, lastAreaId: string | null = null) =>
      resolveCreationAreaId({ areas, filter, lastAreaId });

    expect(resolve(workId)).toBe(workId);
    expect(resolve('all')).toBeNull();
    expect(resolve('all', personalId)).toBe(personalId);
    expect(resolve('all', studiesId)).toBeNull();
    expect(resolve('unassigned', personalId)).toBeNull();
  });

  it('offers the shared categories and the ones of the area', () => {
    const tags = [
      { id: 'shared', areaId: null },
      { id: 'work', areaId: workId },
      { id: 'personal', areaId: personalId },
    ] as CategoryTag[];

    expect(
      filterCategoryTagsForArea(tags, workId).map((tag) => tag.id),
    ).toEqual(['shared', 'work']);
    expect(filterCategoryTagsForArea(tags, null).map((tag) => tag.id)).toEqual([
      'shared',
    ]);
  });
});
