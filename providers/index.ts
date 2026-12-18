import { DemoProvider } from "./demo";
import { GeminiProvider } from "./gemini";
import { OllamaProvider } from "./ollama";
import type { LLMProvider, LLMProviderId } from "./types";

const ollamaProvider = new OllamaProvider();
const geminiProvider = new GeminiProvider();
const demoProvider = new DemoProvider();

export function getProvider(id: LLMProviderId): LLMProvider {
  if (id === "gemini") return geminiProvider;
  if (id === "demo") return demoProvider;
  return ollamaProvider;
}

export { ollamaProvider, geminiProvider, demoProvider };
export * from "./types";
