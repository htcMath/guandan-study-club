(() => {
  // Project glyphs drawn on a 24-unit grid. Pips echo the suit on the table.
  const path = d=>'<path d="'+d+'"/>';
  const ring = (x,y,r)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
  const mirror = content=>'<g transform="translate(24 0) scale(-1 1)">'+content+'</g>';
  const pip = (x,y)=>'<path fill="currentColor" stroke="none" d="M'+x+' '+y+'l2.7 3.65-2.7 3.65-2.7-3.65Z"/>';
  const forward = path('M9 5.75 15.5 12 9 18.25');
  const toEnd = path('M5.5 5.25 14 12 5.5 18.75Zm13 0v13.5');
  const shapes = {
    table: '<rect x="3" y="3.5" width="12.5" height="16.75" rx="2.5"/>'+pip(9.25,8.25)+
      path('m18.5 6.25 1.6.45q1.9.5 1.3 2.5l-2.8 9.6'),
    aim: ring(12,12,8)+ring(12,12,2.1)+path('M12 2v4.7M12 22v-4.7M2 12h4.7M22 12h-4.7'),
    book: path('M12 6Q8.7 3.6 2.75 4.5v14q5.85-.8 9.25 1.6 3.4-2.4 9.25-1.6v-14Q15.3 3.6 12 6v14M6 9l2.6.4M6 13l2.6.4'),
    online: ring(12,7.5,3.4)+path('M6.3 20v-1.5a5.7 5.7 0 0 1 11.4 0V20ZM5.5 6.6q-4.1 2 .1 5.1m12.9-5.1q4.1 2-.1 5.1M5 14q-3 .6-3 4M19 14q3 .6 3 4'),
    archive: path('M4.25 8.5a8.7 8.7 0 1 1-.2 7.5M3 4.5l.3 5.4 5.1-.8')+
      '<path fill="currentColor" stroke="none" d="M10 7.75v8.5L16.5 12Z"/>',
    settings: ring(8,7,2.55)+ring(16,17,2.55)+path('M2.7 7h2.75m5.1 0H21.3M2.7 17h10.75m5.1 0h2.75'),
    arrow:path('M3.5 12h16.75m-6.5-6.25 6.5 6.25-6.5 6.25'),
    left:mirror(forward),right:forward,first:mirror(toEnd),last:toEnd,
    pause:path('M7.1 5h2v14h-2zM15 5h2v14h-2z'),
    play:'<path fill="currentColor" d="M6.8 4.85q0-1.25 1.2-.5L19.55 12 8 19.65q-1.2.75-1.2-.5Z"/>',
    down:'<g transform="rotate(90 12 12)">'+forward+'</g>',
    close:path('M5.4 5.4l13.2 13.2M18.6 5.4 5.4 18.6'),
    idea:path('M9 17.5h6Q15 15 17 13a6.9 6.9 0 1 0-10 0q2 2 2 4.5m1.2 3.4h3.6M12 17V11L9.7 9M12 11l2.3-2'),
    undo:path('M8.75 4.25 3 9.5l5.75 5.25M4 9.5h11q5.5 0 5.5 5.25T15 20h-3'),
    flag:path('M5 21.25V3.5q3.3-2 7 0t7 .2v10q-3 1.8-7 0t-7 0'),
    save:path('M12 2.75v12.5L7.4 10.6M12 15.25l4.6-4.65M3.75 15v3q0 2.2 2 2.2h12.5q2 0 2-2.2v-3'),
    trash:path('M3 6h18M9 5V3h6v2M5.3 6l1 13q.1 1.8 2 1.8h7.4q1.9 0 2-1.8l1-13M10 10v6.8m4-6.8v6.8'),
    swap:path('M3.3 7.7h17.4L16 3.3M20.7 16.3H3.3L8 20.7'),
    refresh:path('M4 10q.7-6.4 8-6.4 5 0 7.8 5.8m-5 .1h5.5V4M20 14q-.7 6.4-8 6.4-5 0-7.8-5.8m5-.1H3.7V20'),
    check:path('M3.25 12.3 9.5 18 20.75 5.8'),
    clock:ring(12,12,9.25)+path('M11.5 6.1v6.3l4.4 2'),
    bot:'<rect x="4.25" y="6.25" width="15.5" height="13.5" rx="4"/>'+
      path('M12 2v4M2 11v4M22 11v4M9 11.1v2.8m6-2.8v2.8'),
    star:path('M12 2.3l2.9 6.1 6.35.9-4.65 4.8 1.1 6.55-5.7-3.1-5.7 3.1 1.1-6.55-4.65-4.8 6.35-.9Z'),
    menu:path('M3.75 5.5h16.5m-16.5 6.5h16.5m-16.5 6.5h16.5')
  };

  const icon = (name,size=18)=>'<svg viewBox="0 0 24 24" width="'+size+'" height="'+size+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">'+shapes[name]+'</svg>';
  // Original animal portraits, painted in the same coordinate frame.
  const faces = [
    '',
    '<circle fill="#eed1a4" cx="40" cy="40" r="40"/><path fill="#985532" d="M12 81q6-22 28-22t28 22"/><path fill="#dd7c42" d="M13 39Q7 23 13 7q13 4 19 13h16q7-10 19-13 6 17 0 32l6 10Q57 65 40 68 23 65 7 49Z"/><path fill="#613b2d" d="M14 12q10 4 13 11l-11 6zm52 0q-10 4-13 11l11 6z"/><path fill="#fff2d7" d="M7 49q15-13 33 6 18-19 33-6Q53 68 40 68T7 49"/><path fill="#b2522e" d="m35 19 5 12 5-12"/><path stroke="#753822" d="m20 35 7-2m26 0 7 2" stroke-width="2" stroke-linecap="round"/>',
    '<circle fill="#c6dac1" cx="40" cy="40" r="40"/><path fill="#212f32" d="M8 81q9-24 32-24t32 24"/><circle cx="20" cy="22" r="12" fill="#263132"/><circle cx="60" cy="22" r="12" fill="#263132"/><path fill="#fff8e7" d="M8 48Q9 16 40 16t32 32q-1 21-32 21T8 48"/><g fill="#303b3b"><ellipse cx="25" cy="43" rx="10" ry="12" transform="rotate(28 25 43)"/><ellipse cx="55" cy="43" rx="10" ry="12" transform="rotate(-28 55 43)"/></g><path d="m28 66 12 5 12-5-2 11-10-4-10 4z" fill="#b94737"/>',
    '<circle fill="#bed5de" cx="40" cy="40" r="40"/><path fill="#b38c54" d="M10 86q5-27 30-27t30 27"/><path fill="#f2ba66" d="M10 43 12 9l18 11q10-3 20 0L68 9l2 34q4 24-30 26T10 43"/><path fill="#d58e46" d="m27 21 6 11 1-13 6 12 6-12 1 13 6-11q-13-6-26 0M11 36l11 3-12 4m59-7-11 3 12 4"/><path fill="#fff2dc" d="M39 37c-5 15-22 9-22 19q0 13 23 13t23-13c0-10-17-4-24-19"/><path fill="#b46b50" d="m15 16 9 7-9 5m50-12-9 7 9 5"/><path stroke="#7f5435" stroke-width="1.5" d="m7 49 15 3M9 58l13-2m51-7-15 3m13 6-13-2"/>',
    // White rabbit
    '<circle cx="40" cy="40" r="40" fill="#c5b9dc"/><path fill="#f8e8d9" d="M13 83q5-24 27-24t27 24"/>'+
    '<path fill="#fff9ed" d="M18 36C9 6 28-13 35 28h9C52-10 76 2 60 38Z"/>'+
    '<path fill="#efb0aa" d="M22 32C17 7 27 4 31 30m17 0C56 3 66 7 56 33"/>'+
    '<path fill="#248577" d="M17 63q23-6 46 0l-3 8q-18 7-39 0z"/><path fill="#186056" d="m48 70 9-4 5 12-9 2z"/>'+
    '<path fill="#fff9ed" d="M11 51Q12 26 40 26t29 25q2 17-29 17T11 51"/>'+
    '<g fill="#f4b1a3"><ellipse cx="20" cy="54" rx="6" ry="3.5"/><ellipse cx="60" cy="54" rx="6" ry="3.5"/></g>'+
    '<path fill="none" stroke="#483335" stroke-width="3.5" stroke-linecap="round" d="M21 46q5-8 10 0m18 0q5-8 10 0"/>'+
    '<path fill="#cd786c" d="M35 50q5-3 10 0-5 9-10 0"/><path fill="none" stroke="#663f38" stroke-width="2" stroke-linecap="round" d="M33 56q4 4 7-2 3 6 7 2"/>',
    // Spectacled bear
    '<circle cx="40" cy="40" r="40" fill="#c5dfd5"/><path fill="#895335" d="M8 84q7-25 32-25t32 25"/>'+
    '<g fill="#b87348"><circle cx="18" cy="21" r="12"/><circle cx="62" cy="21" r="12"/></g>'+
    '<g fill="#794431"><circle cx="18" cy="21" r="7"/><circle cx="62" cy="21" r="7"/></g>'+
    '<path fill="#e7aa45" d="M16 63q24-9 48 0L40 80z"/><path fill="#bb7b50" d="M8 46Q8 14 40 14t32 32Q72 69 40 69T8 46"/>'+
    '<ellipse cx="40" cy="55" rx="16" ry="12" fill="#f2d2a1"/>'+
    '<g fill="#f9e1b3" stroke="#492f28" stroke-width="3"><circle cx="25" cy="38" r="11"/><circle cx="55" cy="38" r="11"/><path d="M36 37q4-3 8 0"/></g>'+
    '<g fill="#2f2624"><ellipse cx="26" cy="39" rx="3" ry="4"/><ellipse cx="54" cy="39" rx="3" ry="4"/><path d="M33 51q7-5 14 0-1 6-7 6t-7-6"/></g>'+
    '<path fill="none" stroke="#542f21" stroke-width="2" stroke-linecap="round" d="M40 56v4q4 3 7-1"/>',
    // Otter holding a shell
    '<circle cx="40" cy="40" r="40" fill="#9dcbd4"/><ellipse cx="40" cy="78" rx="29" ry="25" fill="#865236"/>'+
    '<g fill="#925d3f"><circle cx="13" cy="31" r="8"/><circle cx="67" cy="31" r="8"/></g>'+
    '<path fill="#aa7047" d="M7 44Q8 13 40 13t33 31q0 21-33 21T7 44"/>'+
    '<path fill="#ffe4b9" d="M8 48q7-9 21-8 11-6 22 0 14-1 21 8-4 12-18 15l4 17H22l4-17Q12 60 8 48"/>'+
    '<ellipse cx="25" cy="35" rx="4" ry="5" fill="#272829"/><circle cx="26" cy="33" r="1.5" fill="#fff"/>'+
    '<path d="M50 36q5-6 11-2-7 0-10 4" stroke="#2e2924" stroke-width="2.5" stroke-linejoin="round" fill="none"/>'+
    '<path fill="#47302a" d="M33 42q7-5 14 0-1 6-7 6t-7-6M33 51q4 1 7-4 3 5 7 4-7 15-14 0"/>'+
    '<path stroke="#6e4836" stroke-width="1.8" stroke-linecap="round" d="m5 43 16 4M7 54l14-3m38-4 16-4M59 51l14 3"/>'+
    '<path fill="#d97961" d="M35 78 25 67q0-7 8-6 7-8 14 0 8-1 8 6L45 78Z"/><path d="m32 64 6 12m2-15v14m8-11-6 12" stroke="#ffd3a7" stroke-width="2.5"/>'+
    '<g fill="#98613e"><ellipse cx="24" cy="70" rx="8" ry="6"/><ellipse cx="56" cy="70" rx="8" ry="6"/></g>',
    // Spotted deer
    '<circle cx="40" cy="40" r="40" fill="#ccdbaf"/><path d="M33 29Q22 20 26 7m-1 12-9-4M47 29q11-9 7-22m1 12 9-4" stroke="#784630" stroke-width="5" fill="none" stroke-linecap="round"/>'+
    '<path fill="#ab603e" d="M20 83q0-24 20-24t20 24M26 42Q8 45 4 24q15-2 24 10m26 8q18 3 22-18-15-2-24 10"/>'+
    '<path fill="#f2bc94" d="M25 39Q14 39 10 29q9 0 15 10m30 0q11 0 15-10-9 0-15 10"/>'+
    '<path fill="#d28953" d="M16 45Q17 21 40 21t24 24Q62 65 40 73 18 65 16 45"/>'+
    '<path fill="#fff0d4" d="M16 45q11 14 19 5l5-9 5 9q8 9 19-5Q62 65 40 73 18 65 16 45"/>'+
    '<g fill="#fff1d6"><circle cx="33" cy="30" r="2.5"/><circle cx="47" cy="30" r="2.5"/><circle cx="40" cy="35" r="2.5"/></g>'+
    '<g fill="#392927"><ellipse cx="27" cy="44" rx="4.8" ry="6"/><ellipse cx="53" cy="44" rx="4.8" ry="6"/><path d="M34 56q6-4 12 0-1 7-6 7t-6-7"/></g>'+
    '<g fill="#fff"><circle cx="28" cy="42" r="1.8"/><circle cx="54" cy="42" r="1.8"/></g><path stroke="#814830" d="M37 65q3 2 6 0" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
    // Penguin
    '<circle cx="40" cy="40" r="40" fill="#efd0bd"/><path fill="#253d50" d="M9 80V45Q9 12 37 10l-4-6q9 0 13 7 25 3 25 34v35"/>'+
    '<path fill="#fff9e9" d="M15 46c0-23 19-29 25-10 6-19 25-13 25 10q0 20-25 20T15 46"/>'+
    '<g fill="#253342"><ellipse cx="28" cy="41" rx="3.5" ry="4.5"/><ellipse cx="52" cy="41" rx="3.5" ry="4.5"/></g>'+
    '<path fill="none" stroke="#253342" stroke-width="3" stroke-linecap="round" d="m23 32 10 4m14 0 10-4"/>'+
    '<path fill="#d77727" d="m30 50 10 9 10-9"/><path fill="#ffb943" d="m29 50 11-6 11 6-11 3z"/>'+
    '<path fill="#f3ae90" d="M18 47h8v4h-8zm36 0h8v4h-8z"/><path fill="#cb4e42" d="M12 59q28 10 56 0l-1 10q-27 10-54 0z"/>'+
    '<path fill="#a53931" d="m45 65 10-2 5 14-11 3z"/><path fill="#ffcb73" d="m47 71 10-3 1 3-10 3z"/>'
  ];
  function portrait(i) {
    const start='<svg class="portrait" viewBox="0 0 80 80" aria-hidden="true">'+faces[i];
    if(i>3)return start+'</svg>';
    return start+
    '<g fill="#202b2c"><ellipse cx="26" cy="42" rx="3.3" ry="4.3"/><ellipse cx="54" cy="42" rx="3.3" ry="4.3"/><path d="M35 50q5-3 10 0-1 5-5 5t-5-5"/></g><g fill="#fff"><circle cx="27" cy="41" r="1.3"/><circle cx="55" cy="41" r="1.3"/></g><path d="M40 54q-3 6-7 2m7-2q3 6 7 2" stroke="#30332b" fill="none" stroke-width="1.5" stroke-linecap="round"/></svg>';
  }
  globalThis.GD.portraitNames=['','狐狸','熊猫','橘猫','白兔','棕熊','水獭','小鹿','企鹅'];
  function landscape() {
    let waves='';
    for (let j=0;j<14;j++) {
      waves+='<path d="M0 '+(332+7*j)+' q80 -12 150 0t152 0t165 1m350 0q72 -12 170 0t168 0t164 1" opacity="'+(1-j/16)+'"/>';
    }
    return `<svg class="land" viewBox="0 0 1400 550" preserveAspectRatio="none" aria-hidden="true">
      <g fill="#9bc9ab" opacity=".36"><path d="M0 182Q20 163 68 188L159 268 238 243 312 290 402 311 470 332H0ZM1400 182L1332 213 1281 211 1186 271 1162 265 1080 290 965 332H1400Z"/></g>
      <g fill="#032e2d"><path d="M0 222 72 254 99 251 170 297 214 294 371 338H0ZM1400 230 1320 258 1270 249 1160 316 1113 313 1020 339H1400Z"/></g>
      <g fill="none" stroke="#a5d2af" stroke-width="1.2" opacity=".62">${waves}
      <path d="M158 202h76q22 0 15-11-6-7-14 0h-33q-15 0-9-8t16-1m39 20h92m719 27h106q21 0 14-11-6-7-14 0h-36q-15 0-9-8t16-1m43 20h45M10 213h155m1042-24h166"/>
      <path d="M265 159q12-6 19 2 8-11 20-10m13 21q8-3 13 2 5-8 14-7m770 9q-9-5-17 2-6-9-15-8" stroke-width="3"/></g>
    </svg>`;
  }
  function back() {
    return '<div class="back"><span>♠</span></div>';
  }
  Object.assign(globalThis.GD,{icon,portrait,landscape,back});
})();

// AI replies are untrusted text. Produce only the few elements the review
// panel needs, with no links, embedded resources or model-provided HTML.
(() => {
  const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const inline=s=>escape(s)
    .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g,(_,a,b)=>'<strong>'+(a||b)+'</strong>')
    .replace(/`([^`\n]+)`/g,'<span class="lesson-play">$1</span>')
    .replace(/([♥♦](?:10|[2-9JQKA]))/g,'<span class="lesson-red">$1</span>');
  const cells=line=>line.replace(/^\||\|$/g,'').split('|').map(s=>s.trim());
  const cleanTitle=s=>s.replace(/^#+\s*/,'').replace(/\*\*|__/g,'').trim();

  function comparison(headers,rows){
    const titles=headers.map(inline);
    const head=titles.map(t=>'<th scope="col">'+t+'</th>').join('');
    const body=rows.map(row=>'<tr>'+row.map((cell,i)=>i===0?
      '<th scope="row">'+inline(cell)+'</th>':
      '<td><span class="lesson-key" aria-hidden="true">'+titles[i]+'</span><span>'+inline(cell)+'</span></td>'
    ).join('')+'</tr>').join('');
    return '<table class="lesson-table"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table>';
  }
  function lineHTML(line){
    const title=line.match(/^#{1,6}\s*(.+)$/);
    if(title)return '<strong class="lesson-heading">'+inline(title[1])+'</strong>';
    const point=line.replace(/^[-*+•]\s+/,'').match(/^(?:\*\*)?(建议|取舍|记牌|变招)(?:\*\*)?[\s：:]+(.+)$/);
    if(point)return '<span class="lesson-point"><b>'+point[1]+'</b><span>'+inline(point[2])+'</span></span>';
    const item=line.match(/^[-*+•]\s+(.+)/);
    return item?'<span class="lesson-bullet">'+inline(item[1])+'</span>':'<span class="lesson-line">'+inline(line)+'</span>';
  }
  function lessonHTML(raw,mode='full'){
    const lines=String(raw).replace(/\r\n?/g,'\n').split('\n')
      .map(s=>s.trim().replace(/\\([*#`|_>\-])/g,'$1').replace(/^>\s+/, ''))
      .filter(s=>s&&!/^(?:```\w*|---+|\*\*\*+|___+)$/.test(s));
    if(lines.length&&/^(?:Codex|AI|自选 API)\s*讲评$/i.test(cleanTitle(lines[0])))lines.shift();
    if(!lines.length)return '';
    const long=lines.join('').length>420||lines.length>8;
    // Report rows are buttons. Keep the excerpt free of nested controls.
    if(mode==='excerpt'&&(long||lines.some(line=>line.includes('|')))){
      const first=lines.find(l=>!l.startsWith('#')&&!l.includes('|'));
      return '<span class="lesson-copy">'+(first?lineHTML(first.slice(0,100)+(first.length>100?'…':'')):'')+
        '<span class="lesson-hint">点开看完整讲评</span></span>';
    }
    const blocks=[];
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      if(line.includes('|')&&lines[i+1]?.includes('|')){
        const header=cells(line),rule=cells(lines[i+1]);
        if(header.length>1&&rule.length===header.length&&rule.every(s=>/^:?-{2,}:?$/.test(s))){
          const rows=[];
          while(lines[i+2]?.includes('|')){
            const row=cells(lines[i+2]);
            if(row.length!==header.length)break;
            rows.push(row);i++;
          }
          i++;blocks.push(comparison(header,rows));continue;
        }
      }
      blocks.push(lineHTML(line));
    }
    if(mode==='fold'&&long){
      const start=lines[0].startsWith('#')?2:1;
      let lead=blocks.splice(0,start).join('');
      if(lines[0].length>420||lead.startsWith('<table')){
        blocks.unshift(lead);
        lead=lines[0].length>420&&!lead.startsWith('<table')?
          '<span class="lesson-preview">'+inline(Array.from(lines[0]).slice(0,90).join(''))+'…</span>':'';
      }
      if(blocks.length)return '<div class="lesson-copy">'+lead+
        '<details class="lesson-more"><summary><span>展开完整讲评</span><span>收起讲评</span></summary>'+
        blocks.join('')+'</details></div>';
      return '<div class="lesson-copy">'+lead+'</div>';
    }
    const tag=mode==='excerpt'?'span':'div';
    return '<'+tag+' class="lesson-copy">'+blocks.join('')+'</'+tag+'>';
  }
  globalThis.GD.lessonHTML=lessonHTML;
})();
