import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { assertMigrationHistoryIsSynchronized } from './migration-history.mjs';

const workspaceRoot = process.cwd();
const envFilePath = path.resolve(
  workspaceRoot,
  process.env.SUPABASE_ENV_FILE ?? '.env.local',
);

loadEnvFile(envFilePath);

const command = process.argv[2];

if (!command) {
  printUsage();
  process.exit(1);
}

const extraArgs = process.argv.slice(3);

try {
  if (command === 'start') {
    await startSupabase(extraArgs);
    process.exit(0);
  }

  if (command === 'stop') {
    await executeSupabase(['stop', ...extraArgs]);
    process.exit(0);
  }

  if (command === 'status') {
    await executeSupabase(['status', ...extraArgs]);
    process.exit(0);
  }

  if (command === 'db:reset') {
    await executeSupabase(['db', 'reset', ...extraArgs]);
    process.exit(0);
  }

  if (command === 'migration:up:local') {
    await executeSupabase(['migration', 'up', '--local', ...extraArgs]);
    process.exit(0);
  }

  if (command === 'db:diff') {
    await executeSupabase(['db', 'diff', ...extraArgs]);
    process.exit(0);
  }

  if (command === 'db:diff:check') {
    const pendingSchema = await executeSupabase(['db', 'diff', ...extraArgs], {
      captureOutput: true,
      teeOutput: true,
    });

    if (pendingSchema.trim().length > 0) {
      console.error(
        'The declarative schema diverges from the applied migrations. Generate a migration with make supabase-migration-diff name=<nome>.',
      );
      process.exit(1);
    }

    process.exit(0);
  }

  if (command === 'db:lint') {
    await executeSupabase([
      'db',
      'lint',
      '--local',
      '--fail-on',
      'error',
      ...extraArgs,
    ]);
    process.exit(0);
  }

  if (command === 'test:db') {
    await executeSupabase(['test', 'db', 'supabase/tests', ...extraArgs]);
    process.exit(0);
  }

  if (command === 'benchmark:account') {
    const localEnvironment = await getBenchmarkEnvironment();
    await executeNodeScript('scripts/benchmark-account-rpc.mjs', {
      TICK_BENCHMARK_SUPABASE_ANON_KEY:
        localEnvironment.ANON_KEY ?? localEnvironment.PUBLISHABLE_KEY,
      TICK_BENCHMARK_SUPABASE_URL: localEnvironment.API_URL,
    });
    process.exit(0);
  }

  if (command === 'types:local') {
    const output = await executeSupabase(
      [
        'gen',
        'types',
        'typescript',
        '--local',
        '--schema',
        'public',
        ...extraArgs,
      ],
      { captureOutput: true },
    );

    writeTypes(output);
    process.exit(0);
  }

  if (command === 'prod:db:push') {
    ensureProductionCommandAllowed();
    await ensureLinkedProject();
    await executeSupabase([
      '--yes',
      'db',
      'push',
      '--linked',
      '--include-all',
      ...extraArgs,
    ]);
    process.exit(0);
  }

  if (command === 'prod:migrations:repair') {
    ensureProductionCommandAllowed();
    await ensureLinkedProject();
    await executeSupabase([
      '--yes',
      'migration',
      'repair',
      '--linked',
      '--status',
      'reverted',
      '20260517103000',
      '20260518110000',
      '20260527120000',
      '20260603000000',
      '20260619120000',
      ...extraArgs,
    ]);
    process.exit(0);
  }

  if (command === 'prod:migrations:check') {
    ensureProductionCommandAllowed();
    await ensureLinkedProject();
    const output = await executeSupabase(['migration', 'list', '--linked'], {
      captureOutput: true,
      teeOutput: true,
    });
    assertMigrationHistoryIsSynchronized(output);
    process.exit(0);
  }

  if (command === 'prod:credentials:check') {
    ensureProductionCommandAllowed();
    requireEnvVar('SUPABASE_DB_PASSWORD');
    await ensureLinkedProject();
    await executeSupabase(['migration', 'list', '--linked']);
    console.log('Supabase credentials verified.');
    process.exit(0);
  }

  if (command === 'prod:db:dry-run') {
    ensureProductionCommandAllowed();
    await ensureLinkedProject();
    await executeSupabase([
      '--yes',
      'db',
      'push',
      '--linked',
      '--include-all',
      '--dry-run',
      ...extraArgs,
    ]);
    process.exit(0);
  }

  if (command === 'prod:types') {
    ensureProductionCommandAllowed();
    await ensureLinkedProject();
    const output = await executeSupabase(
      [
        'gen',
        'types',
        'typescript',
        '--linked',
        '--schema',
        'public',
        ...extraArgs,
      ],
      { captureOutput: true },
    );

    writeTypes(output);
    process.exit(0);
  }

  if (command === 'prod:backup') {
    ensureProductionCommandAllowed();
    const databaseUrl = requireEnvVar('SUPABASE_DB_URL');
    const backupDirectory = path.resolve(
      workspaceRoot,
      process.env.TICK_BACKUP_DIRECTORY ?? '.next/backups',
    );
    mkdirSync(backupDirectory, { recursive: true });

    await executeSupabase([
      'db',
      'dump',
      '--db-url',
      databaseUrl,
      '-f',
      path.join(backupDirectory, 'roles.sql'),
      '--role-only',
    ]);
    await executeSupabase([
      'db',
      'dump',
      '--db-url',
      databaseUrl,
      '-f',
      path.join(backupDirectory, 'schema.sql'),
    ]);
    await executeSupabase([
      'db',
      'dump',
      '--db-url',
      databaseUrl,
      '-f',
      path.join(backupDirectory, 'data.sql'),
      '--use-copy',
      '--data-only',
      '-x',
      'storage.buckets_vectors',
      '-x',
      'storage.vector_indexes',
    ]);
    writeFileSync(
      path.join(backupDirectory, 'manifest.json'),
      JSON.stringify({ createdAt: new Date().toISOString(), version: 1 }),
      'utf8',
    );
    process.exit(0);
  }

  printUsage();
  process.exit(1);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

function printUsage() {
  console.log(`Usage: node scripts/supabase-cli.mjs <command>

Commands:
  start            Start the local Supabase stack
  stop             Stop the local Supabase stack
  status           Show local Supabase services and keys
  db:reset         Reset the local Supabase database
  migration:up:local  Apply pending migrations to the local database without resetting it
  db:diff          Diff migrations against supabase/schemas
  db:diff:check    Fail when supabase/schemas diverges from the migrations
  db:lint          Lint the local public schema
  test:db          Run pgTAP tests against the local database
  types:local      Generate src/lib/supabase/database.types.ts from local Supabase
  prod:db:dry-run  Preview production migrations on GitHub Actions only
  prod:db:push     Apply production migrations on GitHub Actions only
  prod:migrations:repair  Remove superseded migration versions from remote history
  prod:migrations:check  Fail when production migration history differs from the repository
  prod:credentials:check  Verify production Supabase token, project and database password on GitHub Actions only
  prod:types       Generate types from production on GitHub Actions only
  prod:backup      Create a logical production backup on GitHub Actions only

The script loads .env.local by default. Override it with SUPABASE_ENV_FILE=/path/to/file.
Production commands are blocked unless GITHUB_ACTIONS=true.`);
}

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) {
    return;
  }

  const fileContents = readFileSync(filePath, 'utf8');

  for (const rawLine of fileContents.split(/\r?\n/u)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      continue;
    }

    const separatorIndex = line.indexOf('=');

    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function requireEnvVar(name) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(
      `Missing ${name}. Add it to ${path.basename(envFilePath)} or export it in your shell.`,
    );
  }

  return value;
}

function ensureProductionCommandAllowed() {
  if (process.env.GITHUB_ACTIONS !== 'true') {
    throw new Error(
      'Production Supabase commands are restricted to GitHub Actions.',
    );
  }
}

function writeTypes(output) {
  const targetPath = path.resolve(
    workspaceRoot,
    'src/lib/supabase/database.types.ts',
  );

  mkdirSync(path.dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, output, 'utf8');
  console.log(
    `Wrote Supabase types to ${path.relative(workspaceRoot, targetPath)}.`,
  );
}

function parseStatusEnvironment(output) {
  return Object.fromEntries(
    output
      .split(/\r?\n/u)
      .map((line) => line.match(/^([A-Z_]+)="(.*)"$/u))
      .filter(Boolean)
      .map((match) => [match[1], match[2]]),
  );
}

async function getBenchmarkEnvironment() {
  let status = await executeSupabase(['status', '-o', 'env'], {
    captureOutput: true,
  });
  let environment = parseStatusEnvironment(status);

  if (environment.API_URL) {
    return environment;
  }

  await executeSupabase(['stop']);
  await executeSupabase(['start']);
  status = await executeSupabase(['status', '-o', 'env'], {
    captureOutput: true,
  });
  environment = parseStatusEnvironment(status);

  if (!environment.API_URL) {
    throw new Error('The local Supabase API is unavailable.');
  }

  return environment;
}

function executeNodeScript(scriptPath, environment) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.resolve(workspaceRoot, scriptPath)],
      {
        cwd: workspaceRoot,
        env: { ...process.env, ...environment },
        stdio: 'inherit',
      },
    );

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`Node script failed with exit code ${code}.`));
    });
  });
}

function resolveSupabaseExecutable() {
  const localBinary = path.resolve(
    workspaceRoot,
    process.platform === 'win32'
      ? 'node_modules/.bin/supabase.cmd'
      : 'node_modules/.bin/supabase',
  );

  if (existsSync(localBinary)) {
    return {
      executable: localBinary,
      argsPrefix: [],
    };
  }

  return {
    executable: process.platform === 'win32' ? 'npx.cmd' : 'npx',
    argsPrefix: ['supabase'],
  };
}

async function ensureLinkedProject() {
  const projectRef = requireEnvVar('SUPABASE_PROJECT_REF');
  await executeSupabase(['--yes', 'link', '--project-ref', projectRef]);
}

async function startSupabase(args) {
  try {
    await executeSupabase(['start', ...args], {
      captureOutput: true,
      teeOutput: true,
    });
    return;
  } catch (error) {
    if (!isRecoverablePartialStart(error)) {
      throw error;
    }

    console.warn(
      'Detected a partial Supabase local stack. Stopping it before retrying start...',
    );
    await executeSupabase(['stop']);
    await executeSupabase(['start', ...args]);
  }
}

function isRecoverablePartialStart(error) {
  const output = error instanceof Error ? error.output : undefined;

  if (typeof output !== 'string') {
    return false;
  }

  return (
    output.includes('supabase start is already running') &&
    output.includes('container is not running')
  );
}

async function executeSupabase(
  args,
  options = { captureOutput: false, teeOutput: false },
) {
  const { executable, argsPrefix } = resolveSupabaseExecutable();

  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...argsPrefix, ...args], {
      cwd: workspaceRoot,
      env: process.env,
      stdio: options.captureOutput ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });

    let stdout = '';
    let stderr = '';

    if (options.captureOutput) {
      child.stdout?.on('data', (chunk) => {
        const text = chunk.toString();
        stdout += text;

        if (options.teeOutput) {
          process.stdout.write(text);
        }
      });
      child.stderr?.on('data', (chunk) => {
        const text = chunk.toString();
        stderr += text;

        if (options.teeOutput) {
          process.stderr.write(text);
        }
      });
    }

    child.on('error', (error) => {
      reject(error);
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }

      const output = `${stdout}${stderr}`;
      const error = new Error(
        stderr.trim() ||
          stdout.trim() ||
          `Supabase CLI command failed with exit code ${code}.`,
      );
      error.output = output;

      reject(error);
    });
  });
}
