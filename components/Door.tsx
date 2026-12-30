import type { Refusal } from '../lib/identity.ts';

// Shown instead of the panel to anyone who may not see it.
export function Door({ reason }: { reason: Refusal }) {
  if (reason === 'unavailable') {
    return (
      <main className="page plain">
        <h1>Your login can&apos;t be checked</h1>
        <p className="sub">Zitadel, the platform&apos;s sign-in, does not answer. On its server, look at <code>quarantine status</code>.</p>
        <p><a className="btn main" href="/">Try again</a></p>
      </main>
    );
  }
  return (
    <main className="page plain">
      {reason === 'no-role' ? (
        <>
          <h1>You don&apos;t have access</h1>
          <p className="sub">This page is for the platform&apos;s administrators. One of them can let you in, on the panel&apos;s server:</p>
          <div className="cli"><code>quarantine user grant &lt;your email&gt; panel panel:admin</code></div>
          <p className="sub">Then sign in again.</p>
        </>
      ) : <><h1>Please sign in</h1><p className="sub">Your session ended, or it never began.</p></>}
      <p><a className="btn main" href="/oauth2/start?rd=%2F">Sign in</a></p>
    </main>
  );
}
