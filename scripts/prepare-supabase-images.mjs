import { execFile } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const expectedRegistry = 'public.ecr.aws';
const registries = ['ghcr.io', expectedRegistry];
const roundDelays = [15_000, 45_000];
const pullTimeout = 300_000;
const sharedServices = ['postgres', 'gotrue', 'realtime', 'storage-api'];
const imageSets = {
  account: { pinned: ['kong:2.8.1'], services: ['postgrest'] },
  database: { pinned: ['pg_prove:3.36'], services: ['edge-runtime'] },
};

export function resolveImages(servicesOutput, setName) {
  const set = imageSets[setName];

  if (!set) {
    throw new Error(
      `Unknown Supabase image set. Use one of: ${Object.keys(imageSets).join(', ')}.`,
    );
  }

  const versions = new Map(
    servicesOutput
      .split(/\r?\n/u)
      .map((line) => line.split('|').map((cell) => cell.trim()))
      .filter(([name, version]) => name?.includes('/') && version)
      .map(([name, version]) => [name.split('/').pop(), version]),
  );
  const images = [...sharedServices, ...set.services].map((service) => {
    const version = versions.get(service);

    if (!version) {
      throw new Error(`The Supabase CLI did not report a ${service} version.`);
    }

    return `${service}:${version}`;
  });

  return [...images, ...set.pinned];
}

async function isPresent(image, docker) {
  try {
    await docker(['image', 'inspect', image]);
    return true;
  } catch {
    return false;
  }
}

async function prepareImage(image, { docker, wait, write }) {
  const expected = `${expectedRegistry}/supabase/${image}`;

  if (await isPresent(expected, docker)) {
    return;
  }

  let lastError;

  for (let round = 0; round <= roundDelays.length; round += 1) {
    for (const registry of registries) {
      const source = `${registry}/supabase/${image}`;

      try {
        await docker(['pull', '--quiet', source]);

        if (source !== expected) {
          await docker(['tag', source, expected]);
        }

        write(`Ready: ${image} (${registry})`);
        return;
      } catch (error) {
        lastError = error;
        write(`Unavailable: ${source}`);
      }
    }

    if (round < roundDelays.length) {
      await wait(roundDelays[round]);
    }
  }

  throw new Error(
    `No registry provided ${image}. This is a download failure, not a test failure. Last reason: ${lastError.message}`,
  );
}

export async function prepareImages(images, options) {
  await Promise.all(images.map((image) => prepareImage(image, options)));
}

const executedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';

if (executedFile === fileURLToPath(import.meta.url)) {
  try {
    const { stdout } = await execFileAsync(
      path.resolve('node_modules/.bin/supabase'),
      ['services'],
    );

    await prepareImages(resolveImages(stdout, process.argv[2]), {
      docker: (args) =>
        execFileAsync('docker', args, {
          timeout: args[0] === 'pull' ? pullTimeout : undefined,
        }),
      wait: (milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds)),
      write: console.log,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
