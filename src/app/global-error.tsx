"use client";

/**
 * Last resort: the root layout itself failed (for example, the database is down when the
 * sidebar loads). It renders its own document, so it carries a few inline styles instead of
 * the app's stylesheet, and follows the system light or dark setting.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", colorScheme: "light dark", background: "Canvas", color: "CanvasText" }}>
        <title>Mini Promptwatch is unavailable</title>
        <main role="alert" style={{ maxWidth: 420, margin: "18vh auto", padding: "0 16px", textAlign: "center" }}>
          <h1 style={{ fontSize: 18, fontWeight: 600 }}>Mini Promptwatch couldn&apos;t start this page</h1>
          <p style={{ fontSize: 13, opacity: 0.7, lineHeight: 1.5 }}>
            The app couldn&apos;t reach what it needs to show this page, most often the database. Check that Postgres is running, then try again.
          </p>
          <button type="button" onClick={() => retry()} style={{ marginTop: 8, padding: "6px 12px", fontSize: 13, borderRadius: 6, cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
