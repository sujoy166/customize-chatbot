"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { Spinner } from "@/components/Spinner";
import { useToast } from "@/components/ToastProvider";
import { Agent, ModelOption } from "@/lib/types";
import { authHeaders, fetchJson, formatDate, getAuthToken } from "@/lib/api";

interface ApiKeyStatus {
  hasKey: boolean;
  createdAt: string | null;
}

export default function DashboardPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [email, setEmail] = useState("");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [apiKeyStatus, setApiKeyStatus] = useState<ApiKeyStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyLoading, setApiKeyLoading] = useState(false);
  const [agentForm, setAgentForm] = useState({
    name: "",
    systemPrompt: "",
    temperature: 0.7,
    model: "",
    webhookUrl: "",
  });

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    async function loadDashboard() {
      try {
        const authResponse = await fetchJson<{ data: { userId: string; email: string } }>(
          `${process.env.NEXT_PUBLIC_AUTH_URL}/auth/verify`,
          { headers: authHeaders(token) },
        );
        setEmail(authResponse.data.email);

        const [modelResponse, agentResponse, keyResponse] = await Promise.all([
          fetchJson<{ data: ModelOption[] }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents/models`),
          fetchJson<{ data: Agent[] }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents`, {
            headers: authHeaders(token),
          }),
          fetchJson<{ data: ApiKeyStatus }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/apikeys`, {
            headers: authHeaders(token),
          }),
        ]);

        setModels(modelResponse.data);
        setAgents(agentResponse.data);
        setApiKeyStatus(keyResponse.data);
        setAgentForm((current) => ({ ...current, model: modelResponse.data[0]?.value || "" }));
      } catch (dashboardError) {
        const message = dashboardError instanceof Error ? dashboardError.message : "Unable to load dashboard";
        showToast(message, "error");
        window.localStorage.removeItem("token");
        router.replace("/login");
      } finally {
        setLoading(false);
      }
    }

    loadDashboard();
  }, [router, showToast]);

  async function refreshAgents() {
    const token = getAuthToken();
    if (!token) {
      return;
    }
    const agentResponse = await fetchJson<{ data: Agent[] }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents`, {
      headers: authHeaders(token),
    });
    setAgents(agentResponse.data);
    const keyResponse = await fetchJson<{ data: ApiKeyStatus }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/apikeys`, {
      headers: authHeaders(token),
    });
    setApiKeyStatus(keyResponse.data);
  }

  async function handleCreateAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = getAuthToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    setCreating(true);
    try {
      await fetchJson(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(token),
        },
        body: JSON.stringify({
          name: agentForm.name,
          system_prompt: agentForm.systemPrompt,
          temperature: agentForm.temperature,
          model: agentForm.model,
          webhook_url: agentForm.webhookUrl || null,
        }),
      });
      showToast("Agent created", "success");
      setExpanded(false);
      setAgentForm({ ...agentForm, name: "", systemPrompt: "", webhookUrl: "" });
      await refreshAgents();
    } catch (createError) {
      const message = createError instanceof Error ? createError.message : "Unable to create agent";
      showToast(message, "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(agentId: string) {
    const token = getAuthToken();
    if (!token) {
      return;
    }
    const shouldDelete = window.confirm("Delete this agent?");
    if (!shouldDelete) {
      return;
    }
    try {
      await fetchJson(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents/${agentId}`, {
        method: "DELETE",
        headers: authHeaders(token),
      });
      showToast("Agent deleted", "success");
      await refreshAgents();
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Unable to delete agent";
      showToast(message, "error");
    }
  }

  async function handleGenerateKey() {
    const token = getAuthToken();
    if (!token) {
      return;
    }
    setApiKeyLoading(true);
    try {
      const response = await fetchJson<{ data: { key: string } }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/apikeys`, {
        method: "POST",
        headers: authHeaders(token),
      });
      setApiKey(response.data.key);
      await refreshAgents();
      showToast("API key generated", "success");
    } catch (keyError) {
      const message = keyError instanceof Error ? keyError.message : "Unable to generate API key";
      showToast(message, "error");
    } finally {
      setApiKeyLoading(false);
    }
  }

  async function handleCopyKey() {
    if (!apiKey) {
      return;
    }
    await navigator.clipboard.writeText(apiKey);
    showToast("API key copied", "success");
  }

  function handleLogout() {
    window.localStorage.removeItem("token");
    router.replace("/login");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8" />
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 py-6 md:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-8">
        <header className="flex flex-col gap-4 rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-2xl font-semibold text-[#c4b5fd]">AgentForge</p>
            <p className="text-sm text-gray-400">Manage your agents and API keys</p>
          </div>
          <div className="flex items-center gap-3 text-sm text-gray-300">
            <span>{email}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-2xl border border-[#2a2a2a] px-4 py-2 transition hover:border-[#7c3aed] hover:text-white"
            >
              Logout
            </button>
          </div>
        </header>

        <section className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            className="rounded-2xl bg-[#7c3aed] px-4 py-2 font-medium transition hover:bg-[#6d28d9]"
          >
            ＋ New Agent
          </button>

          {expanded ? (
            <form className="mt-5 grid gap-4 md:grid-cols-2" onSubmit={handleCreateAgent}>
              <label className="space-y-2 text-sm md:col-span-1">
                <span className="text-gray-300">Agent Name</span>
                <input
                  type="text"
                  required
                  value={agentForm.name}
                  onChange={(event) => setAgentForm({ ...agentForm, name: event.target.value })}
                  className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none focus:border-[#7c3aed]"
                />
              </label>
              <label className="space-y-2 text-sm md:col-span-1">
                <span className="text-gray-300">Model</span>
                <select
                  value={agentForm.model}
                  onChange={(event) => setAgentForm({ ...agentForm, model: event.target.value })}
                  className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none focus:border-[#7c3aed]"
                >
                  {models.map((model) => (
                    <option key={model.value} value={model.value}>
                      {model.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-2 text-sm md:col-span-2">
                <span className="text-gray-300">System Prompt</span>
                <textarea
                  rows={4}
                  required
                  value={agentForm.systemPrompt}
                  onChange={(event) => setAgentForm({ ...agentForm, systemPrompt: event.target.value })}
                  className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none focus:border-[#7c3aed]"
                />
              </label>
              <label className="space-y-2 text-sm">
                <span className="text-gray-300">Temperature: {agentForm.temperature.toFixed(1)}</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={agentForm.temperature}
                  onChange={(event) => setAgentForm({ ...agentForm, temperature: Number(event.target.value) })}
                  className="w-full accent-[#7c3aed]"
                />
              </label>
              <label className="space-y-2 text-sm md:col-span-2">
                <span className="text-gray-300">Webhook URL</span>
                <input
                  type="url"
                  placeholder="https://... (optional)"
                  value={agentForm.webhookUrl}
                  onChange={(event) => setAgentForm({ ...agentForm, webhookUrl: event.target.value })}
                  className="w-full rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none focus:border-[#7c3aed]"
                />
              </label>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#7c3aed] px-5 py-3 font-medium transition hover:bg-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {creating ? <Spinner /> : null}
                  Create Agent
                </button>
              </div>
            </form>
          ) : null}
        </section>

        <section>
          <h2 className="mb-4 text-xl font-semibold">Your Agents</h2>
          {agents.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#2a2a2a] bg-[#151515] px-6 py-16 text-center text-gray-400">
              No agents yet. Click &apos;＋ New Agent&apos; to create your first one.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {agents.map((agent) => (
                <article key={agent.id} className="flex flex-col rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
                  <div className="flex-1">
                    <h3 className="text-xl font-semibold">{agent.name}</h3>
                    <p className="mt-1 text-sm text-gray-400">{agent.model}</p>
                    <p className="mt-4 text-sm text-gray-500">Created {formatDate(agent.createdAt)}</p>
                  </div>
                  <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                    <button type="button" onClick={() => window.open(`/chat/${agent.id}`, "_blank")} className="rounded-2xl bg-[#2a2a2a] px-3 py-2 transition hover:bg-[#353535]">💬 Chat</button>
                    <button type="button" onClick={() => router.push(`/agent/${agent.id}`)} className="rounded-2xl bg-[#2a2a2a] px-3 py-2 transition hover:bg-[#353535]">📊 Details</button>
                    <button type="button" onClick={() => handleDelete(agent.id)} className="rounded-2xl bg-red-600 px-3 py-2 transition hover:bg-red-700">🗑 Delete</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
          <h2 className="text-xl font-semibold">API Keys</h2>
          <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
            ⚠️ This key will only be shown once. Copy it now.
          </div>

          {apiKey ? (
            <div className="mt-4 space-y-3">
              <code className="block break-all rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 text-sm text-gray-200">{apiKey}</code>
              <button type="button" onClick={handleCopyKey} className="rounded-2xl bg-[#7c3aed] px-4 py-2 transition hover:bg-[#6d28d9]">📋 Copy</button>
            </div>
          ) : apiKeyStatus?.hasKey ? (
            <div className="mt-4 space-y-4">
              <p className="text-gray-300">Key generated on {formatDate(apiKeyStatus.createdAt)}</p>
              <button type="button" onClick={handleGenerateKey} disabled={apiKeyLoading} className="inline-flex items-center gap-2 rounded-2xl bg-[#7c3aed] px-4 py-2 transition hover:bg-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-70">
                {apiKeyLoading ? <Spinner /> : null}
                Regenerate
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <p className="text-gray-300">No API key yet.</p>
              <button type="button" onClick={handleGenerateKey} disabled={apiKeyLoading} className="inline-flex items-center gap-2 rounded-2xl bg-[#7c3aed] px-4 py-2 transition hover:bg-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-70">
                {apiKeyLoading ? <Spinner /> : null}
                Generate API Key
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
