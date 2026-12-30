// Shown instead of the panel to anyone who may not see it.
export function Door({ reason }: { reason: 'no-login' | 'no-role' }) {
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
