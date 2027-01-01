// The mail server that invitations go through. The server checks the same
// again (`lib/change.sh` in QuarantineAl/platform); here it is for the words
// next to a field.
import { z } from 'zod';
import { emailSchema } from './messages.ts';

export type Mail = { host: string; port: string; user: string; from: string; name: string };

const RULES: Record<keyof Mail, [(value: string) => boolean, string]> = {
  host: [(value) => /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(value), 'Write only the address, like smtp.example.com.'],
  port: [(value) => /^[1-9][0-9]{0,4}$/.test(value) && Number(value) <= 65535, 'This is not a port. Most use 587 or 465.'],
  user: [(value) => /^[A-Za-z0-9@._+=/~:-]{1,200}$/.test(value), 'This has a space or another character that can\'t be used.'],
  from: [(value) => emailSchema.safeParse(value).data === value, 'This is not an email address.'],
  name: [(value) => /^[^"$\\#`'\p{Cc}]{1,100}$/u.test(value) && value === value.trim(), 'This can\'t be empty, or contain quotes, $, \\, ` or #.'],
};
const FIELDS = Object.keys(RULES) as (keyof Mail)[];

// What is wrong, for each field that is.
export const mailProblems = (mail: Mail): Partial<Mail> =>
  Object.fromEntries(FIELDS.filter((field) => !RULES[field][0](mail[field])).map((field) => [field, RULES[field][1]]));

const setting = (field: keyof Mail) => `ZITADEL_SMTP_${field.toUpperCase()}`;
export const mailValues = (mail: Mail): Record<string, string> => Object.fromEntries(FIELDS.map((field) => [setting(field), mail[field]]));
export const mailSchema = z.strictObject(Object.fromEntries(FIELDS.map((field) => [setting(field), z.string().refine(RULES[field][0])])));
