import type { Request } from 'express';

/**
 * A value the client sent with the request, together with where it came from (`body.email`,
 * `query.from`, `params.expenseId`).
 *
 * The request is the one place that knows which text in an error message is user data: anything the
 * client sent is data, everything else came from code, schema or configuration. Error messages
 * replace those values with `<input:source>` before they are logged, so the message keeps the
 * shape of the defect and loses the user's data.
 */
export interface RequestInput {
  source: string;
  value: string;
}

/** Shorter values collide with words of the message itself ("id", "user", "80"). */
const MIN_VALUE_LENGTH = 4;
/** Longer values are documents, not fields; they cannot be echoed whole in a message line. */
const MAX_VALUE_LENGTH = 2048;
const MAX_INPUTS = 200;
const MAX_DEPTH = 6;

type RequestParts = Partial<Pick<Request, 'body' | 'query' | 'params'>>;

export function requestInputs(request: RequestParts): RequestInput[] {
  const inputs: RequestInput[] = [];
  collect(request.params, 'params', 0, inputs);
  collect(request.query, 'query', 0, inputs);
  collect(request.body, 'body', 0, inputs);
  return inputs;
}

function collect(value: unknown, source: string, depth: number, inputs: RequestInput[]): void {
  if (inputs.length >= MAX_INPUTS || depth > MAX_DEPTH || value === null || value === undefined) {
    return;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
    inputs.push({ source, value: String(value) });
    return;
  }
  if (Array.isArray(value)) {
    // The position is request data too: the same defect in another element must read the same.
    value.forEach((item) => collect(item, `${source}[]`, depth + 1, inputs));
    return;
  }
  if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      collect(item, `${source}.${key}`, depth + 1, inputs);
    }
  }
}

/**
 * Replaces every occurrence of a request value in `text` with `<input:source>`.
 *
 * A value also matches in the forms the application stores it in: trimmed, NFC-normalized with
 * collapsed whitespace, and lowercased (emails are lowercased before lookup). Matching is otherwise
 * case-sensitive: a value that only equals a word of the code's own text in another case
 * ("expense" vs "Expense not found") is not that text. A match must
 * stand on its own: a value glued to letters, digits or `_` is part of another word and is kept.
 */
export function redactRequestInputs(text: string, inputs: readonly RequestInput[]): string {
  const sourceByValue = new Map<string, string>();
  for (const input of inputs) {
    for (const variant of variants(input.value)) {
      if (!sourceByValue.has(variant)) sourceByValue.set(variant, input.source);
    }
  }
  if (sourceByValue.size === 0) return text;

  const alternatives = [...sourceByValue.keys()]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp);
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}_])`,
    'gu',
  );
  return text.replace(pattern, (match) => {
    const source = sourceByValue.get(match);
    return source ? `<input:${source}>` : '<input>';
  });
}

function variants(value: string): string[] {
  if (value.length > MAX_VALUE_LENGTH) return [];
  const trimmed = value.trim();
  const normalized = trimmed.normalize('NFC').replace(/\s+/g, ' ');
  return [...new Set([value, trimmed, normalized, normalized.toLowerCase()])].filter(
    (variant) => variant.length >= MIN_VALUE_LENGTH,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
