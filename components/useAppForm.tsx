'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AppForm } from '../lib/github.ts';

// GitHub wants what an app may do as a posted form, so the page leaves with it.
export function useAppForm(): { post(form: AppForm): void; sent: boolean; form: ReactNode } {
  const [sending, post] = useState<AppForm | null>(null);
  const element = useRef<HTMLFormElement>(null);
  useEffect(() => { if (sending) element.current!.submit(); }, [sending]);
  // Back from GitHub, a browser can show this page as it was left.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => { if (event.persisted) post(null); };
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, []);
  return { post, sent: sending !== null, form: sending && <form ref={element} action={sending.action} method="post" hidden><input type="hidden" name="manifest" value={sending.manifest} /></form> };
}
