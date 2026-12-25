import type { StandardSchemaWithJSON } from '@modelcontextprotocol/server';

type Convert = StandardSchemaWithJSON['~standard']['jsonSchema']['input'];

function undeclared(convert: Convert): Convert {
  return (options) => {
    const json = { ...convert(options) };
    delete json['$schema'];
    return json;
  };
}

/**
 * Publish a tool schema without a `$schema` dialect declaration.
 *
 * The Gemini app reads a tool list that declares one and then fails without
 * calling any tool. MCP reads an undeclared schema as JSON Schema 2020-12,
 * which is the dialect the SDK converts to, so nothing is lost. Validation is
 * inherited from the original schema.
 */
export function withoutSchemaDialect<T extends object>(schema: T): T {
  const standard = (schema as unknown as StandardSchemaWithJSON)['~standard'];
  return Object.create(schema, {
    '~standard': {
      value: {
        ...standard,
        jsonSchema: {
          input: undeclared(standard.jsonSchema.input),
          output: undeclared(standard.jsonSchema.output),
        },
      },
    },
  }) as T;
}
