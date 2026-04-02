"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Spinner } from "@/components/Spinner";
import { useToast } from "@/components/ToastProvider";
import { Analytics, Conversation, Message } from "@/lib/types";
import { authHeaders, fetchJson, formatRelativeTime, getAuthToken } from "@/lib/api";

interface AgentPublic {
  id: string;
  name: string;
  system_prompt: string;
  temperature: number;
  model: string;
  webhook_url?: string | null;
}

interface ConversationMessagesResponse {
  data: {
    messages: Message[];
  };
}

export default function AgentDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const { showToast } = useToast();
  const agentId = params.id;
  const [loading, setLoading] = useState(true);
  const [agent, setAgent] = useState<AgentPublic | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [expandedConversationId, setExpandedConversationId] = useState<string | null>(null);
  const [messagesByConversation, setMessagesByConversation] = useState<Record<string, Message[]>>({});

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    async function loadPage() {
      try {
        const [agentResponse, analyticsResponse, conversationResponse] = await Promise.all([
          fetchJson<{ data: AgentPublic }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents/public/${agentId}`),
          fetchJson<{ data: Analytics }>(`${process.env.NEXT_PUBLIC_AGENT_URL}/agents/${agentId}/analytics`, {
            headers: authHeaders(token),
          }),
          fetchJson<{ data: Conversation[] }>(`${process.env.NEXT_PUBLIC_CHAT_URL}/conversations/${agentId}`),
        ]);
        setAgent(agentResponse.data);
        setAnalytics(analyticsResponse.data);
        setConversations(conversationResponse.data);
      } catch (pageError) {
        const message = pageError instanceof Error ? pageError.message : "Unable to load agent details";
        showToast(message, "error");
        router.replace("/dashboard");
      } finally {
        setLoading(false);
      }
    }

    loadPage();
  }, [agentId, router, showToast]);

  async function openConversation(conversationId: string) {
    if (expandedConversationId === conversationId) {
      setExpandedConversationId(null);
      return;
    }
    setExpandedConversationId(conversationId);
    if (messagesByConversation[conversationId]) {
      return;
    }
    try {
      const response = await fetchJson<ConversationMessagesResponse>(
        `${process.env.NEXT_PUBLIC_CHAT_URL}/conversations/${conversationId}/messages`,
      );
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: response.data.messages,
      }));
    } catch (conversationError) {
      const message = conversationError instanceof Error ? conversationError.message : "Unable to load messages";
      showToast(message, "error");
    }
  }

  async function copyChatUrl() {
    await navigator.clipboard.writeText(`${window.location.origin}/chat/${agentId}`);
    showToast("Chat URL copied", "success");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8" />
      </main>
    );
  }

  if (!agent) {
    return null;
  }

  return (
    <main className="min-h-screen px-4 py-6 md:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <div className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
          <button type="button" onClick={() => router.push("/dashboard")} className="text-sm text-[#c4b5fd]">← Back to Dashboard</button>
          <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="space-y-2">
              <h1 className="text-3xl font-semibold">{agent.name}</h1>
              <p className="text-sm text-gray-400">{agent.model}</p>
              <p className="max-w-2xl text-sm text-gray-300" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {agent.system_prompt}
              </p>
            </div>
            <button type="button" onClick={copyChatUrl} className="rounded-2xl bg-[#7c3aed] px-4 py-2 transition hover:bg-[#6d28d9]">
              🔗 Copy Chat URL
            </button>
          </div>
        </div>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
            <p className="text-sm text-gray-400">Total Conversations</p>
            <p className="mt-2 text-3xl font-semibold">{analytics?.totalConversations ?? 0}</p>
          </div>
          <div className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
            <p className="text-sm text-gray-400">Total Messages</p>
            <p className="mt-2 text-3xl font-semibold">{analytics?.totalMessages ?? 0}</p>
          </div>
          <div className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
            <p className="text-sm text-gray-400">Last Activity</p>
            {analytics?.lastActivity ? (
              <div className="mt-2">
                <p className="text-xl font-semibold">{formatRelativeTime(analytics.lastActivity)}</p>
                <p className="mt-1 text-xs text-gray-500">{formatDate(analytics.lastActivity)}</p>
              </div>
            ) : (
              <p className="mt-2 text-lg font-semibold text-gray-400">No activity yet</p>
            )}
          </div>
        </section>

        <section className="rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-5">
          <h2 className="text-xl font-semibold">Conversations</h2>
          {conversations.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-[#2a2a2a] px-6 py-12 text-center text-gray-400">
              No conversations yet. Share the chat link to get started.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {conversations.map((conversation) => (
                <div key={conversation.id} className="rounded-2xl border border-[#2a2a2a] bg-[#121212]">
                  <button type="button" onClick={() => openConversation(conversation.id)} className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left">
                    <div>
                      <p className="font-medium">{conversation.firstMessage || "No preview available"}</p>
                      <p className="mt-1 text-sm text-gray-500">{conversation.startedAt}</p>
                    </div>
                    <span className="rounded-full bg-[#2a2a2a] px-3 py-1 text-xs text-gray-300">{conversation.messageCount} messages</span>
                  </button>
                  {expandedConversationId === conversation.id ? (
                    <div className="border-t border-[#2a2a2a] px-4 py-4">
                      {(messagesByConversation[conversation.id] || []).map((message) => (
                        <div key={message.id} className={`mb-3 flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                          <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${message.role === "user" ? "rounded-tr-sm bg-[#7c3aed] text-white" : "rounded-tl-sm bg-[#2a2a2a] text-gray-100"}`}>
                            {message.content}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
