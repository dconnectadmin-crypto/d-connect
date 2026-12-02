"use client";
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("D-CONNECT application error", error); }, [error]);
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 px-5 text-center text-white">
        <h1 className="text-2xl font-bold">D-CONNECT is temporarily unavailable</h1>
        <p className="max-w-md text-sm text-slate-300">Please retry. If the issue continues, contact support.</p>
        <button type="button" onClick={() => reset()} className="rounded-xl bg-blue-600 px-5 py-3 font-semibold">Retry</button>
      </body>
    </html>
  );
}
