import { config, detectActiveLlmProvider } from '../config.js';
import { TOOL_SCHEMAS } from '../mcp/tools.js';

export interface LlmToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface LlmResponse {
  text: string;
  toolCalls: LlmToolCall[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
  provider: string;
  model: string;
}

function zodSchemaToJsonSchema(zodObj: any): Record<string, unknown> {
  const shape = zodObj.shape || {};
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const [key, field] of Object.entries<any>(shape)) {
    let cur = field;
    let isOptional = false;
    while (cur?._def?.typeName === 'ZodOptional' || cur?._def?.typeName === 'ZodDefault') {
      isOptional = true;
      cur = cur._def.innerType;
    }
    const def = cur?._def || {};
    const desc = field?._def?.description || def.description;
    let prop: Record<string, unknown> = { type: 'string' };

    if (def.typeName === 'ZodString') prop = { type: 'string' };
    else if (def.typeName === 'ZodNumber') prop = { type: def.checks?.some((c: any) => c.kind === 'int') ? 'integer' : 'number' };
    else if (def.typeName === 'ZodBoolean') prop = { type: 'boolean' };
    else if (def.typeName === 'ZodEnum') prop = { type: 'string', enum: def.values };
    else if (def.typeName === 'ZodArray') prop = { type: 'array', items: { type: 'string' } };

    if (desc) prop.description = desc;
    properties[key] = prop;
    if (!isOptional) required.push(key);
  }

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function getOpenAiTools() {
  return Object.entries(TOOL_SCHEMAS).map(([name, meta]) => ({
    type: 'function',
    function: {
      name,
      description: meta.description,
      parameters: zodSchemaToJsonSchema(meta.inputSchema),
    },
  }));
}

function getGeminiFunctionDeclarations() {
  return Object.entries(TOOL_SCHEMAS).map(([name, meta]) => ({
    name,
    description: meta.description,
    parameters: zodSchemaToJsonSchema(meta.inputSchema),
  }));
}

function estimateCostUsd(provider: string, inputTokens: number, outputTokens: number): number {
  const rates: Record<string, { inPerM: number; outPerM: number }> = {
    gemini: { inPerM: 0.15, outPerM: 0.6 },
    groq: { inPerM: 0.59, outPerM: 0.79 },
    openrouter: { inPerM: 0.15, outPerM: 0.6 },
    openai: { inPerM: 0.15, outPerM: 0.6 },
    local: { inPerM: 0, outPerM: 0 },
  };
  const r = rates[provider] || rates.local;
  return Number(((inputTokens * r.inPerM + outputTokens * r.outPerM) / 1_000_000).toFixed(6));
}

export async function callExternalLlm(messages: LlmMessage[]): Promise<LlmResponse> {
  const active = detectActiveLlmProvider();
  if (active.provider === 'local') {
    throw new Error('NO_EXTERNAL_LLM_CONFIGURED');
  }

  if (active.provider === 'gemini') {
    const systemText = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const contents: Array<Record<string, unknown>> = [];
    for (const m of messages) {
      if (m.role === 'system') continue;
      if (m.role === 'user') {
        contents.push({ role: 'user', parts: [{ text: m.content }] });
      } else if (m.role === 'assistant') {
        const parts: Array<Record<string, unknown>> = [];
        if (m.content) parts.push({ text: m.content });
        if (m.toolCalls?.length) {
          for (const tc of m.toolCalls) {
            parts.push({ functionCall: { name: tc.name, args: tc.args } });
          }
        }
        if (parts.length > 0) contents.push({ role: 'model', parts });
      } else if (m.role === 'tool') {
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(m.content);
        } catch {
          parsed = { raw: m.content };
        }
        contents.push({
          role: 'function',
          parts: [
            {
              functionResponse: {
                name: m.toolName || 'tool',
                response: parsed,
              },
            },
          ],
        });
      }
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(active.model)}:generateContent?key=${encodeURIComponent(config.llm.geminiApiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
        contents,
        tools: [{ functionDeclarations: getGeminiFunctionDeclarations() }],
        generationConfig: { temperature: 0.2 },
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini API error (${resp.status}): ${errText}`);
    }
    const json: any = await resp.json();
    const parts: any[] = json.candidates?.[0]?.content?.parts || [];
    const text = parts
      .filter((p) => typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
    const toolCalls: LlmToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, idx) => ({
        id: `call_${Date.now()}_${idx}`,
        name: p.functionCall.name,
        args: p.functionCall.args || {},
      }));
    const inputTokens = Number(json.usageMetadata?.promptTokenCount || 0);
    const outputTokens = Number(json.usageMetadata?.candidatesTokenCount || 0);
    return {
      text,
      toolCalls,
      usage: {
        inputTokens,
        outputTokens,
        estimatedCostUsd: estimateCostUsd('gemini', inputTokens, outputTokens),
      },
      provider: 'gemini',
      model: active.model,
    };
  }

  // OpenAI-compatible path (Groq, OpenRouter, OpenAI)
  const endpointMap: Record<string, string> = {
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    openai: 'https://api.openai.com/v1/chat/completions',
  };
  const keyMap: Record<string, string> = {
    groq: config.llm.groqApiKey,
    openrouter: config.llm.openrouterApiKey,
    openai: config.llm.openaiApiKey,
  };

  const formatted = messages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      };
    }
    if (m.role === 'assistant' && m.toolCalls?.length) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args),
          },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });

  const resp = await fetch(endpointMap[active.provider], {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${keyMap[active.provider]}`,
    },
    body: JSON.stringify({
      model: active.model,
      messages: formatted,
      tools: getOpenAiTools(),
      tool_choice: 'auto',
      temperature: 0.2,
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`${active.provider} API error (${resp.status}): ${errText}`);
  }
  const json: any = await resp.json();
  const choice = json.choices?.[0]?.message || {};
  const toolCalls: LlmToolCall[] = (choice.tool_calls || []).map((tc: any) => {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(tc.function?.arguments || '{}');
    } catch {
      args = {};
    }
    return {
      id: tc.id,
      name: tc.function?.name,
      args,
    };
  });
  const inputTokens = Number(json.usage?.prompt_tokens || 0);
  const outputTokens = Number(json.usage?.completion_tokens || 0);

  return {
    text: choice.content || '',
    toolCalls,
    usage: {
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateCostUsd(active.provider, inputTokens, outputTokens),
    },
    provider: active.provider,
    model: active.model,
  };
}
