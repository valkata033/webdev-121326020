import { DeadlineError } from '../deadline.mjs';

const errorCodes = new Set([
  'insufficient_quota', 'billing_hard_limit_reached', 'rate_limit_exceeded', 'model_not_found',
  'invalid_api_key', 'invalid_json_schema', 'unsupported_parameter', 'unsupported_value',
  'invalid_request_error', 'context_length_exceeded', 'content_filter', 'server_error',
]);
const errorParams = new Set(['model', 'reasoning.effort', 'max_output_tokens', 'text.format', 'text.format.schema', 'input']);
const incompleteReasons = new Set(['max_output_tokens', 'content_filter']);
const responseStates = new Set(['completed', 'incomplete', 'failed', 'cancelled', 'queued', 'in_progress']);
const selectionFailures = new Set(['invalid_candidate_ids', 'stale_candidates']);

class OpenAIResponseError extends Error {
  constructor(reason, metadata = {}) {
    super(reason);
    this.reason = reason;
    this.metadata = metadata;
  }
}

function responseMetadata(response, payload) {
  const requestId = response.headers.get('x-request-id');
  const status = payload?.status;
  const code = payload?.error?.code;
  const param = payload?.error?.param;
  const incompleteReason = payload?.incomplete_details?.reason;
  const outputTokens = payload?.usage?.output_tokens;
  const reasoningTokens = payload?.usage?.output_tokens_details?.reasoning_tokens;
  return {
    httpStatus: response.status,
    requestId: /^req_[a-f0-9]{6,64}$/i.test(requestId ?? '') ? requestId : undefined,
    responseStatus: responseStates.has(status) ? status : undefined,
    errorCode: errorCodes.has(code) ? code : undefined,
    errorParam: errorParams.has(param) ? param : undefined,
    incompleteReason: incompleteReasons.has(incompleteReason) ? incompleteReason : undefined,
    outputTokens: Number.isSafeInteger(outputTokens) && outputTokens >= 0 ? outputTokens : undefined,
    reasoningTokens: Number.isSafeInteger(reasoningTokens) && reasoningTokens >= 0 ? reasoningTokens : undefined,
  };
}

function parseRanking(payload, metadata) {
  if (!payload || !responseStates.has(payload.status)) throw new OpenAIResponseError('invalid_response', metadata);
  if (payload.status !== 'completed') throw new OpenAIResponseError('response_not_completed', metadata);
  if (!Array.isArray(payload.output)) throw new OpenAIResponseError('invalid_response', metadata);
  const parts = payload.output.flatMap((item) =>
    item?.type === 'message' && Array.isArray(item.content) ? item.content : []);
  if (parts.some((part) => part?.type === 'refusal')) throw new OpenAIResponseError('refusal', metadata);
  const text = parts.filter((part) => part?.type === 'output_text' && typeof part.text === 'string')
    .map((part) => part.text).join('');
  if (!text.trim()) throw new OpenAIResponseError('missing_output_text', metadata);
  try {
    return JSON.parse(text);
  } catch {
    throw new OpenAIResponseError('invalid_output_json', metadata);
  }
}

export function openAIClient({ apiKey, model } = {}, request = fetch, writeLog = console.warn) {
  if (!apiKey || !model) return null;
  const luna = model === 'gpt-6-luna';
  const maxOutputTokens = 512;
  return {
    async rank(input, { signal }) {
      const schema = {
        type: 'object',
        properties: { ids: { type: 'array', items: { type: 'string', enum: input.candidates.map(({ id }) => id) } } },
        required: ['ids'],
        additionalProperties: false,
      };
      let response;
      try {
        response = await request('https://api.openai.com/v1/responses', {
          method: 'POST', signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            store: false,
            instructions: 'Rank one to three supplied candidate IDs in preferred order without duplicates. Consider format and preferred Sofia local meeting time. Return JSON matching the schema.',
            input: JSON.stringify(input),
            ...(luna && { reasoning: { effort: 'none' } }),
            max_output_tokens: maxOutputTokens,
            text: { format: { type: 'json_schema', name: 'study_groups', strict: true, schema } },
          }),
        });
      } catch {
        throw new OpenAIResponseError('network_error');
      }
      const payload = await response.json().catch(() => null);
      const metadata = responseMetadata(response, payload);
      if (!response.ok) throw new OpenAIResponseError('http_error', metadata);
      return parseRanking(payload, metadata);
    },
    reportFailure(error, elapsedMs) {
      let reason = 'unexpected_error';
      let metadata;
      if (error instanceof OpenAIResponseError) {
        ({ reason, metadata } = error);
      } else if (error instanceof DeadlineError) {
        reason = 'timeout';
      } else if (selectionFailures.has(error)) {
        reason = error;
      }
      writeLog(JSON.stringify({
        event: 'openai_recommendation_fallback',
        reason, elapsedMs, maxOutputTokens,
        ...(luna && { reasoningEffort: 'none' }),
        ...metadata,
      }));
    },
  };
}
