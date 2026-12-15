import { describe, expect, it, vi } from 'vitest';
import { verifyProductionCredentials } from '../../scripts/verify-production-credentials.mjs';

const requestId = 'request-test';
const run = {
  databaseId: 7,
  displayTitle: `Production credentials (${requestId})`,
  url: 'https://github.com/example/tick/actions/runs/7',
};

function createMissingWorkflowError() {
  const error = new Error('gh: Not Found (HTTP 404)');
  error.stderr = 'gh: Not Found (HTTP 404)';
  return error;
}

function setup(overrides = {}) {
  const state = {
    runs: [run],
    result: { status: 'completed', conclusion: 'success' },
    ...overrides,
  };
  const execute = vi.fn(async (command, args) => {
    if (args[0] === 'api') {
      if (state.lookupError) throw state.lookupError;
      return '';
    }
    if (args[0] === 'workflow') return '';
    if (args[1] === 'list') return JSON.stringify(state.runs);
    return JSON.stringify(state.result);
  });
  const options = {
    execute,
    wait: vi.fn(),
    write: vi.fn(),
    requestId,
    discoveryAttempts: 2,
    verificationAttempts: 2,
  };
  return { state, options, execute };
}

describe('production credentials verification', () => {
  it('dispatches the verification on main and follows only its own request', async () => {
    const { options, execute } = setup({
      runs: [{ ...run, displayTitle: 'another request' }, run],
    });

    await verifyProductionCredentials(options);

    expect(execute).toHaveBeenCalledWith('gh', [
      'workflow',
      'run',
      'production-credentials.yml',
      '--ref',
      'main',
      '-f',
      `request_id=${requestId}`,
    ]);
    expect(execute).toHaveBeenCalledWith('gh', [
      'run',
      'view',
      '7',
      '--json',
      'status,conclusion',
    ]);
    expect(options.write).toHaveBeenCalledWith(
      expect.stringContaining('Credenciais de produção confirmadas'),
    );
  });

  it('waits until the verification run completes', async () => {
    const { state, options } = setup({
      result: { status: 'in_progress', conclusion: '' },
    });
    options.wait.mockImplementation(async () => {
      state.result = { status: 'completed', conclusion: 'success' };
    });

    await verifyProductionCredentials(options);

    expect(options.wait).toHaveBeenCalled();
  });

  it('stops the publication with the run link when a credential is rejected', async () => {
    const { options } = setup({
      result: { status: 'completed', conclusion: 'failure' },
    });

    await expect(verifyProductionCredentials(options)).rejects.toThrow(
      `Credenciais de produção reprovadas: ${run.url}`,
    );
  });

  it('stops the publication when the verification never completes', async () => {
    const { options } = setup({
      result: { status: 'in_progress', conclusion: '' },
    });

    await expect(verifyProductionCredentials(options)).rejects.toThrow(run.url);
  });

  it('stops the publication when its run cannot be found', async () => {
    const { options } = setup({ runs: [] });

    await expect(verifyProductionCredentials(options)).rejects.toThrow(
      `Production credentials (${requestId})`,
    );
  });

  it('continues with a warning while the verification workflow is not on main', async () => {
    const { state, options, execute } = setup();
    state.lookupError = createMissingWorkflowError();

    await verifyProductionCredentials(options);

    expect(execute).toHaveBeenCalledTimes(1);
    expect(options.write).toHaveBeenCalledWith(
      expect.stringContaining('ainda não está na main'),
    );
  });

  it('stops the publication when the workflow lookup fails for another reason', async () => {
    const { state, options } = setup();
    state.lookupError = new Error('gh: Server Error (HTTP 502)');

    await expect(verifyProductionCredentials(options)).rejects.toThrow(
      'HTTP 502',
    );
  });
});
