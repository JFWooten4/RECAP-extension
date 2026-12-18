import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('popup preserves Archive, Settings, Spend Tracker, and Donate in that order', async () => {
  const html = await readFile(new URL('../src/options.html', import.meta.url), 'utf8');
  const tabList = html.match(/<nav class="popup-tabs".*?<\/nav>/s)[0];
  assert.deepEqual([...tabList.matchAll(/aria-controls="([^"]*)"/g)].map((m) => m[1]),
    ['nav-recap', 'nav-settings', 'nav-spend', 'nav-donate']);
  for (const panel of ['nav-recap', 'nav-settings', 'nav-spend', 'nav-donate'])
    assert.match(html, new RegExp('id="' + panel + '"[^>]*aria-labelledby="' + panel + '-tab"'));
  assert.equal([...html.matchAll(/id="nav-recap-tab"/g)].length, 1);
});
