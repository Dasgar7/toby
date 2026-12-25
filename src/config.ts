/**
 * Toby configuration. This is the one file for service addresses and access tokens.
 *
 * Tokens are empty placeholders for now. Toby has no login screen yet, so the two
 * services below that need a signed-in user will fail with a clear message until
 * a token is pasted here and the app is rebuilt:
 *
 *   zenSessionToken  A Zen session token (Bearer) for GNX Smith chat.
 *                    Without it the chat endpoint answers 401 "Sign in first.".
 *   lurkSessionToken A Genex session token (Bearer) for Lurk's build API.
 *                    Without it Lurk answers 401 "Sign in to build and save projects.".
 *
 * Web research, image generation and the code sandbox need no token.
 */
export type TobyConfig = {
  zenBaseUrl: string;
  searchBaseUrl: string;
  imageBaseUrl: string;
  lurkBaseUrl: string;
  sandboxUrl: string;
  zenSessionToken: string;
  lurkSessionToken: string;
  searchApiKey: string;
};

export const CONFIG: TobyConfig = {
  // GNX Smith brain, through the Zen server. POST {zenBaseUrl}/api/chat (SSE stream).
  zenBaseUrl: 'https://zen-auth-r6tc.onrender.com',
  // GNX Search 1.0. POST {searchBaseUrl}/v1/search with { query, limit }.
  searchBaseUrl: 'https://gnx-search.onrender.com',
  // GNX Image 1.0. GET {imageBaseUrl}/v1/image.jpg?prompt=...&steps=20&size=384.
  imageBaseUrl: 'https://gnx-image.onrender.com',
  // Lurk, the vibe coding app. POST {lurkBaseUrl}/api/agent/build (SSE stream).
  lurkBaseUrl: 'https://lurk-vibe.vercel.app',
  // Public code runner for the per-chat computer workspace (no key needed).
  sandboxUrl: 'https://wandbox.org/api/compile.json',

  // PASTE TOKEN HERE: Zen session token for the chat endpoint.
  zenSessionToken: '',
  // PASTE TOKEN HERE: Genex / Lurk session token for the Lurk build API.
  lurkSessionToken: '',
  // Optional: key for GNX Search, only if the search server asks for one.
  searchApiKey: '',
};

/** A token counts as set when it is not empty and not a placeholder word. */
export function tokenIsSet(token: string): boolean {
  const value = (token || '').trim();
  return value.length > 8 && !/paste|your[-_ ]?token|placeholder/i.test(value);
}

export const SEARCH_LIMIT = 6;
export const IMAGE_SIZE = 384;
export const IMAGE_STEPS = 20;
export const MODEL_NAME = 'GNX Smith';
export const MAX_AUTO_CONTINUES = 2;
