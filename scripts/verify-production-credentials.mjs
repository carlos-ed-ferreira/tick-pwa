import { randomUUID } from 'node:crypto';
import { listRuns, poll } from './publish-release.mjs';

const workflow = 'production-credentials.yml';

async function isWorkflowOnMain(execute) {
  try {
    await execute('gh', [
      'api',
      `repos/{owner}/{repo}/contents/.github/workflows/${workflow}?ref=main`,
      '--silent',
    ]);
    return true;
  } catch (error) {
    if (`${error.stderr ?? ''} ${error.message}`.includes('HTTP 404')) {
      return false;
    }
    throw error;
  }
}

export async function verifyProductionCredentials({
  execute,
  wait,
  write,
  requestId = randomUUID(),
  discoveryAttempts = 30,
  verificationAttempts = 90,
}) {
  if (!(await isWorkflowOnMain(execute))) {
    write(
      'A verificação de credenciais de produção ainda não está na main; a publicação segue sem ela.',
    );
    return;
  }

  const title = `Production credentials (${requestId})`;
  write(`Verificando credenciais de produção: ${title}`);
  await execute('gh', [
    'workflow',
    'run',
    workflow,
    '--ref',
    'main',
    '-f',
    `request_id=${requestId}`,
  ]);

  const verifications = listRuns(
    execute,
    workflow,
    ['--event', 'workflow_dispatch', '--limit', '20'],
    'databaseId,displayTitle,url',
  );
  const run = await poll(
    async () =>
      (await verifications()).find(
        (candidate) => candidate.displayTitle === title,
      ),
    Boolean,
    wait,
    discoveryAttempts,
    2000,
    `Run não localizado: ${title}. A main não foi alterada.`,
  );
  const result = await poll(
    async () =>
      JSON.parse(
        await execute('gh', [
          'run',
          'view',
          String(run.databaseId),
          '--json',
          'status,conclusion',
        ]),
      ),
    (candidate) => candidate.status === 'completed',
    wait,
    verificationAttempts,
    10000,
    `A verificação de credenciais não concluiu no prazo: ${run.url}. A main não foi alterada.`,
  );

  if (result.conclusion !== 'success') {
    throw new Error(
      `Credenciais de produção reprovadas: ${run.url}. Corrija os secrets do environment production antes de publicar; a main não foi alterada.`,
    );
  }

  write(`Credenciais de produção confirmadas: ${run.url}`);
}
