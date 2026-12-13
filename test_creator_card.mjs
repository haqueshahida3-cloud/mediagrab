import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const load = path => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL(path, import.meta.url),'utf8')).toString('base64'));
const { creatorCard } = await load('./creator-card.js');
const { EXTRA } = await load('./i18n-v2.js');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const helpers=lang=>({esc,t:key=>EXTRA[lang][key] || key,icon:()=>'',compactNum:String});
test('creator cards render both media types without inventing missing metrics',()=>{
  for(const lang of ['en','bn']) for(const type of ['video','gallery']) {
    const html=creatorCard({name:'Real creator',handle:'example',followers:0,url:'https://x.com/example',verified:false},{type,like_count:12,comment_count:2,view_count:80,description:'#travel'},helpers(lang));
    assert.ok(html.includes('>0</dd>'));
    assert.ok(html.includes('>12</dd>'));
    assert.ok(html.includes(EXTRA[lang]['creator.thisPost']));
    assert.ok(!html.includes(EXTRA[lang]['creator.following']+'</dt>'));
    assert.ok(!html.includes('class="verified"'));
    assert.ok(!html.includes('creator.thisPost'));
  }
});
test('untrusted names, captions and profile links cannot execute markup',()=>{
  const html=creatorCard({name:'<script>bad</script>',handle:'a"b',url:'javascript:alert(1)',avatar:'//evil.test/img'}, {description:'<img onerror=bad>'},helpers('en'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(!html.includes('//evil.test'));
  assert.ok(html.includes('&lt;img onerror=bad&gt;'));
  assert.ok(!html.includes('creator-metrics'));
  assert.equal(creatorCard(null,{},helpers('en')),'');
});
