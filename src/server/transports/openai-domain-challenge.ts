import type { Express } from 'express';

/**
 * The OpenAI publisher portal must GET one exact provider-issued challenge from
 * the public MCP host. It has no OAuth token, so mount before the bearer guard;
 * preserve trusted ingress, rate limiting, security headers and origin checks.
 * An absent token has no public value and returns 404. Never infer/create one.
 */
export function mountOpenAiDomainChallenge(app: Express, rawToken?: string): void {
  if (rawToken !== undefined && !/^[!-~]{8,2048}$/.test(rawToken)) {
    throw new Error('Invalid OpenAI domain challenge token: expected one non-empty ASCII line.');
  }
  app.get('/.well-known/openai-apps-challenge', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!rawToken) {
      res.type('text/plain').sendStatus(404);
      return;
    }
    res.type('text/plain').status(200).send(rawToken);
  });
}
