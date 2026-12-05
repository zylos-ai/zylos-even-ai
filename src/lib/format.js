/**
 * Inbound message assembly for C4 (channel-standards.md 11.6).
 *
 *   [Even G2]
 *   <current-message>
 *   <owner name> said: <text>
 *   </current-message>
 *   (reply hint for the agent)
 *
 * The glasses have a single private conversation, so there is no DM/GROUP
 * suffix and no context blocks. C4 appends the reply route when it delivers
 * the message. Every platform-supplied string is escaped.
 */

/** Short platform label used in the source line. */
export const CHANNEL_TAG = 'Even G2';

export const REPLY_HINT = '(Reply shows on Even G2 glasses: plain text only, no Markdown or emoji, '
  + 'keep it under about 400 characters, conclusion first, one reply per question.)';

/**
 * Escape text so platform content cannot open or close tags.
 * @param {*} text
 * @returns {string}
 */
export function escapeXml(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/'/g, '&apos;').replace(/"/g, '&quot;');
}

/**
 * Build the content passed to c4-receive.
 * @param {object} opts
 * @param {string} opts.userName - Speaker name (config owner_name)
 * @param {string} opts.text - Question text
 * @returns {string}
 */
export function formatMessage({ userName, text }) {
  return `[${CHANNEL_TAG}]\n<current-message>\n${escapeXml(userName)} said: ${escapeXml(text)}\n</current-message>\n${REPLY_HINT}`;
}
