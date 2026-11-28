import { KeyRound } from "lucide-react";
import { env, parseModelRef, providerConfigured, type ProviderName } from "@/env";

const KEY: Record<ProviderName, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
};

/** Visibility compares models: warn when fewer than two answer providers can run. */
export function ProviderNotice() {
  const providers = [...new Set(env().ANSWER_MODELS.map((m) => parseModelRef(m).provider))];
  const ready = providers.filter((p) => providerConfigured(p));
  if (ready.length >= 2) return null;
  const missing = (Object.keys(KEY) as ProviderName[]).filter((p) => !ready.includes(p));
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-[10px] border border-warn/40 bg-warn-bg/50 px-4 py-3 text-[13px]">
      <KeyRound aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" strokeWidth={1.75} />
      <span>
        <span className="font-medium">
          {ready.length === 0 ? "No answer provider has a key." : `Only one answer provider is set up (${ready[0]}).`}
        </span>{" "}
        <span className="text-muted">
          Visibility compares models, and the assignment asks for at least two providers. Add {missing.map((p) => KEY[p]).join(", ")} to .env, list the model in ANSWER_MODELS, and restart.
        </span>
      </span>
    </div>
  );
}
