'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards');
require('../art');
const {lessonHTML}=globalThis.GD;
const sample=[
  '**Codex 讲评**',
  '**我会出 ♥Q，压上家的 ♠J。** 实战出 ♥K。',
  '## 一、先看当前局势',
  '- 对家剩 7 张。','- 我有三张 K。',
  '| 比较项 | ♥Q | ♥K |',
  '|:---|---|---:|',
  '| 当前压制力 | 对手用 K 即可接 | 需要 A 或更大 |',
  '| K 的结构 | 保留三张 K | 只剩一对 K |',
  '`♠10 ♥J ♥Q ♠K ♠A`',
  '实战分差 -31.26，首选 >99.9%，实战 <0.1%。'
].join('\r\n\r\n');
test('plain template has four labels and keeps cards, percentages and negative scores',()=>{
  const html=lessonHTML('建议　出 ♥Q，保三张 K。\n取舍　♥K 挡住单 K。\n记牌　外面还有 3 张 K。\n变招　下家快走时出 ♥K。','fold');
  assert.equal((html.match(/class="lesson-point"/g)||[]).length,4);
  assert.doesNotMatch(html,/details/);
  assert.match(html,/<b>建议<\/b>/);
  assert.match(html,/♥Q/);
  assert.match(lessonHTML('建议　要不起。'),/要不起/);
  assert.match(lessonHTML('**取舍**：压 ♥K。'),/<b>取舍<\/b>/);
  assert.match(lessonHTML('局面 +1.92，分差 -31.26，偏好 <0.1%。'),/\+1\.92，分差 -31\.26，偏好 &lt;0\.1%/);
});
test('formats ordinary Markdown and the backslash-escaped copy the same way',()=>{
  const html=lessonHTML(sample);
  assert.equal(html,lessonHTML(sample.replace(/[*#`]|^[|-]/gm,'\\$&')));
  assert.doesNotMatch(html,/Codex 讲评|\*\*|##|`|\\|\|---/);
  assert.match(html,/lesson-heading/);
  assert.match(html,/lesson-play/);
  assert.equal((html.match(/<td>/g)||[]).length,4);
  assert.equal((html.match(/class="lesson-bullet"/g)||[]).length,2);
  assert.match(html,/<th scope="row">K 的结构<\/th>/);
  assert.match(html,/-31\.26，首选 &gt;99\.9%，实战 &lt;0\.1%/);
});
test('long replies are expandable, and a report button contains only a short excerpt',()=>{
  const html=lessonHTML(sample,'fold');
  assert.match(html,/压上家的 ♠J。.*<details/);
  assert.match(html,/<details.*<table.*-31.26.*<\/details>/);
  const row=lessonHTML(sample,'excerpt');
  assert.match(row,/我会出/);
  assert.doesNotMatch(row,/<(?:details|table|button|div)/);
  const long='保留三张 K。'.repeat(85)+'最后一手。';
  assert.ok(lessonHTML(long,'fold').includes(long));
  assert.match(lessonHTML('建议　过牌。','fold'),/过牌/);
});
test('all content stays inert in every surface, including formatted table cells',()=>{
  const html='**<img src=x onerror=alert(1)>**\n## <b>标签</b>\n| <script> | x |\n|---|---|\n| a | </td><iframe src="file:"> |';
  for(const mode of ['full','fold','excerpt']){
    const view=lessonHTML(html,mode);
    assert.doesNotMatch(view,/<(?:img|iframe|script|b)[ >]/i);
    assert.match(view,/&lt;img/);
  }
  assert.doesNotMatch(lessonHTML('早出 | 晚出\n|选择|\n-31.26'),/<table/);
});
