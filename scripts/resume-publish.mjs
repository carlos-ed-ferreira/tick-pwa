import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describeFailedJobs } from './failed-jobs.mjs';
import { delay, executeCommand } from './publish-branch.mjs';
import { listRuns, poll, publishApprovedCommit } from './publish-release.mjs';
import { verifyProductionCredentials } from './verify-production-credentials.mjs';

async function readMainSha(execute) {
  return (
    await execute('gh', [
      'api',
      'repos/{owner}/{repo}/commits/main',
      '--jq',
      '.sha',
    ])
  ).trim();
}

async function isAlreadyPublished(sha, execute) {
  const productions = await listRuns(
    execute,
    'supabase-migrations.yml',
    ['--event', 'workflow_dispatch', '--limit', '20'],
    'status,conclusion,headSha,url',
  )();
  const running = productions.find((run) => run.status !== 'completed');

  if (running) {
    throw new Error(
      `Já existe uma publicação em andamento: ${running.url}. Nenhum pedido novo foi enviado.`,
    );
  }

  const latest = productions.find((run) => run.headSha === sha);

  if (!latest) {
    return false;
  }

  if (latest.conclusion !== 'success') {
    throw new Error(
      `A publicação deste commit já começou e não foi concluída (${latest.conclusion}): ${latest.url}. Confira migrations e deployment e siga o runbook antes de repetir.`,
    );
  }

  return true;
}

async function repeatFailedCi(sha, { execute, wait, write, rerunAttempts }) {
  const [ci] = await listRuns(
    execute,
    'app-ci.yml',
    ['--event', 'push', '--commit', sha, '--limit', '1'],
    'databaseId,status,conclusion,url',
  )();

  if (ci?.status !== 'completed' || ci.conclusion === 'success') {
    return;
  }

  const readAttempt = async () =>
    JSON.parse(
      await execute('gh', [
        'run',
        'view',
        String(ci.databaseId),
        '--json',
        'attempt',
      ]),
    ).attempt;
  const previousAttempt = await readAttempt();

  write(
    `Repetindo uma vez os jobs reprovados do App CI: ${ci.url}\n${await describeFailedJobs(ci.databaseId, execute)}`,
  );
  await execute('gh', ['run', 'rerun', String(ci.databaseId), '--failed']);
  await poll(
    readAttempt,
    (attempt) => attempt > previousAttempt,
    wait,
    rerunAttempts,
    2000,
    `O GitHub não confirmou a repetição: ${ci.url}. Nenhuma publicação foi solicitada.`,
  );
}

export async function resumePublication({
  execute = executeCommand,
  wait = delay,
  write = console.log,
  release = publishApprovedCommit,
  verifyCredentials = verifyProductionCredentials,
  rerunAttempts = 30,
} = {}) {
  await execute('gh', ['auth', 'status']);
  const sha = await readMainSha(execute);

  if (await isAlreadyPublished(sha, execute)) {
    write(`O commit atual da main já foi publicado: ${sha}`);
    return;
  }

  await verifyCredentials({ execute, wait, write });
  await repeatFailedCi(sha, { execute, wait, write, rerunAttempts });
  await release(sha, { execute, wait, write });
  write(`Publicação concluída: ${sha}`);
}

const executedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';

if (executedFile === fileURLToPath(import.meta.url)) {
  try {
    await resumePublication();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
