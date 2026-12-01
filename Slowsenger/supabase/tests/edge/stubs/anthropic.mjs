// Stand-in for the Edge Function tests (recognize-commitments.test.mjs, summarize-chat.test.mjs).
// Stand-in for npm:@anthropic-ai/sdk: messages.create answers with globalThis.__anthropic(request)
class APIError extends Error {}
class AuthenticationError extends APIError {}
class RateLimitError extends APIError {}
export default class Anthropic {
  static APIError = APIError;
  static AuthenticationError = AuthenticationError;
  static RateLimitError = RateLimitError;
  constructor(options) { this.options = options; }
  messages = { create: (request) => globalThis.__anthropic(request) };
}
