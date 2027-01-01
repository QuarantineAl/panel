'use client';
import { useId, useState, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { label: string; value: string; onChange(value: string): void; problem?: string; secret?: boolean; narrow?: boolean; wide?: boolean };

// A line to fill in. What is wrong shows once something was typed.
export function Field({ label, value, onChange, problem, secret = false, narrow = false, wide = false, ...input }: Props) {
  const id = useId();
  const [touched, setTouched] = useState(false);
  const wrong = touched && value !== '' ? problem : undefined;
  return (
    <div className={narrow ? 'narrow' : wide ? 'wide' : undefined}>
      <label htmlFor={id}>{label}</label>
      <input {...input} id={id} className="field" value={value} onChange={(event) => { setTouched(true); onChange(event.target.value); }}
        {...(secret && { type: 'password', 'data-1p-ignore': true, 'data-lpignore': 'true' })}
        aria-invalid={wrong !== undefined} aria-describedby={wrong ? `${id}-why` : undefined} autoComplete={secret ? 'new-password' : 'off'} autoCapitalize="off" spellCheck={false} />
      {wrong && <p id={`${id}-why`} className="why">{wrong}</p>}
    </div>
  );
}
