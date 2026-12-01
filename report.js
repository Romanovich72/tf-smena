window.TrainingReport = (() => {
  const key='tf-noir-training-v1';
  const identityKey='tf-noir-identity-v1';
  function readHistory(){
    const stored=localStorage.getItem(key);
    if(stored===null)return [];
    const records=JSON.parse(stored);
    if(!Array.isArray(records))throw new TypeError('История звонков должна быть массивом');
    return records;
  }
  function read(){
    try{return readHistory().filter(record=>record&&record.type&&record.result)}catch{return []}
  }
  function save(record){
    try{
      const records=readHistory();
      records.push(record);
      localStorage.setItem(key,JSON.stringify(records));
      return true;
    }catch{return false}
  }
  function identity(){try{const x=JSON.parse(localStorage.getItem(identityKey)||'{}');return {name:String(x.name||''),club:String(x.club||'')}}catch{return {name:'',club:''}}}
  function saveIdentity(x){try{localStorage.setItem(identityKey,JSON.stringify({name:String(x.name||''),club:String(x.club||'')}));return true}catch{return false}}
  function summarizeHistory(rows){
    const summary={completedShifts:0,passedShifts:0,incompleteShifts:0,shiftCalls:0,legacyShiftCalls:0,practices:0};
    const shifts=new Map();
    for(const record of rows){
      if(record.type==='practice')summary.practices++;
      if(record.type!=='shift')continue;
      summary.shiftCalls++;
      if(!record.shiftId){
        summary.legacyShiftCalls++;
        continue;
      }
      if(!shifts.has(record.shiftId))shifts.set(record.shiftId,[]);
      shifts.get(record.shiftId).push(record);
    }
    for(const calls of shifts.values()){
      const size=calls[0].shiftSize;
      const complete=Number.isInteger(size)&&size>0&&
        calls.every(({shiftSize,shiftCallIndex})=>shiftSize===size&&Number.isInteger(shiftCallIndex)&&shiftCallIndex>=1&&shiftCallIndex<=size)&&
        new Set(calls.map(call=>call.shiftCallIndex)).size===size;
      if(complete){
        summary.completedShifts++;
        if(calls.every(call=>call.result.passed))summary.passedShifts++;
      }else summary.incompleteShifts++;
    }
    return summary;
  }

  function normalizeIdentity(details){
    const normalize=value=>String(value??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
    return {name:normalize(details?.name),club:normalize(details?.club)};
  }
  function matchesIdentity(record,person){
    const owner=normalizeIdentity(record?.identity);
    return Boolean(person.name&&person.club&&owner.name===person.name&&owner.club===person.club);
  }
  function records(scope='all',details=identity()){
    const rows=read();
    if(scope==='all')return rows;
    const person=normalizeIdentity(details);
    return rows.filter(record=>matchesIdentity(record,person));
  }
  function averageScore(rows){
    const scores=rows.map(record=>record.result?.total).filter(Number.isFinite);
    return scores.length?Math.round(10*scores.reduce((sum,score)=>sum+score,0)/scores.length)/10:null;
  }
  function clearHistory(scope,details=identity()){
    try{
      const history=readHistory();
      if(scope==='all'){
        localStorage.removeItem(key);
        return true;
      }
      const person=normalizeIdentity(details);
      if(scope!=='personal'||!person.name||!person.club)return false;
      const remaining=history.filter(record=>!matchesIdentity(record,person));
      if(remaining.length!==history.length)localStorage.setItem(key,JSON.stringify(remaining));
      return true;
    }catch{return false}
  }
  function profile(type='all',records=read()){
    const rows=records.filter(record=>(type==='all'||record.type===type)&&record.result?.scores)
      .map(record=>({
        scores:record.result.scores,
        unreached:record.outcome==='hangup'?feedback(record).unreached:[]
      }));
    return window.TRAINING_DATA.checklist.map(criterion=>{
      const attempts=rows.filter(({scores,unreached})=>
        (scores[criterion.id]===0||scores[criterion.id]===2)&&!unreached.includes(criterion.id));
      const done=attempts.filter(({scores})=>scores[criterion.id]===2).length;
      const total=attempts.length;
      return {...criterion,done,total,rate:total?Math.round(done/total*100):0};
    });
  }
  function timeoutSummary(record){
    if(!record.timeouts?.length)return '';
    const stages=[...new Set(record.timeouts.map(event=>event.criterion))].join(', ');
    return `Истечения времени: ${record.timeouts.length}. Этапы: ${stages}.`;
  }
  function c1Feedback(record){
    if(record.result.scores.C1!==0)return null;
    const unavailable='Подробная причина незачёта C1 недоступна: в записи не хватает данных.';
    const answers=Array.isArray(record.answers)?record.answers:[];
    const first=answers[0];
    const greetingCompleted=Array.isArray(first?.events)&&first.events.includes('C1');
    // These IDs identify the fixed greeting variants, independently of their shuffled positions.
    const variant=typeof first?.id==='string'?first.id.match(/^(?:analyst|driver|woman|novice)-C1-([0-3])$/u)?.[1]:undefined;
    if(!Array.isArray(first?.events)||!(greetingCompleted||first.criterion==='C1'||variant)){
      const timedOut=answers.length===0&&Array.isArray(record.timeouts)&&record.timeouts.some(event=>event?.criterion==='C1');
      return {explanation:timedOut?'Звонок завершился до первой реплики менеджера.':unavailable};
    }

    const hasNameSnapshot=typeof record.nameKnown==='boolean';
    const askedName=typeof first.asksGuestName==='boolean'?first.asksGuestName
      :hasNameSnapshot&&variant?variant==='0'||variant==='2':undefined;
    const namedTurns=answers.filter(answer=>answer?.addressedGuestByName===true).length;
    const nameKnown=hasNameSnapshot?record.nameKnown:namedTurns>0?true:undefined;
    const countKnown=answers.every(answer=>typeof answer?.addressedGuestByName==='boolean');
    const greetingIssue=hasNameSnapshot&&{
      '1':'менеджер не назвал клуб и не представился',
      '2':'менеджер не представился',
      '3':'менеджер не назвал клуб'
    }[variant];

    const reasons=[greetingCompleted?'Корпоративное приветствие выполнено.'
      :greetingIssue?`Корпоративное приветствие выполнено не полностью: ${greetingIssue}.`
      :'Корпоративное приветствие выполнено не полностью.'];
    const advice=[];
    if(!greetingCompleted){
      const greetingAdvice=hasNameSnapshot&&{'2':'Представься','3':'Назови клуб'}[variant];
      const nextGreeting=greetingAdvice||(askedName===false?'Назови клуб, представься':'Назови клуб и представься');
      advice.push(askedName===false?`${nextGreeting} и уточни, как обращаться к гостю.`:`${nextGreeting} по корпоративному стандарту.`);
    }
    if(askedName===false){
      reasons.push('Имя клиента не было запрошено.');
      if(greetingCompleted)advice.push('Уточни, как обращаться к гостю.');
    }
    if(nameKnown===false&&askedName!==false){
      reasons.push('Имя клиента не было получено.');
      advice.push('Уточни, как обращаться к гостю.');
    }
    if(nameKnown===true){
      reasons.push('Имя клиента получено.');
      if(countKnown&&namedTurns<2){
        reasons.push(`Обращений по имени: ${namedTurns} из 2 необходимых.`);
        advice.push('Используй имя клиента естественно в ходе разговора.');
      }
    }
    if((!greetingCompleted&&!greetingIssue)||(nameKnown===undefined&&askedName!==false)||
      (nameKnown===true&&(!countKnown||(greetingCompleted&&namedTurns>=2)))){
      reasons.push(unavailable);
    }
    return {greetingCompleted,explanation:reasons.join(' '),advice:advice.join(' ')};
  }
  const c6Reasons={
    incomplete:'Перечислены свойства клуба, но не объяснена польза для гостя. Свяжите конкретную характеристику с тем, что гость хочет получить.',
    assumption:'Рекомендация опирается на предположение. Уточните, важна ли гостю предложенная возможность.',
    offTarget:'Предложено другое направление вместо запрошенного. Вернитесь к задаче гостя и покажите, как клуб поможет её решить.',
    contradictsNeed:'Предложенный формат прямо противоречит тому, что гость назвал важным. Подберите вариант с учётом этого ограничения.',
    evasion:'Подбор оставлен гостю. Дайте рекомендацию в разговоре, а материалы предложите как дополнение.',
    pressure:'Один формат представлен как обязательный. Объясните доступные варианты и оставьте выбор гостю.',
    general:'Прозвучала общая презентация. Сначала уточните цель гостя, затем объясните пользу подходящей зоны.',
    price:'Вместо презентации названа цена. Уточните задачу гостя и свяжите с ней возможности клуба.'
  };
  function c6Reason(answer){return c6Reasons[answer?.c6Error]||'В записи недостаточно данных для определения типа ошибки C6.'}
  function feedback(r){
    const answers=Array.isArray(r.answers)?r.answers:[];
    const stages=answers.map(a=>a?.criterion||a?.id?.match(/-(C\d+)-/)?.[1]);
    const notes=[],unreached=[];
    const terminal=r.outcome==='hangup'&&r.timeouts?.at(-1);
    const timeout=terminal&&terminal.trustAfter<=15?terminal.criterion:null;
    const order=['C1','C2','C3','C4','C5','C6','C9','C7','C8','C10'];
    const completeLog=Array.isArray(r.answers)&&stages.every((id,i)=>id===order[i])&&(stages.length>0||timeout==='C1');
    for(const c of window.TRAINING_DATA.checklist){
      if(r.result.scores[c.id]!==0)continue;
      const picked=answers[stages.indexOf(c.id)];
      if(!picked&&c.id===timeout)notes.push({id:c.id,text:'Этап показан, ответ не выбран: время истекло.'});
      else if(!picked&&completeLog&&r.outcome==='hangup'&&order.indexOf(c.id)>=stages.length)unreached.push(c.id);
      else if(!picked)notes.push({id:c.id,text:'В записи недостаточно данных о ходе этого этапа.'});
      else if(c.id==='C6'){
        const facts=answers.slice(0,stages.indexOf('C6')).filter(a=>a.events?.some(id=>id==='C3'||id==='C4')).map(a=>a.reply).filter(Boolean);
        notes.push({id:c.id,text:[c6Reason(picked),...facts.map(line=>'Гость сказал: «'+line+'»')].join(' ')});
      }
    }
    const price=answers.some(a=>a?.earlyLeakTriggered&&window.TRAINING_DATA.quotesAnnualPrice(a.text||''))?'Названа запрещённая годовая цена 89 100. Дополнительный штраф −8 к доверию. Звонок не засчитывается независимо от баллов.':
      (r.earlyPriceLeak||r.result.earlyPriceLeak)?(answers.some(a=>a?.earlyLeakTriggered)?'Переход к цене или сухой презентации до выявления потребности. Дополнительный штраф −8 к доверию, звонок не засчитывается.':'Зафиксировано нарушение подачи цены или презентации. Точная причина в записи недоступна. Дополнительный штраф −8 к доверию, звонок не засчитывается.') : '';
    const skipped=unreached.length?'До этих этапов звонок не дошёл: '+order.filter(id=>unreached.includes(id)).join(', ')+'.':'';
    return {notes,unreached,price,skipped};
  }
  function text(r){const f=feedback(r);const list=window.TRAINING_DATA.checklist.filter(c=>r.result.scores[c.id]===0&&!f.unreached.includes(c.id)).map(c=>{
    const entry=`• ${c.id} ${c.title}: 0/2`;
    const c1=c.id==='C1'?c1Feedback(r):null;
    const reason=f.notes.find(n=>n.id===c.id)?.text;
    const example=r.answers?.find(a=>a?.criterion===c.id)?.standardExample||c.quote;
    return !c1&&reason?entry+"\n  "+reason:c1?[entry,...(reason?['  '+reason]:[]),`  ${c1.explanation}`,...(c1.advice?[`  ${c1.advice}`]:[])].join('\n'):`${entry}\n  Эталон: ${example}`;
  });const p=r.identity||{},timing=timeoutSummary(r);return [`ТЕРРИТОРИЯ ФИТНЕСА — ${r.type==='shift'?'РАБОЧАЯ СМЕНА':'ТРЕНИРОВКА'}`,`Менеджер: ${p.name||'не указан'}`,`Клуб: ${p.club||'не указан'}`,`${r.clientName} · ${new Date(r.date).toLocaleString('ru-RU')}`,`Результат: ${r.result.total}/${2*window.TRAINING_DATA.checklist.length} · ${r.result.passed?'успешная запись':'запись не зачтена'} · ${r.outcome}`,`Доверие: ${r.trust}/100`,`Ранняя утечка цены / сухая презентация: ${r.earlyPriceLeak||r.result.earlyPriceLeak?'да':'нет'}`,...[timing,f.price,f.skipped].filter(Boolean),'',...(list.length?['Зоны роста:',...list]:(f.skipped?[]:['Все критерии выполнены.']))].join('\n')}
  return {feedback,c6Reason,records,averageScore,clearHistory,read,save,profile,summarizeHistory,text,timeoutSummary,c1Feedback,identity,saveIdentity};
})();
