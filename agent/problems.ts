// The agent does the same thing again and again: log a problem when it starts
// and when it ends, not every time. Kept: what was logged since it last worked.
export type Problems = ReturnType<typeof createProblems>;

export function createProblems(log: (line: string) => void) {
  const problems = new Map<string, Set<string>>();
  return {
    problem(about: string, line: string) {
      const logged = problems.get(about) ?? new Set();
      if (!logged.has(line)) log(line);
      problems.set(about, logged.add(line));
    },
    fine(about: string, line?: string) {
      if (problems.delete(about) && line) log(line);
    },
    forget(gone: (about: string) => boolean) {
      for (const about of problems.keys()) if (gone(about)) problems.delete(about);
    },
  };
}

// Why a request failed. Not error.message: it can quote the request, token
// included.
export function reason(error: unknown): string {
  const { name, cause } = error as Error;
  return name === 'TimeoutError' ? 'no answer' : (cause as NodeJS.ErrnoException | undefined)?.code ?? name;
}
