"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Spinner } from "@/components/Spinner";
import { useToast } from "@/components/ToastProvider";
import { fetchJson } from "@/lib/api";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface AgentPublic {
  id: string;
  name: string;
}

export default function PublicChatPage() {
  const params = useParams<{ agentId: string }>();
  const agentId = params.agentId;
  const { showToast } = useToast();
  const [agent, setAgent] = useState<AgentPublic | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    async function loadAgent() {
      try {
        const response = await fetchJson<{ data: { id: string; name: string } }>(
          `${process.env.NEXT_PUBLIC_AGENT_URL}/agents/public/${agentId}`,
        );
        setAgent(response.data);
      } catch (agentError) {
        const message = agentError instanceof Error ? agentError.message : "Agent not found";
        showToast(message, "error");
      }
    }

    loadAgent();
  }, [agentId, showToast]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendMessage() {
    const trimmed = input.trim();
    if (!trimmed || loading) {
      return;
    }
    setMessages((current) => [...current, { role: "user", content: trimmed }]);
    setInput("");
    setLoading(true);
    try {
      const response = await fetchJson<{ data: { reply: string; conversationId: string } }>(
        `${process.env.NEXT_PUBLIC_CHAT_URL}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agentId, message: trimmed, conversationId }),
        },
      );
      setConversationId(response.data.conversationId);
      setMessages((current) => [...current, { role: "assistant", content: response.data.reply }]);
    } catch (chatError) {
      setMessages((current) => [...current, { role: "assistant", content: "Sorry, something went wrong. Please try again." }]);
      const message = chatError instanceof Error ? chatError.message : "Unable to send message";
      showToast(message, "error");
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-[#0f0f0f] text-white">
      <header className="border-b border-[#2a2a2a] bg-[#1a1a1a] px-4 py-4 md:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-[0.3em] text-[#a78bfa]">AgentForge</p>
            <h1 className="text-xl font-semibold">{agent?.name || "Chat"}</h1>
          </div>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-4 md:px-6">
        <div className="flex-1 space-y-3 overflow-y-auto rounded-3xl border border-[#2a2a2a] bg-[#121212] p-4">
          {messages.map((message, index) => (
            <div key={`${message.role}-${index}`} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${message.role === "user" ? "rounded-tr-sm bg-[#7c3aed] text-white" : "rounded-tl-sm bg-[#2a2a2a] text-gray-100"}`}>
                {message.content}
              </div>
            </div>
          ))}
          {loading ? (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-tl-sm bg-[#2a2a2a] px-4 py-3 text-gray-100">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400 [animation-delay:150ms]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400 [animation-delay:300ms]" />
                </div>
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        <div className="mt-4 rounded-3xl border border-[#2a2a2a] bg-[#1a1a1a] p-4">
          <div className="flex flex-col gap-3 md:flex-row">
            <input
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type your message..."
              className="flex-1 rounded-2xl border border-[#2a2a2a] bg-[#121212] px-4 py-3 outline-none focus:border-[#7c3aed]"
            />
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={loading || !input.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#7c3aed] px-5 py-3 font-medium transition hover:bg-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {loading ? <Spinner /> : null}
              Send
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
