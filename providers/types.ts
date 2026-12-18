export type LLMProviderId = "ollama" | "webllm" | "gemini" | "demo";

export interface ToolCallFunction {
  name: string;
  arguments: Record<string, unknown> | string;
}

export interface ToolCall {
  id?: string;
  type?: "function";
  function: ToolCallFunction;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<
        string,
        {
          type: string;
          description?: string;
        }
      >;
      required?: string[];
    };
  };
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: LLMProviderId;
  size?: string;
  supportsTools?: boolean;
  supportsFim?: boolean;
}

export type ChatStreamEvent =
  | { type: "token"; content: string }
  | { type: "tool_calls"; toolCalls: ToolCall[] }
  | { type: "done" }
  | { type: "error"; error: string };

export interface ChatRequestOptions {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  temperature?: number;
  stream?: boolean;
  signal?: AbortSignal;
  ollamaUrl?: string;
  geminiApiKey?: string;
}

export interface FimRequestOptions {
  model: string;
  prefix: string;
  suffix: string;
  language?: string;
  filePath?: string;
  context?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  ollamaUrl?: string;
  geminiApiKey?: string;
}

export interface LLMProvider {
  readonly id: LLMProviderId;
  listModels(options?: {
    ollamaUrl?: string;
    geminiApiKey?: string;
    signal?: AbortSignal;
  }): Promise<ModelInfo[]>;
  streamChat(options: ChatRequestOptions): Promise<Response>;
  chatOnce(options: ChatRequestOptions): Promise<{
    message: ChatMessage;
  }>;
  completeFim(options: FimRequestOptions): Promise<string>;
}
