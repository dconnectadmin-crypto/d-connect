"use client";
import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("D-CONNECT route error", error); }, [error]);
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-5 text-center">
      <h1 className="text-2xl font-bold">Something went wrong</h1>
      <p role="alert" className="text-sm text-muted">This page could not be loaded. Your booking data has not been intentionally changed.</p>
      <button type="button" onClick={() => reset()} className="rounded-xl bg-primary px-5 py-3 font-semibold text-white">Try again</button>
    </main>
  );
}
