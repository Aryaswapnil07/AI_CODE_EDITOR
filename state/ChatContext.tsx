"use client";

import {
  createContext,
  useContext,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";

export interface PersistedChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  createdAt: string;
}

export interface AgentStepTrace {
  id: string;
  iteration: number;
  title: string;
  detail?: string;
  status: "running" | "done" | "error" | "pending";
}

export interface ChatState {
  chatId: string | null;
  messages: PersistedChatMessage[];
  isStreaming: boolean;
  mode: "chat" | "agent";
  agentSteps: AgentStepTrace[];
  error: string | null;
}

export type ChatAction =
  | { type: "hydrate"; chatId: string | null; messages: PersistedChatMessage[] }
  | { type: "setChatId"; chatId: string }
  | { type: "appendMessage"; message: PersistedChatMessage }
  | { type: "setMessages"; messages: PersistedChatMessage[] }
  | { type: "setStreaming"; streaming: boolean }
  | { type: "setMode"; mode: "chat" | "agent" }
  | { type: "clearSteps" }
  | { type: "upsertStep"; step: AgentStepTrace }
  | { type: "setError"; error: string | null };

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "hydrate":
      return {
        ...state,
        chatId: action.chatId,
        messages: action.messages,
        error: null,
      };
    case "setChatId":
      return { ...state, chatId: action.chatId };
    case "appendMessage":
      return { ...state, messages: [...state.messages, action.message] };
    case "setMessages":
      return { ...state, messages: action.messages };
    case "setStreaming":
      return { ...state, isStreaming: action.streaming };
    case "setMode":
      return { ...state, mode: action.mode };
    case "clearSteps":
      return { ...state, agentSteps: [] };
    case "upsertStep": {
      const exists = state.agentSteps.some((s) => s.id === action.step.id);
      const agentSteps = exists
        ? state.agentSteps.map((s) => (s.id === action.step.id ? action.step : s))
        : [...state.agentSteps, action.step];
      return { ...state, agentSteps };
    }
    case "setError":
      return { ...state, error: action.error };
  }
}

const ChatStateCtx = createContext<ChatState | null>(null);
const ChatDispatchCtx = createContext<Dispatch<ChatAction> | null>(null);

export function ChatProvider({
  initialChatId,
  initialMessages,
  children,
}: {
  initialChatId: string | null;
  initialMessages: PersistedChatMessage[];
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(chatReducer, {
    chatId: initialChatId,
    messages: initialMessages,
    isStreaming: false,
    mode: "chat",
    agentSteps: [],
    error: null,
  });

  return (
    <ChatStateCtx.Provider value={state}>
      <ChatDispatchCtx.Provider value={dispatch}>
        {children}
      </ChatDispatchCtx.Provider>
    </ChatStateCtx.Provider>
  );
}

export function useChat() {
  const ctx = useContext(ChatStateCtx);
  if (!ctx) throw new Error("useChat must be used inside ChatProvider");
  return ctx;
}

export function useChatDispatch() {
  const ctx = useContext(ChatDispatchCtx);
  if (!ctx) throw new Error("useChatDispatch must be used inside ChatProvider");
  return ctx;
}
