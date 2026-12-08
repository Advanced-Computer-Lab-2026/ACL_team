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

export const aiConfigured = () => Boolean(override || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);

// Google Gemini has a free tier. Its schema language marks "may be null" with nullable instead of a type list.
function geminiSchema(schema) {
  if (Array.isArray(schema)) return schema.map(geminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "type" && Array.isArray(v)) {
      out.type = v.find((t) => t !== "null");
      if (v.includes("null")) out.nullable = true;
    } else out[k] = geminiSchema(v);
  }
  return out;
}

async function callGemini({ system, content, tool, maxTokens }) {
  const parts = content.map((b) => (b.type === "text" ? { text: b.text } : { inline_data: { mime_type: b.source.media_type, data: b.source.data } }));
  let response;
  // Free tiers are sometimes busy (503) or briefly limited (429): retry a little, then move on to the next model
  const models = [...new Set([process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"])];
  outer: for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts }],
            generationConfig: { responseMimeType: "application/json", responseSchema: geminiSchema(tool.input_schema), maxOutputTokens: maxTokens, temperature: 0 },
          }),
          signal: AbortSignal.timeout(45000),
        });
      } catch {
        throw new AiUnavailableError("The assistant could not be reached.");
      }
      if (response.ok) break outer;
      if (![429, 503].includes(response.status)) {
        if (response.status === 404) break; // this model is not offered to this key: try the next
        break outer;
      }
      console.error(`AI model ${model} busy (${response.status}), trying again`);
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  if (!response.ok) {
    console.error("AI call failed:", response.status, (await response.text()).slice(0, 300));
    throw new AiUnavailableError();
  }
  const text = (await response.json()).candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new AiUnavailableError("The assistant gave no usable answer.");
  }
}

// system: instructions; content: array of Claude content blocks; tool: { name, description, input_schema }
export async function callTool({ system, content, tool, maxTokens = 800 }) {
  if (override) return override({ system, content, tool });
  if (process.env.GEMINI_API_KEY) return callGemini({ system, content, tool, maxTokens });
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
