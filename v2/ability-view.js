(() => {
  'use strict';
  const G=globalThis.GD;
  G.abilityView=function({profile:p,active,source,sources,history,error,pending,busy,btn,escape:e,date,icon}){
    const {rate}=G.abilities;
    const dim=p.dims.find(d=>d.id===active)||p.dims[0],selected=dim.id;
    const locked=busy?'disabled':'';
    const noSample=p.now.length===0&&!p.questions;
    const range=n=>n?'近 '+n+' 副':'全部';
    const delta=m=>{
      const before=m.prev;
      if(!p.limit||!m.d||!before?.d)return '';
      const diff=Math.round(100*(m.n/m.d-before.n/before.d));
      return `<span class="ability-delta" title="前一组 ${before.n} / ${before.d}">${diff?(diff>0?'+':'')+diff+' 个百分点':'与前一组持平'}</span>`;
    };
    const latest=scope=>history.find(x=>x.scope===scope&&x.channel===source);
    const full=latest('all'),individual=latest(selected);
    const result=individual&&(!full||individual.ts>=full.ts)?individual:full;
    const status=r=>r?`<small>${e(r.source)} · ${date(r.ts)} · ${r.unsaved?'仅本次可见':r.current?'已保存':'此前样本，数据已变化'}</small>`:'';
    const analysis=full?`<article class="ability-analysis">
      <div><b>综合诊断</b>${status(full)}</div><p>${e(full.summary)}</p>
      <details><summary>展开六项讲评</summary>${p.dims.map(d=>`<h4>${d.label}</h4><p>${e(full.sections[d.id])}</p>`).join('')}</details></article>`:'';
    function tile(d){
      const m=d.primary,on=selected===d.id;
      const metric=m.d?rate(m):'—';
      const sub=m.d?m.n+' / '+m.d:m.exercise?'尚未答题':'暂无机会';
      return btn('ability-'+d.id,`<span class="ability-tile-title"><b><i>0${d.num}</i>${d.label}</b>
        ${latest(d.id)||full?'<small>AI 讲评</small>':icon('right',14)}</span>
        <span class="ability-score"><strong>${metric}</strong><small>${sub}</small></span>
        <span class="ability-indicator">${e(m.label)}${m.d&&m.d<5?' · 样本少':''}</span>
        <span class="ability-bar"><i style="width:${m.d?rate(m):'0%'}"></i></span>`,
        'ability-tile'+(on?' selected':''),'aria-pressed="'+on+'" aria-controls="ability-detail"');
    }
    const metric=m=>`<div class="ability-row">
      <div><b>${e(m.label)}</b><p>${e(m.note)}</p></div>
      <div class="ability-value">${m.d?`<b>${rate(m)}</b>　${m.n} / ${m.d}`:'暂无样本'}
      ${p.limit&&m.prev?.d?`<small>前组 ${m.prev.n} / ${m.prev.d}</small>${delta(m)}`:''}</div></div>`;
    const tests=dim.rows.filter(m=>m.exercise),plays=dim.rows.filter(m=>!m.exercise);
    function example(x){
      const r=p.samples.get(x.id);if(!r)return '';
      const step=x.at==null?'开局':x.quiz?'已走 '+x.at+' 步':'第 '+(x.at+1)+' 步';
      const title=(r.drill?'专项 · ':'')+'第 '+r.number+' 副 · 打 '+G.face(r.level)+' · '+step;
      return btn('ability-case-'+e(x.id)+'_'+(x.at==null?'start':x.at)+(x.quiz?'_quiz':''),
        `<span><b>${title}</b>${icon('right',13)}</span><span>${e(x.why||x.text)}</span>`,'ability-case');
    }
    const body=`<section class="ability-detail" id="ability-detail">
      <div class="ability-line"><h2>${dim.label}</h2>${btn('ability-single','AI 分析'+dim.label,'soft',busy||!(dim.rows.some(m=>m.d)||dim.lessons.length)?'disabled':'')}</div>
      ${result?`<article class="ability-insight"><div><b>${dim.label}讲评</b>${status(result)}</div>
        ${result===individual&&result.summary!==result.sections[selected]?`<p>${e(result.summary)}</p>`:''}
        <p>${e(result.sections[selected])}</p></article>`:''}
      <div class="ability-columns"><div>
      ${tests.length||dim.id==='shape'?`<h3>练习成绩 <small>${dim.tests.d?dim.tests.n+' / '+dim.tests.d+' 题达标':'暂无样本'}${dim.seconds?' · 平均 '+dim.seconds+' 秒':''}</small></h3>
        ${dim.breakdown.length?`<div class="ability-breakdown">${dim.breakdown.map(m=>`<span>${e(m.topic)} <b>${m.n} / ${m.d}</b></span>`).join('')}</div>`:''}
        ${tests.map(metric).join('')||'<p class="ability-empty">完成一次最少手数、找同花顺或牌力自评中的同花顺估计后，在这里看成绩。</p>'}`:''}
      ${plays.length?`<h3>实战记录 <small>次数 / 机会</small></h3>${plays.map(metric).join('')}`:''}
      </div><aside>
        <div class="ability-hint"><b>下次试试</b><p>${e(dim.hint)}</p>${btn(dim.action,dim.practice+' '+icon('right',13),'text-link')}
        ${selected==='shape'?btn('p-mode-flush','找同花顺 '+icon('right',13),'text-link'):''}</div>
        <h3>回看牌例</h3>
        ${dim.examples.slice(0,3).map(example).join('')||'<p class="ability-empty">暂时没有可定位的牌例。</p>'}
        ${dim.examples.length>3?`<details><summary>更多牌例</summary>${dim.examples.slice(3).map(example).join('')}</details>`:''}
        ${dim.lessons.length?`<details class="ability-notes"><summary>相关整副讲评 · ${dim.lessons.length} 副</summary>${dim.lessons.slice(0,6).map(example).join('')}</details>`:''}
      </aside></div>
    </section>`;
    return `<main class="paper" id="ability-profile">
      <div class="ability-line ability-top"><h1>能力档案</h1><div class="ability-ranges" aria-label="统计范围">
        ${[10,20,50,0].map(n=>btn('ability-window-'+n,range(n),n===p.limit?'on':'','aria-pressed="'+(n===p.limit)+'"')).join('')}</div></div>
      <div class="ability-summary"><span>实战 <b>${p.now.length}</b> 副　含专项 ${p.now.filter(r=>r.drill).length} 副　已整副讲评 ${p.reviewed} 副</span>
        <span>练习 <b>${p.questions}</b> 题${p.limit?'　每项取最近 '+p.limit+' 题':''}</span></div>
      <section class="ability-tools">
        <div><h3>AI 深度分析</h3><p>根据量化记录、典型牌例和已有讲评，找出值得优先练习的地方。</p></div>
        <div class="ability-controls"><select id="ability-source" aria-label="能力分析来源">
          ${sources.map(([key,title,ready])=>`<option value="${key}" ${source===key?'selected':''}>${e(title)}${ready?'':' · 未接入'}</option>`).join('')}
        </select>${source==='custom'?btn('ability-config','设置','soft',locked):''}
        ${btn('ability-all',pending?'分析中…':full?'重新综合诊断':'AI 综合诊断','green',busy||noSample?'disabled':'')}</div>
      </section>
      ${pending?`<p role="status" class="ability-running">${e(pending)} · 可以切换页面，请保留应用窗口。</p>`:busy?'<p class="ability-running">另一份讲评正在生成，请稍候。</p>':''}
      ${error?`<p class="ability-error" role="alert">${e(error)}</p>`:''}
      ${analysis}
      ${noSample?'<p class="ability-empty">打完一副自己的牌，或先完成一道练习题，即可开始查看记录。</p>':''}
      <div class="ability-line ability-caption"><h3>六项观察</h3><span>练习显示答对率，实战显示发生率。点选一项查看明细。</span></div>
      <section class="ability-grid">${p.dims.map(tile).join('')}</section>
      ${body}
      <details class="ability-info"><summary>统计范围与计分说明</summary>
        <p>按结束时间取本人参与的完局，含专项。排除观战、重打分支、已标识为导入的牌谱和托管动作。旧版导入记录可能缺少来源。实战只统计有选择的手动决策。比例描述打法，不能直接换算成技术评分或胜率。</p>
        <p>理牌取首次独立交卷结果，查看答案后补做不计，牌力自评只统计同花顺数量估计。记牌与算牌来自有效的自测答题，包括进行中的本人对局，同一局面重复做同一道题只取第一次。揭开复盘遮罩不计。自测可能用过记牌器。</p>
        <p>${p.limit?'实战前一组有 '+p.prev.length+' 副，练习前一组按各维度分别取前 '+p.limit+' 题。有两组样本才显示变化，样本少时以牌例为准。':'全部记录不设对比组。'}已有整副讲评按相关内容归类，原文可在对应牌谱查看。综合与单项报告按分析来源和范围分别保存在本机，切换时不会发起请求。</p>
      </details>
    </main>`;
  };
})();
