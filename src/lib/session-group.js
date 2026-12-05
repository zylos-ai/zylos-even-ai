/**
 * Session-group mapping for zylos-core multi-session mode.
 *
 * Even G2 has a single conversation: every question arrives on endpoint
 * `glasses` and goes to the local group `glasses` (Core adds the namespace,
 * e.g. `even-ai:glasses`). Any other endpoint is not a conversation of this
 * component and fails. Names are fixed once live.
 */

/** Core's limits for the name a component passes (Core adds `<namespace>:`). */
export const SESSION_GROUP_MAX_LENGTH = 95;
export const SESSION_GROUP_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

/** The only endpoint and its local session group. */
export const ENDPOINT = 'glasses';
export const SESSION_GROUP = 'glasses';

/**
 * Whether Core would accept this nonempty name.
 * @param {string} name
 * @returns {boolean}
 */
export function isValidSessionGroup(name) {
  return typeof name === 'string' && name.length <= SESSION_GROUP_MAX_LENGTH
    && SESSION_GROUP_PATTERN.test(name);
}

/**
 * @param {string} endpoint - Reply endpoint
 * @returns {string} Group name without namespace
 * @throws {Error} For any endpoint other than `glasses`
 */
export function sessionGroupFromEndpoint(endpoint) {
  if (endpoint === ENDPOINT) return SESSION_GROUP;
  throw new Error(`Unknown endpoint: ${JSON.stringify(String(endpoint)).slice(0, 80)}`);
}
