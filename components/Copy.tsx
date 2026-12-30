'use client';
import { Check, Copy as CopyIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

export function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="cli">
      <code>{text}</code>
      <button className="icon-btn" aria-label={copied ? 'Copied' : `Copy ${text}`}
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
        {copied ? <Check className="i" aria-hidden /> : <CopyIcon className="i" aria-hidden />}
      </button>
    </div>
  );
}
