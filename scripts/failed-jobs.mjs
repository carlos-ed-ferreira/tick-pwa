const failedConclusions = new Set(['cancelled', 'failure', 'timed_out']);

export async function describeFailedJobs(runId, execute) {
  const { jobs } = JSON.parse(
    await execute('gh', ['run', 'view', String(runId), '--json', 'jobs']),
  );

  return jobs
    .filter((job) => failedConclusions.has(job.conclusion))
    .map((job) => {
      const step = (job.steps ?? []).find((candidate) =>
        failedConclusions.has(candidate.conclusion),
      );

      return step ? `- ${job.name}: ${step.name}` : `- ${job.name}`;
    })
    .join('\n');
}
