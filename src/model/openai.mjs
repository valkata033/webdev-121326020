const schema = {
  type: 'object',
  properties: { ids: { type: 'array', items: { type: 'string' } } },
  required: ['ids'],
  additionalProperties: false,
};

export function openAIClient({ apiKey, model } = {}, request = fetch) {
  if (!apiKey || !model) return null;
  return {
    async rank(input, { signal }) {
      const response = await request('https://api.openai.com/v1/responses', {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          store: false,
          instructions: 'Recommend up to three candidate IDs in preferred order. Use only supplied IDs, considering format and preferred Sofia local meeting time. Return JSON matching the schema.',
          input: JSON.stringify(input),
          max_output_tokens: 300,
          text: { format: { type: 'json_schema', name: 'study_groups', strict: true, schema } },
        }),
      });
      if (!response.ok) throw new Error('Model request failed.');
      const payload = await response.json();
      const parts = payload.output?.flatMap((item) => item.content ?? []) ?? [];
      const text = parts.find((part) => part.type === 'output_text')?.text;
      if (payload.status !== 'completed' || typeof text !== 'string') throw new Error('Invalid model response.');
      return JSON.parse(text);
    },
  };
}
