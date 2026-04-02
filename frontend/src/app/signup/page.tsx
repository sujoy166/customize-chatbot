"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Spinner } from "@/components/Spinner";
import { useToast } from "@/components/ToastProvider";
import { AUTH_API_URL, fetchJson } from "@/lib/api";

export default function SignupPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      showToast("Passwords do not match", "error");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await fetchJson<{ data: { token: string } }>(`${AUTH_API_URL}/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      window.localStorage.setItem("token", data.data.token);
      showToast("Account created", "success");
      router.push("/dashboard");
    } catch (submitError) {
      const message = submitError instanceof Error ? submitError.message : "Signup failed";
      setError(message);
      showToast(message, "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a]/95 p-8 shadow-2xl shadow-black/40 backdrop-blur">
        <div className="mb-8 text-center">
          <p className="text-sm uppercase tracking-[0.35em] text-[#a78bfa]">AgentForge</p>
          <h1 className="mt-3 text-3xl font-semibold">Create your account</h1>
          <p className="mt-2 text-sm text-gray-400">Start building agents in minutes.</p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <label className="block space-y-2 text-sm">
            <span className="text-gray-300">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none transition focus:border-[#7c3aed]"
            />
          </label>

          <label className="block space-y-2 text-sm">
            <span className="text-gray-300">Password</span>
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none transition focus:border-[#7c3aed]"
            />
          </label>

          <label className="block space-y-2 text-sm">
            <span className="text-gray-300">Confirm Password</span>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none transition focus:border-[#7c3aed]"
            />
          </label>

          {error ? <p className="text-sm text-red-400">{error}</p> : null}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#7c3aed] px-4 py-3 font-medium text-white transition hover:bg-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? <Spinner /> : null}
            Sign Up
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-gray-400">
          Already have an account? <Link href="/login" className="text-[#a78bfa]">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
