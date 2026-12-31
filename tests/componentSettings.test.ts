import { expect, test } from 'vitest';
import { misfit, shown } from '../lib/componentSettings.ts';

const of = (type: string, over: object = {}) => ({ type, min: '', max: '', options: [], default: '', ...over }) as any;
const CHOICE = of('choice', { options: [{ value: '30s', title: '30 seconds' }, { value: '0', title: 'No limit' }], default: '30s' });

test.each([
  [of('number', { min: '50', max: '1000' }), '50', null], [of('number', { min: '50' }), '49', 'The lowest is 50.'],
  [of('number', { max: '1000' }), '1001', 'The highest is 1000.'], [of('number'), '-1', null], [of('number'), '20.5', 'This must be a whole number.'], [of('number'), '1e3', 'This must be a whole number.'], [of('number'), '010', 'This must be a whole number.'],
  [of('size', { min: '512MB' }), '1GB', null], [of('size', { min: '512MB' }), '511MB', 'The lowest is 512MB.'], [of('size', { max: '1GB' }), '1025MB', 'The highest is 1GB.'],
  [of('size'), '1g', 'Write a size like 512MB or 2GB.'],
  [CHOICE, '0', null], [CHOICE, '*', 'This is not one of the choices.'],
  [of('switch'), 'true', null], [of('switch'), 'yes', 'This must be on or off.'],
  [of('text'), 'Our shop & co; a=b', null], [of('text'), '${SECRET}', expect.stringContaining('$')], [of('text'), 'a\nb', expect.any(String)], [of('text'), ' a', expect.stringContaining('space')], [of('text'), 'x'.repeat(501), expect.stringContaining('500')],
])('%o takes %s: %s', (setting, value, says) => { expect(misfit(setting, value)).toEqual(says); });

test('values as people read them', () => {
  expect(shown(CHOICE, '0')).toBe('No limit');
  expect(shown(CHOICE, null)).toBe('30 seconds, the default');
  expect(shown(of('switch', { default: 'false' }), null)).toBe('Off, the default');
  expect(shown(of('text'), null)).toBe('Not set');
  expect(shown(of('text', { default: 'x' }), '')).toBe('Empty');
});
