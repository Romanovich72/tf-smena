// Автор проекта и разработки: Павел Аринин, 2026.
(() => {
  const root=document.querySelector('#app'),D=window.TRAINING_DATA;
  const callMax=2*D.checklist.length;
  let shiftRoster=[],drillRoster=[];
  let activeShift=null,fallbackShiftSequence=0;
  let currentRecord=null,unsavedCalls=0;
  let page='home',mode='shift',client=null,session=null,filter='all',profileScope='personal',shiftCalls=[];
  const storage={get:key=>{try{return localStorage.getItem(key)}catch{return null}},set:(key,value)=>{try{localStorage.setItem(key,value)}catch{}},remove:key=>{try{localStorage.removeItem(key)}catch{}}};
  let pressure=storage.get('tf-noir-pressure-v1')==='true',soundOn=storage.get('tf-noir-sound-v1')!=='false';
  let timerId=null,rushLine='',trustFX='',cachedOptions=null,cachedKey='',identity=TrainingReport.identity(),drill=null,audio=null;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const plainStopPhrase=s=>String(s??'').trim().replace(/^[«“"]+/, '').replace(/[»”"]+$/, '');
  const personalize=(s,details=identity)=>String(s??'').replaceAll('Анастасия',()=>details.name||'Анастасия').replaceAll('Территория Фитнеса Южное Бутово',()=>['Территория Фитнеса',details.club?.trim()].filter(Boolean).join(' '));
  function shell(content){
    root.innerHTML=`<header class="top"><a class="brand" href="#" data-go="home">ТФ <span> / НОЧНАЯ СМЕНА</span></a><nav><button data-go="home">Тренажёр</button><button data-go="profile">Профиль</button><button id="soundToggle" class="sound-toggle" aria-pressed="${soundOn}">${soundOn?'♫ Звук: вкл':'♫ Звук: выкл'}</button></nav></header>${content}<footer>РЕЗУЛЬТАТИВНЫЙ ВХОДЯЩИЙ ЗВОНОК 2.0 <span>·</span> СТАНДАРТ ТФ <span>·</span> РАЗРАБОТКА: ПАВЕЛ АРИНИН</footer>`;
    document.onkeydown=e=>{if(!/^[1-4]$/.test(e.key)||e.altKey||e.ctrlKey||e.metaKey)return;const target=e.target,tag=target?.tagName?.toLowerCase();if(['input','textarea','select'].includes(tag)||target?.isContentEditable)return;const button=root.querySelectorAll('.choices .answer')[Number(e.key)-1];if(button){e.preventDefault();button.click()}};
    root.querySelectorAll('[data-go]').forEach(b=>b.onclick=e=>{
      e.preventDefault();
      if(page==='call' && !session.done){
        const message='Прервать текущий звонок? Прогресс этого звонка не сохранится';
        if(!confirm(message+(mode==='shift'?'. Рабочая смена останется незавершённой.':'')))return;
      }
      stopTimer();page=b.dataset.go;render();
    });
    root.querySelector('#soundToggle').onclick=e=>{soundOn=!soundOn;storage.set('tf-noir-sound-v1',String(soundOn));e.currentTarget.textContent=soundOn?'♫ Звук: вкл':'♫ Звук: выкл';e.currentTarget.setAttribute('aria-pressed',String(soundOn));if(soundOn)playSound('click')};
  }
  function render(){if(page==='home')home();else if(page==='choose')chooseScreen();else if(page==='call')call();else if(page==='result')result();else if(page==='profile')profile();else if(page==='drill')drillScreen()}
  function home(){
    shell(`<main class="hero" style="--hero:url('assets/${D.sessionStart}')"><div class="eyebrow">СИМУЛЯТОР ВХОДЯЩИХ ЗВОНКОВ · ВЕРСИЯ 2.0</div><h1>Каждый звонок<br><em>меняет смену.</em></h1><p>За смену вы принимаете звонки всех клиентов в случайном порядке.</p><div class="actions"><button class="primary" id="shift">▶ Рабочая смена · ${D.clients.length} звонка</button><button class="secondary" id="free">Свободная тренировка</button></div><div class="micro">ЧЕСТНАЯ ПЕРЕМЕШКА <i>·</i> РАСКРЫТИЕ МОТИВА <i>·</i> РАЗБОР ПО СТАНДАРТУ</div></main><section class="setup"><div class="eyebrow">ПАРАМЕТРЫ СМЕНЫ</div><div class="setup-grid"><label>Имя менеджера<input id="managerName" maxlength="60" value="${esc(identity.name)}" placeholder="Например, Анна"></label><label>Клуб<input id="managerClub" maxlength="80" value="${esc(identity.club)}" placeholder="Например, Южное Бутово"></label><label class="pressure-toggle"><input id="pressureMode" type="checkbox" ${pressure?'checked':''}><span><b>Под давлением</b><small>33 секунды на ответ · таймер можно выключить</small></span><i class="switch"></i></label></div><p id="shiftIdentityError" class="setup-error" role="alert"></p></section><section class="roster"><div class="eyebrow">ПСИХОТИПЫ СИМУЛЯТОРА</div><div class="cards">${D.clients.map(c=>`<article class="client" style="--pic:url('assets/${c.image}')"><b>${esc(c.name)}</b><span>${esc(c.persona)}</span></article>`).join('')}</div></section>`);
    const nameField=root.querySelector('#managerName'),clubField=root.querySelector('#managerClub');
    const fields=[nameField,clubField],error=root.querySelector('#shiftIdentityError');
    const readIdentity=()=>({name:nameField.value.trim(),club:clubField.value.trim()});
    for(const field of fields)field.oninput=()=>{
      identity=readIdentity();
      TrainingReport.saveIdentity(identity);
      error.textContent='';
      for(const input of fields){
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
      }
    };
    root.querySelector('#pressureMode').onchange=e=>{pressure=e.target.checked;storage.set('tf-noir-pressure-v1',String(pressure))};
    root.querySelector('#shift').onclick=()=>{
      const details=readIdentity();
      const missing=fields.filter(field=>!field.value.trim());
      if(missing.length){
        error.textContent='Для старта рабочей смены укажите имя менеджера и клуб.';
        for(const field of missing){
          field.setAttribute('aria-invalid','true');
          field.setAttribute('aria-describedby',error.id);
        }
        missing[0].focus();
        return;
      }
      identity=details;
      TrainingReport.saveIdentity(identity);
      mode='shift';begin(0);
    };
    root.querySelector('#free').onclick=()=>{mode='practice';page='choose';chooseScreen()};
  }
  function chooseScreen(){shell(`<main class="panel"><div class="eyebrow">СВОБОДНАЯ ТРЕНИРОВКА</div><h1>Выберите клиента</h1><div class="cards">${D.clients.map(c=>`<button class="client pick" data-client="${c.id}" style="--pic:url('assets/${c.image}')"><b>${esc(c.name)}</b><span>${esc(c.persona)}</span></button>`).join('')}</div><p>Тренировка сохраняется отдельно от официальной статистики смен.</p></main>`);root.querySelectorAll('[data-client]').forEach(b=>b.onclick=()=>{mode='practice';beginClient(D.clients.find(c=>c.id===b.dataset.client))})}
  function begin(i){
    if(i===0){
      shiftCalls=[];
      unsavedCalls=0;
      shiftRoster=TrainingEngine.mix(D.clients);
      const id=globalThis.crypto?.randomUUID?.() ?? `shift-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${++fallbackShiftSequence}`;
      activeShift={id,identity:{...identity}};
    }
    if(i>=shiftRoster.length){page='result';render();return}
    beginClient(shiftRoster[i],i);
  }
  function beginClient(c,index=0,contextIndex=null){
    stopTimer();
    currentRecord=null;
    if(mode!=='shift')unsavedCalls=0;
    client=c;
    session=TrainingEngine.start(c,mode,contextIndex);
    session.identity=mode==='shift'?activeShift.identity:{...identity};
    session.shiftIndex=index;
    session.contextIndex=c.starts.indexOf(session.context);
    cachedOptions=null;cachedKey='';rushLine='';trustFX='';page='call';render();
  }
  function call(){
    const key=`${client.id}:${session.step}`;if(!cachedOptions||cachedKey!==key){cachedOptions=TrainingEngine.options(session);cachedKey=key}const opt=cachedOptions;if(!opt){finish();return}
    const currentCall=session;
    const inShift=mode==='shift',at=session.shiftIndex??0;
    const last=session.answers.at(-1),line=last?.reply||session.context.prompt,fx=trustFX;trustFX='';
    const notes = ['ОПЫТ', 'ЗАДАЧА', 'ФОРМАТ'].flatMap((label, index) => {
      if (!session.revealedClueIds.includes(['C3','C4','C5'][index])) return [];
      return [`<div class="clue"><span>${label}</span><p>${esc((session.context.dossier ?? client.dossier)[index])}</p></div>`];
    });
    shell(`<main class="call${inShift?' shift-call':''}" style="--portrait:url('assets/${esc(client.image)}')"><div class="calltop"><span class="eyebrow">${mode==='shift'?`РАБОЧАЯ СМЕНА · ЗВОНОК ${at+1} ИЗ ${shiftRoster.length}`:'ТРЕНИРОВКА · СВОБОДНЫЙ РЕЖИМ'}</span></div>${inShift?'':`<div class="trust ${fx}"><span>ДОВЕРИЕ КЛИЕНТА</span><div><i style="width:${session.trust}%"></i></div><b>${session.trust}</b></div>`}<section class="dialog"><div class="avatar"></div><div><div class="eyebrow">${esc(client.name.toUpperCase())}</div><p class="customer">${esc(line)}</p></div></section><aside class="dossier"><div class="dossier-head">ЗАМЕТКИ ПО ЗВОНКУ</div>${notes.length ? notes.join('') : '<p>Фиксируйте важные детали по ходу разговора — они появятся здесь</p>'}</aside>${pressure?`<div class="clockline"><span>⏱ <b id="timer">33</b> сек.</span><span>На ответ</span></div>`:''}${rushLine?`<div class="rush">${esc(rushLine)}</div>`:''}<section class="choices">${opt.answers.map((a,index)=>`<button class="answer"><span class="answer-key" aria-hidden="true">${index+1}</span><span class="answer-text">${esc(personalize(a.text,session.identity))}</span></button>`).join('')}</section><div class="callbottom">${inShift?'РАБОЧАЯ СМЕНА · ОЦЕНКА ПОСЛЕ ЗАВЕРШЕНИЯ':'ВХОДЯЩИЙ ЗВОНОК · ВЫБОР ОТВЕТА ВЛИЯЕТ НА ДОВЕРИЕ'}</div></main>`);
    root.querySelectorAll('.choices .answer').forEach((button,index)=>button.onclick=()=>{
      if(page!=='call'||session!==currentCall||session.done)return;
      const answer=opt.answers[index];
      if(!answer)return;
      stopTimer();
      const before=session.trust;
      session=TrainingEngine.choose(session,{...answer,...(opt.criterion==='C8'&&!answer.events.includes('C8')?{standardExample:opt.answers.find(a=>a.events.includes('C8'))?.text}:{}),criterion:opt.criterion,stopword:D.findStopPhrase(answer,opt.criterion)});
      if(!inShift)trustFX=session.trust>before?'trust-up':session.trust<before?'trust-down':'';
      rushLine='';
      if(session.done){finish();return}
      playSound('click');
      render();
    });
    if(pressure)startTimer();
  }
  function stopTimer(){
    clearInterval(timerId);
    timerId=null;
  }
  function startTimer(){
    stopTimer();
    let seconds=33;
    const timer=root.querySelector('#timer');
    const currentCall=session;
    const id=setInterval(()=>{
      if(timerId!==id||page!=='call'||session!==currentCall||session.done)return;
      timer.textContent=String(--seconds);
      if(seconds>0)return;
      stopTimer();
      session=TrainingEngine.timeout(session);
      if(mode!=='shift')trustFX='trust-down';
      if(session.done){finish();return}
      playSound('timeout');
      rushLine='У меня мало времени. Давайте быстрее, пожалуйста.';
      call();
    },1000);
    timerId=id;
  }
  function finish(){
    if(page!=='call'||!session.done)return;
    stopTimer();
    const res=TrainingEngine.result(session);
    playSound(res.outcome==='hangup'?'hangup':res.outcome==='iron'?'success':'click');
    const record={type:mode,clientId:client.id,clientName:client.name,date:new Date().toISOString(),result:res,outcome:res.outcome,trust:session.trust,earlyPriceLeak:session.earlyPriceLeak,answers:session.answers,contextIndex:session.contextIndex,contextPrompt:session.context.prompt};
    record.identity=session.identity;
    if(res.scores.C1===0)record.nameKnown=session.nameKnown;
    if(mode==='shift'){
      record.shiftId=activeShift.id;
      record.shiftCallIndex=session.shiftIndex+1;
      record.shiftSize=shiftRoster.length;
    }
    if(session.timeouts?.length)record.timeouts=session.timeouts;
    currentRecord=record;
    if(!TrainingReport.save(record))unsavedCalls++;
    if(mode==='shift'){
      shiftCalls.push(record);
      if(session.shiftIndex<shiftRoster.length-1){begin(session.shiftIndex+1);return}
    }
    page='result';
    render();
  }
  function outcomeLabel(o){return ({iron:'Железная запись',cold:'Визит согласован',think:'Ушёл думать / в мессенджер',hangup:'Слив · клиент бросил трубку'})[o]||'Звонок завершён'}
  function review(record,isFullShift=false){
    const missed=D.checklist.filter(c=>record.result.scores[c.id]===0);
    const timing=TrainingReport.timeoutSummary(record);
    const note=timing?`<p class="note">${isFullShift?`<b>${esc(record.clientName)}</b> · `:''}${esc(timing)}</p>`:'';
    if(!missed.length)return note;
    const answers=Array.isArray(record.answers)?record.answers:[];
    const f=TrainingReport.feedback(record);
    const cards=missed.filter(c=>!f.unreached.includes(c.id)).map(c=>{
      const reason=f.notes.find(n=>n.id===c.id)?.text;
      const c1=c.id==='C1'?TrainingReport.c1Feedback(record):null;
      const picked=c1?.greetingCompleted?answers[0]
        :answers.find(a=>a?.criterion===c.id||(typeof a?.id==='string'&&a.id.includes(`-${c.id}-`)));
      if(!picked&&reason)return `<article class="review-card"><h3>${c.id} · ${esc(c.title)} <small>0/2</small></h3><p>${esc(reason)}</p>${c1?`<p>${esc(c1.explanation)}</p>`:''}</article>`;
      const label=c1?.greetingCompleted?'Приветствие в звонке:':'Что ты выбрал:';
      const pickedText=picked?.text?esc(personalize(picked.text,record.identity||{}))
        :c1?'Выбранная реплика недоступна.':'Этап не достигнут — звонок завершился до этого шага.';
      const paymentExample=c.id==='C8' && picked?.standardExample;
      const quote=String(paymentExample||c.quote||'').trim().replace(/^[«“”"]/, '').replace(/[»“”"]+[.!?…]*$/, '');
      const example=`<p><b>Эталон из методички:</b> <span class="review-quote">«${esc(quote)}»</span></p>`;
      const explanation=c1
        ? `<p><b>Причина незачёта:</b> ${esc(c1.explanation)}</p>${c1.advice?`<p><b>Что улучшить:</b> ${esc(c1.advice)}</p>`:''}${c1.greetingCompleted===false?example:''}`
        : `<p><b>Почему это ошибка:</b> ${esc(reason||c.rule)}</p>${example}`;
      return `<article class="review-card"><h3>${c.id} · ${esc(c.title)} <small>0/2</small></h3><p><b>${label}</b> ${pickedText}</p>${picked?.stopword?`<div class="stopword-feedback"><b>СТОП-ФРАЗА</b> · «${esc(picked.stopword.phrase)}»<p>Замена по стандарту: <q>${esc(paymentExample||picked.stopword.quote)}</q></p></div>`:''}${explanation}</article>`;
    }).join('');
    return note+`<details class="miss-review"><summary>${isFullShift?`${esc(record.clientName)} · `:''}${missed.length} критериев без баллов — раскрыть разбор</summary>${cards}${f.price?`<p class="price-warning">${esc(f.price)}</p>`:''}${f.skipped?`<p>${esc(f.skipped)}</p>`:''}</details>`;
  }
  function transcript(record,isFullShift=false){
    const stageFrom=id=>typeof id==='string'?id.match(/(?:^|-)(C(?:10|[1-9]))(?:-|$)/)?.[1]:undefined;
    const answers=Array.isArray(record.answers)?record.answers.filter(answer=>answer&&(answer.text||answer.reply)):[];
    const timeouts=Array.isArray(record.timeouts)?record.timeouts.filter(Boolean):[];
    const timeoutByStage=new Map();
    for(const event of timeouts){
      const stage=event.criterion||'Этап неизвестен';
      if(!timeoutByStage.has(stage))timeoutByStage.set(stage,[]);
      timeoutByStage.get(stage).push(event);
    }
    const timeoutLine=(stage,event)=>{
      const change=Number.isFinite(event.trustBefore)&&Number.isFinite(event.trustAfter)
        ? ` · Доверие: ${event.trustBefore} → ${event.trustAfter}`:'';
      return `<p class="transcript-timeout"><b>${esc(stage)} · Тайм-аут</b>${change}</p>`;
    };
    const turns=answers.map(answer=>{
      const stage=answer.criterion||stageFrom(answer.id)||'Этап неизвестен';
      const elapsed=(timeoutByStage.get(stage)||[]).map(event=>timeoutLine(stage,event)).join('');
      timeoutByStage.delete(stage);
      const standard=answer.events?.includes(stage);
      const status=`<span class="transcript-status ${standard?'standard':'error'}">${standard?'Стандарт':'Ошибка'}</span>`;
      const price=answer.earlyLeakTriggered?'<span class="transcript-status error">Ценовое нарушение</span>':'';
      const manager=answer.text?`<p><b>Менеджер:</b> ${esc(personalize(answer.text,record.identity||{}))}</p>`:'';
      const guest=answer.reply?`<p class="transcript-guest"><b>Клиент:</b> ${esc(answer.reply)}</p>`:'';
      return `${elapsed}<div class="transcript-turn"><div class="transcript-meta"><b>${esc(stage)}</b>${status}${price}</div>${manager}${guest}</div>`;
    });
    const remaining=[...timeoutByStage].flatMap(([stage,events])=>events.map(event=>timeoutLine(stage,event)));
    const summary=isFullShift?`${esc(record.clientName)} · стенограмма звонка`:'Стенограмма звонка — раскрыть диалог';
    const opening=record.contextPrompt?`<p class="transcript-opening transcript-guest"><b>Клиент:</b> ${esc(record.contextPrompt)}</p>`:'';
    const dialogue=opening+turns.join('')+remaining.join('')||'<p class="transcript-opening">Стенограмма недоступна для этой записи</p>';
    const trust=Number.isFinite(record.trust)?`${record.trust}/100`:'—';
    return `<details class="transcript"><summary>${summary}</summary>${dialogue}<p class="transcript-final">Итог: ${outcomeLabel(record.outcome)} · Доверие: ${trust}</p></details>`;
  }
  function replay(record){
    mode='practice';
    const replayClient=D.clients.find(c=>c.id===record.clientId)||client;
    beginClient(replayClient,0,record.contextIndex);
  }
  async function copyReport(text,button){
    if(button.disabled)return;
    button.disabled=true;
    button.textContent='Скопировать отчёт для РОПа';
    let copied=false;
    try{
      if(typeof navigator.clipboard?.writeText==='function'){
        await navigator.clipboard.writeText(text);
        copied=true;
      }
    }catch{}
    if(button!==root.querySelector('#copy'))return;
    if(!copied&&typeof document.execCommand==='function'){
      let field;
      try{
        field=document.createElement('textarea');
        field.value=text;
        field.readOnly=true;
        field.style.cssText='position:fixed;left:-9999px';
        document.body.append(field);
        field.select();
        copied=document.execCommand('copy')===true;
      }catch{}finally{field?.remove()}
    }
    button.disabled=false;
    button.textContent=copied?'Отчёт скопирован ✓':'Скопировать отчёт для РОПа';
    const manual=root.querySelector('#manualReport');
    manual.hidden=copied;
    manual.innerHTML=copied?'':'<p class="note" id="manualCopyHint">Автоматическое копирование недоступно. Выделите текст отчёта и скопируйте его вручную.</p><textarea id="reportText" rows="8" readonly aria-label="Текст отчёта" aria-describedby="manualCopyHint" style="width:100%;box-sizing:border-box"></textarea>';
    if(!copied){
      const field=root.querySelector('#reportText');
      field.value=text;
      field.focus();
      field.select();
    }
  }
  function result(){
    const record=currentRecord,last=record.result,isFullShift=record.type==='shift'&&shiftCalls.length===shiftRoster.length;
    const res=isFullShift?{total:shiftCalls.reduce((n,c)=>n+c.result.total,0),scores:Object.fromEntries(D.checklist.map(c=>[c.id,Math.round(shiftCalls.reduce((n,x)=>n+x.result.scores[c.id],0)/shiftRoster.length)])),earlyPriceLeak:shiftCalls.some(c=>c.earlyPriceLeak),passed:shiftCalls.every(c=>c.result.passed),outcome:shiftCalls.every(c=>c.result.passed)?'iron':shiftCalls.some(c=>c.outcome==='hangup')?'hangup':'think'}:last;
    const max=isFullShift?callMax*shiftRoster.length:callMax;
    const detail=isFullShift?`<div class="criteria">${shiftCalls.map(c=>`<section class="shift-call-detail"><div class="criterion ${c.result.passed?'ok':'miss'}"><b>${esc(c.clientName)}</b><span>${outcomeLabel(c.outcome)}</span><strong>${c.result.total}/${callMax}</strong></div>${review(c,true)}${transcript(c,true)}</section>`).join('')}</div>`:`<div class="criteria">${D.checklist.map(c=>`<div class="criterion ${res.scores[c.id]===2?'ok':'miss'}"><b>${c.id}</b><span>${esc(c.title)}</span><strong>${res.scores[c.id]}/2</strong></div>`).join('')}</div>${review(record)}${transcript(record)}`;
    const reportIdentity=shiftCalls[0]?.identity||{};
    const saveWarning=unsavedCalls===0?'':isFullShift
      ? `Результат смены сформирован. Не удалось сохранить в историю ${unsavedCalls} из ${shiftCalls.length} звонков. Скопируйте отчёт для руководителя.`
      : 'Результат не удалось сохранить в историю браузера. Вы можете скопировать отчёт и передать его руководителю.';
    shell(`<main class="result ${isFullShift?'noir-card':''}" style="--hero:url('assets/${D.manager}')"><div class="eyebrow">${isFullShift?'НУАР-КАРТОЧКА СМЕНЫ':mode==='shift'?'РАЗБОР СМЕНЫ':'РАЗБОР ТРЕНИРОВКИ'}</div><h1>${res.total}<small> / ${max}</small></h1><div class="outcome ${res.passed?'good':'bad'}">${isFullShift?'Результат рабочей смены':outcomeLabel(res.outcome)} · ${res.passed?'УСПЕШНО':'НЕ ЗАСЧИТАНО'}</div><p>${res.earlyPriceLeak?'Нарушение правил подачи цены или презентации снизило доверие и помешало засчитать запись.' : isFullShift?`Каждый звонок оценён отдельно по порогу 16/${callMax} и обязательным этапам.`:res.passed?'Обязательные этапы закрыты, звонок соответствует порогу.':`Для успешной записи нужно 16/${callMax} и по 2 балла в C4, C9 и C10.`}</p>${!isFullShift?`<p class="note">${esc(record.clientName)}</p>`:''}${saveWarning?`<p class="note" role="status">${esc(saveWarning)}</p>`:''}${detail}<div class="actions"><button class="primary" id="copy">Скопировать отчёт для РОПа</button><button class="secondary" id="replay">${isFullShift?'Переиграть последний звонок':'Переиграть этот звонок'}</button><button class="secondary" id="again">${mode==='shift'?'Новая смена':'Ещё тренировка'}</button><button class="secondary" id="profile">Профиль прогресса</button></div><div id="manualReport" hidden></div></main>`);
    const copyButton=root.querySelector('#copy');
    const status=r=>{
      const misses=D.checklist.filter(c=>r.result.scores[c.id]===0&&r.answers?.some(a=>a?.criterion===c.id||a?.id?.includes(`-${c.id}-`))).map(c=>c.id);
      const mandatoryMisses=['C4','C9','C10'].filter(id=>r.result.scores[id]!==2);
      return `${misses.length?`провалы (0/2): ${misses.join(', ')}`:r.result.total===callMax?'без провалов':'нет зафиксированных ошибочных ответов'} · ${mandatoryMisses.length?`обязательные этапы не закрыты: ${mandatoryMisses.join(', ')}`:'обязательные этапы C4, C9, C10 закрыты'} · ранняя утечка цены: ${r.earlyPriceLeak||r.result.earlyPriceLeak?'да':'нет'}`;
    };
    const attribution='Симулятор «Ночная смена» · Автор: Павел Аринин';
    const report=isFullShift?[
      'ТФ — ОТЧЁТ ПО СМЕНЕ',
      `Менеджер: ${reportIdentity.name||'не указан'} · Клуб: ${reportIdentity.club||'не указан'}`,
      `Итого: ${res.total}/${max} · ${res.passed?'смена зачтена':'смена не зачтена'}`,
      '',
      ...shiftCalls.flatMap((call,index)=>{
        const {scores,total,passed}=call.result;
        const timing=TrainingReport.timeoutSummary(call);
        const c1=TrainingReport.c1Feedback(call);
        const f=TrainingReport.feedback(call);
        const mandatoryMisses=D.checklist.filter(({id})=>['C4','C9','C10'].includes(id)&&scores[id]!==2)
          .map(({id,title})=>`${id} (${title})`);
        const lines=[
          `${index+1}. ${call.clientName} — ${total}/${callMax} (${passed?'зачтено':'не зачтено'})`,
          [`${outcomeLabel(call.outcome)} · Доверие ${call.trust}/100`,
            mandatoryMisses.length?`Не закрыты обяз.: ${mandatoryMisses.join(', ')}`:'',timing].filter(Boolean).join(' · ')
        ];
        const answers=call.answers||[];
        const turns=answers.map(picked=>({id:picked.criterion||picked.id?.match(/-(C\d+)-/)?.[1],picked}));
        const terminal=call.timeouts?.at(-1);
        if(call.outcome==='hangup'&&terminal?.trustAfter<=15&&!turns.some(turn=>turn.id===terminal.criterion)){
          turns.push({id:terminal.criterion});
        }
        for(const {id,picked} of turns){
          if(scores[id]!==0||f.unreached.includes(id))continue;
          const text=id==='C1'&&c1?.greetingCompleted?answers[0]?.text:picked?.text;
          const title=D.checklist.find(criterion=>criterion.id===id).title;
          if(text)lines.push(`- ${id} · ${title}: «${personalize(text,call.identity||{})}»`);
          else if(!picked)lines.push(`- ${id} · ${title}: ответ не выбран (тайм-аут)`);
          else continue;
          const explanation=id==='C1'?c1?.explanation:f.notes.find(note=>note.id===id)?.text;
          if(explanation)lines.push(`  ↳ ${explanation}`);
        }
        if(call.earlyPriceLeak||call.result.earlyPriceLeak){
          lines.push(`⚠ ${f.price||'Нарушение правил подачи цены (незачёт).'}`);
        }
        if(f.unreached.length)lines.push(`Не пройдено этапов: ${f.unreached.length}.`);
        return [...lines,''];
      })
    ]:[TrainingReport.text(record),status(record)];
    if(unsavedCalls)report.push(isFullShift
      ? `Не сохранено в истории браузера: ${unsavedCalls} из ${shiftCalls.length} звонков.`
      : 'Результат не сохранён в истории браузера.');
    const reportText=[...report,attribution].join('\n');
    copyButton.onclick=()=>copyReport(reportText,copyButton);
    root.querySelector('#replay').onclick=()=>replay(record);
    root.querySelector('#again').onclick=()=>{mode=mode==='shift'?'shift':'practice';if(mode==='shift')begin(0);else{page='choose';chooseScreen()}};root.querySelector('#profile').onclick=()=>{page='profile';render()};
  }
  function profile(){
    const personal=profileScope==='personal';
    const hasIdentity=Boolean(identity.name.trim()&&identity.club.trim());
    const rows=TrainingReport.records(profileScope,identity);
    const stats=TrainingReport.profile(filter,rows),history=TrainingReport.summarizeHistory(rows);
    const average=TrainingReport.averageScore(rows.filter(record=>filter==='all'||record.type===filter));
    const weakest=stats.filter(s=>s.total>0).sort((a,b)=>a.rate-b.rate||a.id.localeCompare(b.id))[0];
    const weak=weakest?.id||D.checklist[0].id;
    const showClear=!personal||rows.length>0;
    const scopeNote=personal
      ? hasIdentity?`Менеджер: ${identity.name.trim()} · Клуб: ${identity.club.trim()}`
        :'Укажите имя менеджера и клуб на главном экране, чтобы видеть персональную статистику.'
      :'Статистика собрана по сохранённым попыткам в этом браузере.';
    shell(`<main class="panel"><div class="eyebrow">СТАТИСТИКА ТРЕНАЖЁРА</div><h1>Сильные стороны<br><em>и точки роста.</em></h1><div class="tabs" aria-label="Область статистики"><button data-scope="personal" class="${personal?'selected':''}" aria-pressed="${personal}">Текущий менеджер</button><button data-scope="all" class="${personal?'':'selected'}" aria-pressed="${!personal}">Весь браузер</button></div><p class="note profile-scope">${esc(scopeNote)}</p><div class="tabs"><button data-filter="all" class="${filter==='all'?'selected':''}">Всё время</button><button data-filter="shift" class="${filter==='shift'?'selected':''}">Смены</button><button data-filter="practice" class="${filter==='practice'?'selected':''}">Тренировки</button></div><div class="stats"><div><b>${history.completedShifts}</b><span>ЗАВЕРШЁННЫЕ СМЕНЫ</span></div><div><b>${history.practices}</b><span>ТРЕНИРОВКИ</span></div><div><b>${rows.length}</b><span>ВСЕГО ПОПЫТОК</span></div><div><b>${average===null?'—':`${average}/${callMax}`}</b><span>СРЕДНИЙ БАЛЛ</span></div></div><button class="primary drill-start" id="weakDrill" data-criterion="${weak}">✦ ${weakest?'Прокачать слабое место':'Начать отработку'} · ${weak}</button><p class="note">Или выберите любой критерий для короткой отработки:</p><div class="profilelist">${stats.map(s=>`<div class="profile-row"><button class="criterion-link" data-drill="${s.id}">${s.id} · ${esc(s.title)}</button><div><i style="width:${s.rate}%"></i></div><b>${s.total?s.rate+'%':'—'}</b></div>`).join('')}</div><p class="note">${personal?'По текущему менеджеру.':'По всему браузеру.'} Звонки рабочих смен — ${history.shiftCalls}. Зачтённые смены — ${history.passedShifts}. Незавершённые смены — ${history.incompleteShifts}.${!personal&&history.legacyShiftCalls?` Старые звонки без привязки к смене — ${history.legacyShiftCalls}. Они учитываются в статистике навыков.`: ''} Отработки слабых мест не сохраняются в статистику.</p>${showClear?`<button class="secondary" id="clear">${personal?'Очистить мою историю':'Очистить историю браузера'}</button><p id="historyError" class="note" role="alert"></p>`:''}</main>`);
    root.querySelectorAll('[data-scope]').forEach(button=>button.onclick=()=>{profileScope=button.dataset.scope;render()});
    root.querySelectorAll('[data-filter]').forEach(button=>button.onclick=()=>{filter=button.dataset.filter;render()});
    root.querySelectorAll('[data-drill]').forEach(button=>button.onclick=()=>startDrill(button.dataset.drill));
    root.querySelector('#weakDrill').onclick=()=>startDrill(weak);
    if(showClear)root.querySelector('#clear').onclick=()=>{
      const message=personal?`Удалить только записи менеджера «${identity.name.trim()}» в клубе «${identity.club.trim()}»?`
        :'Удалить историю всех сотрудников в этом браузере?';
      if(!confirm(message))return;
      if(TrainingReport.clearHistory(profileScope,identity))render();
      else root.querySelector('#historyError').textContent='Не удалось очистить историю браузера.';
    };
  }
  function startDrill(criterionId){
    drillRoster=TrainingEngine.mix(D.clients).slice(0,3);
    drill={criterionId,correct:0,round:0,answer:null,client:null,options:null,context:null};
    loadDrillRound();
    page='drill';
    render();
  }
  function loadDrillRound(){
    const client=drillRoster[drill.round];
    let call=TrainingEngine.start(client,'practice');
    let stage=TrainingEngine.options(call);
    while(stage.criterion!==drill.criterionId){
      call=TrainingEngine.choose(call,stage.answers.find(answer=>answer.events.includes(stage.criterion)));
      stage=TrainingEngine.options(call);
    }
    drill.client=client;
    drill.context=call.context;
    drill.prompt=call.lastClientReply || call.context.prompt;
    drill.options=stage.answers;
    drill.answer=null;
  }
  function drillScreen(){
    if(drill.round>=3){shell(`<main class="panel drill-result"><div class="eyebrow">MICRO-DRILL · ЗАВЕРШЕНО</div><h1>${drill.correct} из 3<br><em>${drill.correct===3?'Все ответы по стандарту.':drill.correct?'Часть ответов по стандарту.':'Стоит повторить этап.'}</em></h1><p>Вы отработали ${drill.criterionId} на трёх архетипах. Результаты не добавлены в статистику смен.</p><button class="primary" id="toProfile">Вернуться в профиль</button></main>`);root.querySelector('#toProfile').onclick=()=>{page='profile';render()};return}
    const c=drill.client,criterion=D.checklist.find(x=>x.id===drill.criterionId),picked=drill.answer;
    const example=drill.options.find(answer=>answer.events.includes(criterion.id))?.text ?? criterion.quote;
    shell(`<main class="drill-view" style="--portrait:url('assets/${c.image}')"><div class="eyebrow">ОТРАБОТКА СЛАБОГО МЕСТА · РАУНД ${drill.round+1} ИЗ 3</div>${picked?`<h1>${esc(criterion.title)}</h1>`:''}<section class="dialog drill-dialog"><div class="avatar"></div><div><div class="eyebrow">${esc(c.name.toUpperCase())}</div><p class="customer">${esc(picked?picked.reply:drill.prompt)}</p><p class="context">${picked?`Ответ клиента на: «${esc(personalize(picked.text))}»`:''}</p></div></section>${picked?`<section class="drill-feedback ${picked.events.includes(drill.criterionId)?'correct':'incorrect'}"><b>${picked.events.includes(drill.criterionId)?'СТАНДАРТ СОБЛЮДЁН':'РАЗБЕРЁМ ОШИБКУ'}</b>${picked.events.includes(drill.criterionId)?'':`<p><strong>Почему это ошибка:</strong> ${esc(criterion.id==='C6'?TrainingReport.c6Reason(picked):criterion.rule)}</p><p><strong>Эталон:</strong> <q>${esc(personalize(example))}</q></p>`}<button class="primary" id="nextDrill">${drill.round===2?'Завершить отработку':'Дальше'}</button></section>`:`<section class="choices">${drill.options.map((a,index)=>`<button class="answer"><span class="answer-key" aria-hidden="true">${index+1}</span><span class="answer-text">${esc(personalize(a.text))}</span></button>`).join('')}</section>`}</main>`);
    if(picked)root.querySelector('#nextDrill').onclick=()=>{if(picked.events.includes(drill.criterionId))drill.correct++;drill.round++;if(drill.round<3)loadDrillRound();page='drill';render()};else root.querySelectorAll('.choices .answer').forEach((b,index)=>b.onclick=()=>{drill.answer=drill.options[index];playSound(drill.answer.events.includes(drill.criterionId)?'correct':'error');render()});
  }
  function playSound(kind){if(!soundOn)return;try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;audio=audio||new C();if(audio.state==='suspended')audio.resume();const now=audio.currentTime;const tones=kind==='success'?[[523,.24],[659,.3],[784,.36]]:kind==='hangup'?[[440,.13],[330,.18],[220,.24]]:kind==='correct'?[[740,.07],[980,.08]]:kind==='click'?[[880,.045]]:[[175,.13]];tones.forEach(([hz,dur],i)=>{const o=audio.createOscillator(),g=audio.createGain();o.type=(kind==='error'||kind==='timeout')?'triangle':'sine';o.frequency.setValueAtTime(hz,now+i*.09);g.gain.setValueAtTime(.0001,now+i*.09);g.gain.exponentialRampToValueAtTime(.12,now+i*.09+.012);g.gain.exponentialRampToValueAtTime(.0001,now+i*.09+dur);o.connect(g);g.connect(audio.destination);o.start(now+i*.09);o.stop(now+i*.09+dur+.01)})}catch{}}
  if(page==='choose')chooseScreen();else render();
})();
