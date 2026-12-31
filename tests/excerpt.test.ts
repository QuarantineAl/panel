import { expect, test } from 'vitest';
import { reason } from '../components/ComponentChange.tsx';
import { excerpt } from '../lib/components.ts';

const FAILED = '##[error]Process completed with exit code 1.';
const lines = (n: number, text = 'starting') => Array.from({ length: n }, (_, i) => `${text} ${i}`);

// After the first error the deploy starts the old version again, and the job
// then cleans up. Neither says why it failed.
test('a deploy that went back: the error that made it go back', () => {
  const log = excerpt([
    ...lines(200),
    '[quarantine] waiting for n8n to stay up (at most 120s)...',
    '[quarantine] ERROR: n8n does not stay up — check: docker logs n8n',
    '[quarantine] putting /opt/quarantine/org back at c36c45e',
    '[quarantine] WARN: start with core 1.33.0 failed; starting it again on org c36c45e',
    ...lines(150),
    '[quarantine] ERROR: deploy failed; started again with core 1.33.0 on org c36c45e; core/current still points at 1.33.0',
    FAILED, ...lines(40, 'cleaning up'),
  ]);
  expect(reason(log)).toBe('n8n does not stay up — check: docker logs n8n');
  expect(log).toHaveLength(30);
  expect(log.at(-1)).toContain('does not stay up');
});

test('the second start failed too: still the first error', () => {
  const log = excerpt(['[quarantine] ERROR: no space left', '[quarantine] WARN: start with core 1.33.0 failed; starting again with core 1.32.0',
    '[quarantine] ERROR: still no space', '[quarantine] ERROR: deploy failed; core/current still points at 1.32.0', FAILED]);
  expect(reason(log)).toBe('no space left');
});

test('a failed check: what the check said', () => {
  const log = excerpt(['[quarantine] ERROR: n8n needs postgres', '[quarantine] ERROR: core 1.33.0 check failed; nothing was started and core/current is unchanged', FAILED, ...lines(40, 'cleaning up')]);
  expect(reason(log)).toBe('n8n needs postgres');
});

test('when only the summary says something, that is shown', () => {
  const only = '[quarantine] ERROR: deploy failed; core/current still points at 1.32.0';
  expect(reason(excerpt([...lines(50), only, FAILED, ...lines(40, 'cleaning up')]))).toBe('deploy failed; core/current still points at 1.32.0');
});

test('other failures: the end of the step that failed', () => {
  expect(reason(excerpt(['[quarantine] ERROR: there is no image n8n:9', FAILED, ...lines(40, 'cleaning up')]))).toBe('there is no image n8n:9');
  expect(excerpt([...lines(50), FAILED, ...lines(40, 'cleaning up')]).at(-1)).toBe(FAILED);
  expect(excerpt(lines(50)).at(-1)).toBe('starting 49');
  expect(excerpt([])).toEqual([]);
});
