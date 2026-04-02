export interface Agent {
  id: string;
  name: string;
  systemPrompt: string;
  temperature: number;
  model: string;
  webhookUrl?: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  startedAt: string;
  messageCount: number;
  firstMessage: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface Analytics {
  totalConversations: number;
  totalMessages: number;
  lastActivity: string | null;
}

export interface ModelOption {
  label: string;
  value: string;
}
