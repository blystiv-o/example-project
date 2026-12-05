import { describe, expect, it } from 'vitest';

import { redactRequestInputs, requestInputs } from './request-inputs';

describe('requestInputs', () => {
  it('collects params, query and nested body values with their source', () => {
    expect(
      requestInputs({
        params: { expenseId: 'abc-123' },
        query: { from: '2026-12-01', tags: ['home', 'work'] },
        body: { user: { email: 'olena@i.ua' }, amountMinor: 125000, admin: true, note: null },
      }),
    ).toEqual([
      { source: 'params.expenseId', value: 'abc-123' },
      { source: 'query.from', value: '2026-12-01' },
      { source: 'query.tags[]', value: 'home' },
      { source: 'query.tags[]', value: 'work' },
      { source: 'body.user.email', value: 'olena@i.ua' },
      { source: 'body.amountMinor', value: '125000' },
    ]);
  });

  it('handles a request without a body', () => {
    expect(requestInputs({ params: {}, query: {} })).toEqual([]);
  });
});

describe('redactRequestInputs', () => {
  const redact = (text: string, inputs: Record<string, string>) =>
    redactRequestInputs(
      text,
      Object.entries(inputs).map(([source, value]) => ({ source, value })),
    );

  it('replaces data from the request in a database error', () => {
    expect(
      redact('invalid input syntax for type uuid: "oksana.qa88349@i.ua"', {
        'body.email': '  Oksana.QA88349@i.ua ',
        'body.password': 'Pw-123456',
      }),
    ).toBe('invalid input syntax for type uuid: "<input:body.email>"');
  });

  it('keeps numbers and names that came from the schema or the code', () => {
    const inputs = { 'body.name': 'Олена Петренко', 'body.email': 'olena@i.ua' };
    expect(redact('value too long for type character varying(80)', inputs)).toBe(
      'value too long for type character varying(80)',
    );
    expect(redact('column "email_normalized" of relation "users" does not exist', inputs)).toBe(
      'column "email_normalized" of relation "users" does not exist',
    );
  });

  it('replaces unquoted values and values inside paths', () => {
    expect(redact('Cannot convert 12abc to a BigInt', { 'query.amount': '12abc' })).toBe(
      'Cannot convert <input:query.amount> to a BigInt',
    );
    expect(
      redact("ENOENT: no such file or directory, open '/tmp/uploads/passport-scan.pdf'", {
        'body.fileName': 'passport-scan.pdf',
      }),
    ).toBe("ENOENT: no such file or directory, open '/tmp/uploads/<input:body.fileName>'");
  });

  it('matches the normalized form the application stores', () => {
    expect(redact('Category "Їжа вдома" already exists', { 'body.name': ' Їжа   вдома ' })).toBe(
      'Category "<input:body.name>" already exists',
    );
  });

  it('matches the lowercased form the application stores', () => {
    expect(redact('User ana@example.com not found', { 'body.email': 'Ana@Example.com' })).toBe(
      'User <input:body.email> not found',
    );
  });

  it('keeps a word of the code text that equals a value only in another case', () => {
    expect(redact('Expense not found for user', { 'body.type': 'expense' })).toBe(
      'Expense not found for user',
    );
  });

  it('prefers the longest value when one value contains another', () => {
    expect(
      redact('duplicate olena.home@i.ua for olena', {
        'body.name': 'olena',
        'body.email': 'olena.home@i.ua',
      }),
    ).toBe('duplicate <input:body.email> for <input:body.name>');
  });

  it('ignores short values and values that are part of a longer word', () => {
    expect(
      redact('User 42 not found in users_archive', { 'params.id': '42', 'body.x': 'users' }),
    ).toBe('User 42 not found in users_archive');
  });

  it('escapes regular expression characters in values', () => {
    expect(redact('bad pattern (a+)+$ given', { 'query.q': '(a+)+$' })).toBe(
      'bad pattern <input:query.q> given',
    );
  });

  it('returns the text unchanged when there are no inputs', () => {
    expect(redactRequestInputs('connect ECONNREFUSED 10.0.3.7:5432', [])).toBe(
      'connect ECONNREFUSED 10.0.3.7:5432',
    );
  });
});
