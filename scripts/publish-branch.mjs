import { execFile } from 'node:child_process';
import { describeFailedJobs } from './failed-jobs.mjs';
import { publishApprovedCommit } from './publish-release.mjs';
import { verifyProductionCredentials } from './verify-production-credentials.mjs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function publishDevelopmentBranch({
  execute = executeCommand,
  wait = delay,
  write = console.log,
  release = publishApprovedCommit,
  verifyCredentials = verifyProductionCredentials,
} = {}) {
  const branch = (await execute('git', ['branch', '--show-current'])).trim();

  if (branch !== 'dev') {
    throw new Error('Execute a publicação a partir da branch dev.');
  }

  const worktree = (await execute('git', ['status', '--porcelain'])).trim();

  if (worktree) {
    throw new Error('Faça commit das alterações antes de publicar.');
  }

  await execute('gh', ['auth', 'status']);
  await verifyCredentials({ execute, wait, write });
  await execute('git', ['fetch', 'origin', 'main']);
  await execute('git', ['merge', '--no-edit', 'origin/main']);
  await execute('git', ['push', '--set-upstream', 'origin', 'dev']);

  const openPullRequest = (
    await execute('gh', [
      'pr',
      'list',
      '--base',
      'main',
      '--head',
      'dev',
      '--state',
      'open',
      '--json',
      'url',
      '--jq',
      '.[0].url',
    ])
  ).trim();
  const pullRequest =
    openPullRequest ||
    (
      await execute('gh', [
        'pr',
        'create',
        '--base',
        'main',
        '--head',
        'dev',
        '--fill',
      ])
    ).trim();

  if (!pullRequest) {
    throw new Error('O GitHub não retornou a URL do pull request.');
  }

  const notificationsIgnored = await ignorePullRequestNotifications(
    pullRequest,
    execute,
  );
  await waitForRequiredChecks(pullRequest, execute, wait, write);
  await execute('gh', ['pr', 'merge', pullRequest, '--auto', '--squash']);
  await waitForMergedPullRequest(pullRequest, execute, wait);
  const mergedSha = (
    await execute('gh', [
      'pr',
      'view',
      pullRequest,
      '--json',
      'mergeCommit',
      '--jq',
      '.mergeCommit.oid',
    ])
  ).trim();
  await finalizePullRequestNotifications(
    pullRequest,
    notificationsIgnored,
    execute,
    write,
  );
  await execute('git', ['fetch', 'origin', 'main']);
  await execute('git', ['merge', '--no-edit', 'origin/main']);
  await execute('git', ['push', 'origin', 'dev']);
  write(`Main atualizada: ${pullRequest}`);
  await release(mergedSha, { execute, wait, write });
  write(`Publicação concluída: ${mergedSha}`);
}

async function ignorePullRequestNotifications(pullRequest, execute) {
  try {
    const pullRequestId = (
      await execute('gh', [
        'pr',
        'view',
        pullRequest,
        '--json',
        'id',
        '--jq',
        '.id',
      ])
    ).trim();

    if (!pullRequestId) {
      throw new Error('O GitHub não retornou o identificador do pull request.');
    }

    await execute('gh', [
      'api',
      'graphql',
      '--silent',
      '-f',
      'query=mutation($subscribableId: ID!) { updateSubscription(input: { subscribableId: $subscribableId, state: IGNORED }) { subscribable { viewerSubscription } } }',
      '-F',
      `subscribableId=${pullRequestId}`,
    ]);
    return true;
  } catch {
    return false;
  }
}

async function finalizePullRequestNotifications(
  pullRequest,
  notificationsIgnored,
  execute,
  write,
) {
  const pullRequestNumber = pullRequest.split('/').pop();
  let notificationThreadId;

  try {
    notificationThreadId = (
      await execute('gh', [
        'api',
        '--method',
        'GET',
        'repos/{owner}/{repo}/notifications',
        '-F',
        'all=true',
        '--paginate',
        '--jq',
        `.[] | select(.subject.type == "PullRequest" and (.subject.url | endswith("/pulls/${pullRequestNumber}"))) | .id`,
      ])
    ).trim();
  } catch {
    if (!notificationsIgnored) {
      write('Não foi possível silenciar as notificações do pull request.');
    }
    write('Não foi possível remover a notificação do pull request.');
    return;
  }

  if (!notificationThreadId) {
    if (!notificationsIgnored) {
      write('Não foi possível silenciar as notificações do pull request.');
    }
    return;
  }

  if (!notificationsIgnored) {
    try {
      await execute('gh', [
        'api',
        '--method',
        'PUT',
        '--silent',
        `notifications/threads/${notificationThreadId}/subscription`,
        '-F',
        'ignored=true',
      ]);
    } catch {
      write('Não foi possível silenciar as notificações do pull request.');
    }
  }

  try {
    await execute('gh', [
      'api',
      '--method',
      'DELETE',
      '--silent',
      `notifications/threads/${notificationThreadId}`,
    ]);
  } catch {
    write('Não foi possível remover a notificação do pull request.');
  }
}

async function waitForRequiredChecks(pullRequest, execute, wait, write) {
  write(`Aguardando os checks obrigatórios: ${pullRequest}`);

  for (let attempt = 0; attempt < 360; attempt += 1) {
    try {
      await execute('gh', [
        'pr',
        'checks',
        pullRequest,
        '--required',
        '--watch',
        '--fail-fast',
      ]);
      return;
    } catch (error) {
      if (!isMissingRequiredChecksError(error)) {
        throw await explainFailedChecks(pullRequest, execute, error);
      }

      if (attempt === 0) {
        write(
          'O GitHub ainda não registrou os checks obrigatórios. Aguardando por até uma hora.',
        );
      }
    }

    await wait(10_000);
  }

  throw new Error(
    `O GitHub não registrou os checks obrigatórios dentro de uma hora. Consulte ${pullRequest}. Nenhum merge ou deploy foi solicitado.`,
  );
}

async function explainFailedChecks(pullRequest, execute, error) {
  try {
    const checks = JSON.parse(
      await execute('gh', [
        'pr',
        'checks',
        pullRequest,
        '--required',
        '--json',
        'bucket,link,name',
      ]),
    );
    const failed = checks.filter(({ bucket }) =>
      ['cancel', 'fail'].includes(bucket),
    );
    const runId = failed
      .map(({ link }) => link.match(/\/actions\/runs\/(\d+)/u)?.[1])
      .find(Boolean);

    if (!runId) {
      return error;
    }

    return new Error(
      `Check obrigatório reprovado: ${pullRequest}\n${await describeFailedJobs(runId, execute)}\nNenhum merge ou deploy foi solicitado. Se a causa for instabilidade, espere o run terminar, use make actions-rerun-failed run=${runId} e repita make publish.`,
      { cause: error },
    );
  } catch {
    return error;
  }
}

function isMissingRequiredChecksError(error) {
  const message = error instanceof Error ? error.message : String(error);
  const stderr =
    error && typeof error === 'object' && 'stderr' in error
      ? String(error.stderr)
      : '';

  return `${message}\n${stderr}`.includes('no required checks reported');
}

async function waitForMergedPullRequest(pullRequest, execute, wait) {
  while (true) {
    const state = (
      await execute('gh', [
        'pr',
        'view',
        pullRequest,
        '--json',
        'state',
        '--jq',
        '.state',
      ])
    ).trim();

    if (state === 'MERGED') {
      return;
    }

    if (state !== 'OPEN') {
      throw new Error(`O pull request terminou no estado ${state}.`);
    }

    await wait(2_000);
  }
}

export function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function executeCommand(command, args) {
  const { stdout, stderr } = await execFileAsync(command, args, {
    cwd: process.cwd(),
    encoding: 'utf8',
  });

  if (stderr) {
    process.stderr.write(stderr);
  }

  return stdout;
}

const executedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';

if (executedFile === fileURLToPath(import.meta.url)) {
  try {
    await publishDevelopmentBranch();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
