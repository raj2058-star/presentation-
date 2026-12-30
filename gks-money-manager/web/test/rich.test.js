// Answers as text with structure: what is shown, what is read aloud, and that nothing in an answer can act as page code.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
globalThis.window = globalThis; createRequire(import.meta.url)('../public/rich.js'); const R = globalThis.GKSRich, h = t => R.html(t);
test('headings, lists, tables, quotes and code', () => {
  assert.match(h('## Plan'), /<h3>Plan<\/h3>/); assert.match(h('- a\n  - b\n- c'), /<ul><li>a<ul><li>b<\/li><\/ul><\/li><li>c<\/li><\/ul>/); assert.match(h('1. a\n2. b'), /<ol[^>]*><li>a<\/li><li>b<\/li><\/ol>/);
  const t = h('| A | B |\n|---|---:|\n| x | 1 |'); assert.match(t, /<table>[\s\S]*<th[^>]*>A<\/th>[\s\S]*<td[^>]*>x<\/td>/); assert.match(t, /right/); assert.match(h('```js\nlet a = "<b>";\n**x**\n```'), /<code>let a = (&quot;|")&lt;b&gt;(&quot;|");\n\*\*x\*\*/); assert.match(h('> q'), /<blockquote>/); assert.match(h('**a** *b* `c`'), /<b>a<\/b> <i>b<\/i> <code>c<\/code>/);
});
test('nothing in an answer can act as page code', () => {
  for (const x of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '[a](javascript:alert(1))', '**<svg onload=alert(1)>**', '| <img src=x onerror=1> |\n|---|\n| <iframe> |', '```<img onerror=1>\n<img onerror=1>\n```', '$<img src=x onerror=1>$', '$$\\href{javascript:alert(1)}{x}$$', '`<b onclick=1>`', '# <a href=x>']) { const r = h(x).replace(/data-[a-z-]+(="[^"]*")?/g, ''); assert.ok(!/<(img|script|svg|iframe|a)\b/i.test(r), x + ' -> ' + r); assert.ok(!/<[^>]*\son\w+=/i.test(r), x + ' -> ' + r); }
});
test('money is not taken for a formula', () => { assert.ok(!R.hasTex(h('It costs $5 and then $10 more.'))); assert.ok(R.hasTex(h('So $x^2$ grows.'))); assert.ok(R.hasTex(h('With it: $$F = n \\times m$$'))); assert.ok(R.hasTex(h('$$F = 1$$'))); });
test('plain text for reading aloud and for titles', () => { assert.equal(R.plain('## Plan\n\nPay **yourself** first.').replace(/\s+/g, ' ').trim(), 'Plan Pay yourself first.'); assert.ok(!/[|*#`]/.test(R.plain('| a | b |\n|---|---|\n| 1 | `2` |', 'en'))); assert.match(R.plain('So $x^2$ grows.', 'en'), /formula on the screen/); assert.equal(R.plain('$$x^2$$', 'en'), ''); });
test('charts show their numbers as text and escape names', () => {
  const c = R.chart({ kind: 'bars', title: '<b>T</b>', items: [{ n: '<img onerror=1>', v: 5, t: '₩5' }] }); assert.ok(!/<img/.test(c)); assert.match(c, /₩5/); assert.equal(R.chart(undefined), '');
});
