// The settings a component declares in the platform's catalog, and which values
// fit. The server checks the same again (`lib/settings.sh` in
// QuarantineAl/platform); here it is for the words next to the field.
import { z } from 'zod';

const text = z.string().transform((value) => value.slice(0, 1000).toWellFormed());
export const settingSchema = z.object({
  key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/),
  title: text, help: text,
  type: z.enum(['text', 'number', 'size', 'choice', 'switch']),
  default: text, min: text, max: text,
  options: z.array(z.object({ value: text, title: text })).max(100),
  restarts: z.boolean(),
  value: text.nullable(), // null: the default
});
export type Setting = z.infer<typeof settingSchema>;
export const secretSchema = z.object({ key: z.string().regex(/^[A-Z][A-Z0-9_]{0,99}$/), title: text, help: text, set: z.boolean() });
export type Secret = z.infer<typeof secretSchema>;
// null takes a setting back to its default.
export const valuesSchema = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/), z.string().max(500).nullable())
  .refine((values) => Object.keys(values).length > 0 && Object.keys(values).length <= 30);
export type Values = z.infer<typeof valuesSchema>;

const megabytes = (size: string): number | null => {
  const [, amount, unit] = size.match(/^([1-9][0-9]{0,6})(MB|GB)$/) ?? [];
  return amount ? Number(amount) * (unit === 'GB' ? 1024 : 1) : null;
};

export function misfit({ type, min, max, options }: Pick<Setting, 'type' | 'min' | 'max' | 'options'>, value: string): string | null {
  const range = (now: number, read: (limit: string) => number | null) => {
    if (min && now < read(min)!) return `The lowest is ${min}.`;
    return max && now > read(max)! ? `The highest is ${max}.` : null;
  };
  switch (type) {
    case 'number': return /^(-?[1-9][0-9]{0,11}|0)(\.[0-9]{1,6})?$/.test(value) ? range(Number(value), Number) : 'This must be a number.';
    case 'size': {
      const size = megabytes(value);
      return size === null ? 'Write a size like 512MB or 2GB.' : range(size, megabytes);
    }
    case 'choice': return options.some((one) => one.value === value) ? null : 'This is not one of the choices.';
    case 'switch': return value === 'true' || value === 'false' ? null : 'This must be on or off.';
    case 'text':
      if (/[$"'\\`#\p{Cc}]/u.test(value)) return "This can't contain $, quotes, \\, ` or #.";
      if (value !== value.trim()) return "This can't begin or end with a space.";
      return value.length > 500 ? 'This is longer than 500 characters.' : null;
  }
}

// How the page and the history write a value.
export function shown({ type, options, default: byDefault }: Pick<Setting, 'type' | 'options' | 'default'>, value: string | null): string {
  const name = (one: string) => (type === 'switch' ? ({ true: 'On', false: 'Off' }[one] ?? one) : options.find((option) => option.value === one)?.title ?? one);
  if (value !== null) return value === '' ? 'Empty' : name(value);
  return byDefault === '' ? 'Not set' : `${name(byDefault)}, the default`;
}
