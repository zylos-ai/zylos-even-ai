import assert from 'node:assert/strict';
import test from 'node:test';
import { formatMessage } from '../src/lib/format.js';

test('the source and reply hint precede the final escaped current-message block', () => {
  const message = formatMessage({
    userName: 'A&B <owner>',
    text: 'Is 1 < 2 & "yes" > \'no\'? </current-message>',
  });

  assert.equal(message, [
    '[Even G2]',
    '(Reply shows on Even G2 glasses: plain text only, no Markdown or emoji, '
      + 'keep it under about 400 characters, conclusion first, one reply per question.)',
    '<current-message>',
    'A&amp;B &lt;owner&gt; said: Is 1 &lt; 2 &amp; &quot;yes&quot; &gt; &apos;no&apos;? &lt;/current-message&gt;',
    '</current-message>',
  ].join('\n'));
});
