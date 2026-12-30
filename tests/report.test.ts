import { expect, test } from 'vitest';
import { reportSchema } from '../lib/report.ts';
import { report } from './helpers/report.ts';

const reads = (over: object) => reportSchema.safeParse({ ...report(), ...over }).success;
const withComponent = (over: object) => ({ components: [{ ...report().components[0], ...over }] });

test('the example report can be read', () => {
  expect(report().components.map((c) => c.name)).toEqual(['postgres', 'uptime-kuma', 'n8n']);
});

test('refuses what it does not know or trust', () => {
  expect(reads({ schema: 2 })).toBe(false);
  expect(reads({ components: Array(201).fill(report().components[0]) })).toBe(false);
  expect(reads(withComponent({ containers: Array(51).fill(report().components[0].containers[0]) }))).toBe(false);
  for (const url of ['javascript:alert(1)', 'http://a.test', '//a.test', 'https:']) expect(reads(withComponent({ url })), url).toBe(false);
  expect(reads(withComponent({ url: 'https://a.test' }))).toBe(true);
});

test('drops fields it does not know, cuts long text', () => {
  const parsed = reportSchema.parse({ ...report(), extra: 1, ...withComponent({ secret: 'x', title: 'a'.repeat(900) }) });
  expect(parsed).not.toHaveProperty('extra');
  expect(parsed.components[0]).not.toHaveProperty('secret');
  expect(parsed.components[0].title).toHaveLength(500);
});

test('an unknown category or a missing optional field from another core version is no reason to refuse', () => {
  const parsed = reportSchema.parse({ ...report(), ...withComponent({ category: 'new', services: undefined }) });
  expect(parsed.components[0]).toMatchObject({ category: 'tools', services: [] });
});
