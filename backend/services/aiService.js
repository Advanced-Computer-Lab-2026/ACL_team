/*
| The one place that talks to the language model (Anthropic Messages API). Agents call callTool() and get back the
| structured answer of a forced tool call, so nothing has to parse free text. The key lives only in backend/.env.
*/
export class AiUnavailableError extends Error {
  constructor(message = "The assistant is not available right now.") {
    super(message);
    this.code = "AI_UNAVAILABLE";
  }
}

let override = null;
export const setAiTestOverride = (fn) => { override = fn; };
export const resetAiTestOverride = () => { override = null; };

export const aiConfigured = () => Boolean(override || process.env.ANTHROPIC_API_KEY);

// system: instructions; content: array of Claude content blocks; tool: { name, description, input_schema }
export async function callTool({ system, content, tool, maxTokens = 800 }) {
  if (override) return override({ system, content, tool });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new AiUnavailableError("No AI key is set up on the server.");
  let response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: maxTokens,
        system,
        tools: [tool],
        tool_choice: { type: "tool", name: tool.name },
        messages: [{ role: "user", content }],
      }),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new AiUnavailableError("The assistant could not be reached.");
  }
  if (!response.ok) {
    console.error("AI call failed:", response.status, (await response.text()).slice(0, 300));
    throw new AiUnavailableError();
  }
  const data = await response.json();
  const block = data.content?.find((b) => b.type === "tool_use" && b.name === tool.name);
  if (!block) throw new AiUnavailableError("The assistant gave no usable answer.");
  return block.input;
}
