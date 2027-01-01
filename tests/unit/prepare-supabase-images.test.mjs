import { describe, expect, it, vi } from 'vitest';
import {
  prepareImages,
  resolveImages,
} from '../../scripts/prepare-supabase-images.mjs';

const services = `
   SERVICE IMAGE          | LOCAL      | LINKED
  ------------------------|------------|--------
   supabase/postgres      | 17.6.1.106 | -
   supabase/gotrue        | v2.188.1   | -
   postgrest/postgrest    | v14.10     | -
   supabase/realtime      | v2.86.3    | -
   supabase/storage-api   | v1.54.1    | -
   supabase/edge-runtime  | v1.73.13   | -
`;
const canonical = 'public.ecr.aws/supabase/postgres:17.6.1.106';
const mirror = 'ghcr.io/supabase/postgres:17.6.1.106';

function setup(pull = () => '') {
  const docker = vi.fn(async (args) => {
    if (args[0] === 'image') throw new Error('No such image');
    if (args[0] === 'pull') return pull(args.at(-1));
    return '';
  });
  return { docker, wait: vi.fn(), write: vi.fn() };
}

function pulls(docker) {
  return docker.mock.calls
    .map(([args]) => args)
    .filter(([command]) => command === 'pull')
    .map((args) => args.at(-1));
}

describe('Supabase image preparation', () => {
  it('reads the versions from the installed CLI for each job', () => {
    expect(resolveImages(services, 'account')).toEqual([
      'postgres:17.6.1.106',
      'gotrue:v2.188.1',
      'realtime:v2.86.3',
      'storage-api:v1.54.1',
      'postgrest:v14.10',
      'kong:2.8.1',
    ]);
    expect(resolveImages(services, 'database')).toEqual([
      'postgres:17.6.1.106',
      'gotrue:v2.188.1',
      'realtime:v2.86.3',
      'storage-api:v1.54.1',
      'edge-runtime:v1.73.13',
      'pg_prove:3.36',
    ]);
  });

  it('refuses an unknown set or a version the CLI does not report', () => {
    expect(() => resolveImages(services, 'other')).toThrow('image set');
    expect(() => resolveImages('', 'account')).toThrow('postgres');
  });

  it('pulls from the mirror and tags the name the CLI expects', async () => {
    const options = setup();

    await prepareImages(['postgres:17.6.1.106'], options);

    expect(pulls(options.docker)).toEqual([mirror]);
    expect(options.docker).toHaveBeenLastCalledWith(['tag', mirror, canonical]);
    expect(options.wait).not.toHaveBeenCalled();
  });

  it('falls back to the original registry when the mirror refuses', async () => {
    const options = setup((image) => {
      if (image === mirror) throw new Error('Data limit exceeded');
    });

    await prepareImages(['postgres:17.6.1.106'], options);

    expect(pulls(options.docker)).toEqual([mirror, canonical]);
    expect(options.docker).not.toHaveBeenCalledWith(
      expect.arrayContaining(['tag']),
    );
  });

  it('waits longer between rounds and stops with the last reason', async () => {
    const options = setup(() => {
      throw new Error('Data limit exceeded');
    });

    await expect(
      prepareImages(['postgres:17.6.1.106'], options),
    ).rejects.toThrow(/postgres:17\.6\.1\.106.*Data limit exceeded/su);
    expect(pulls(options.docker)).toHaveLength(6);
    expect(options.wait.mock.calls).toEqual([[15_000], [45_000]]);
  });

  it('does not download an image that is already present', async () => {
    const options = setup();
    options.docker.mockImplementation(async () => '');

    await prepareImages(['postgres:17.6.1.106'], options);

    expect(pulls(options.docker)).toEqual([]);
  });
});
