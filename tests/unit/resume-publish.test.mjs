import { describe, expect, it, vi } from 'vitest';
import { resumePublication } from '../../scripts/resume-publish.mjs';

const sha = 'a'.repeat(40);

function setup(overrides = {}) {
  const state = {
    ci: [
      {
        databaseId: 7,
        status: 'completed',
        conclusion: 'success',
        headSha: sha,
        url: 'ci-url',
      },
    ],
    productions: [],
    attempt: 1,
    attemptAfterRerun: 2,
    conclusionAfterRerun: null,
    ...overrides,
  };
  const execute = vi.fn(async (command, args) => {
    if (args[0] === 'auth') return '';
    if (args[0] === 'api') return `${sha}\n`;
    if (args[1] === 'list')
      return JSON.stringify(
        args.includes('app-ci.yml') ? state.ci : state.productions,
      );
    if (args[1] === 'rerun') {
      if (state.rerunError) throw state.rerunError;
      state.attempt = state.attemptAfterRerun;
      return '';
    }
    if (args.includes('jobs'))
      return JSON.stringify({
        jobs: [
          {
            name: 'Check end-to-end',
            conclusion: 'failure',
            steps: [{ name: 'Run local tests', conclusion: 'failure' }],
          },
        ],
      });
    return JSON.stringify({ attempt: state.attempt });
  });
  const options = {
    execute,
    wait: vi.fn(),
    write: vi.fn(),
    release: vi.fn(),
    verifyCredentials: vi.fn(),
    rerunAttempts: 2,
  };
  return { execute, options, state };
}

function reruns(execute) {
  return execute.mock.calls.filter(([, args]) => args[1] === 'rerun');
}

describe('resuming a publication', () => {
  it('publishes the current main without repeating an approved CI', async () => {
    const { execute, options } = setup();

    await resumePublication(options);

    expect(options.verifyCredentials).toHaveBeenCalledTimes(1);
    expect(reruns(execute)).toHaveLength(0);
    expect(options.release).toHaveBeenCalledWith(
      sha,
      expect.objectContaining({ execute }),
    );
  });

  it('repeats only the failed jobs once and names them', async () => {
    const { execute, options, state } = setup();
    state.ci[0].conclusion = 'failure';

    await resumePublication(options);

    expect(reruns(execute)).toEqual([
      ['gh', ['run', 'rerun', '7', '--failed']],
    ]);
    expect(options.write).toHaveBeenCalledWith(
      expect.stringContaining('Check end-to-end: Run local tests'),
    );
    expect(options.release).toHaveBeenCalledTimes(1);
  });

  it.each(['in_progress', 'queued'])(
    'lets the release wait for a CI that is %s',
    async (status) => {
      const { execute, options, state } = setup();
      state.ci[0] = { ...state.ci[0], status, conclusion: '' };

      await resumePublication(options);

      expect(reruns(execute)).toHaveLength(0);
      expect(options.release).toHaveBeenCalledTimes(1);
    },
  );

  it('stops when GitHub does not start the new attempt', async () => {
    const { options, state } = setup({ attemptAfterRerun: 1 });
    state.ci[0].conclusion = 'failure';

    await expect(resumePublication(options)).rejects.toThrow('ci-url');
    expect(options.release).not.toHaveBeenCalled();
  });

  it('stops when GitHub refuses the repetition', async () => {
    const { options, state } = setup({
      rerunError: new Error('cannot be rerun'),
    });
    state.ci[0].conclusion = 'failure';

    await expect(resumePublication(options)).rejects.toThrow('cannot be rerun');
    expect(options.release).not.toHaveBeenCalled();
  });

  it.each([
    ['in_progress', '', 'em andamento'],
    ['queued', '', 'em andamento'],
    ['completed', 'failure', 'Confira migrations e deployment'],
    ['completed', 'cancelled', 'Confira migrations e deployment'],
  ])(
    'refuses a second request when production is %s %s',
    async (status, conclusion, message) => {
      const { execute, options } = setup({
        productions: [
          { status, conclusion, headSha: sha, url: 'production-url' },
        ],
      });

      await expect(resumePublication(options)).rejects.toThrow(message);
      expect(reruns(execute)).toHaveLength(0);
      expect(options.verifyCredentials).not.toHaveBeenCalled();
      expect(options.release).not.toHaveBeenCalled();
    },
  );

  it('does nothing when the commit is already in production', async () => {
    const { options } = setup({
      productions: [
        { status: 'completed', conclusion: 'success', headSha: sha, url: 'u' },
      ],
    });

    await resumePublication(options);

    expect(options.release).not.toHaveBeenCalled();
    expect(options.write).toHaveBeenLastCalledWith(
      expect.stringContaining('já foi publicado'),
    );
  });

  it('ignores finished publications of other commits but not running ones', async () => {
    const other = { headSha: 'b'.repeat(40), url: 'other-url' };
    const finished = setup({
      productions: [{ ...other, status: 'completed', conclusion: 'failure' }],
    });

    await resumePublication(finished.options);
    expect(finished.options.release).toHaveBeenCalledTimes(1);

    const running = setup({
      productions: [{ ...other, status: 'in_progress', conclusion: '' }],
    });

    await expect(resumePublication(running.options)).rejects.toThrow(
      'other-url',
    );
  });
});
