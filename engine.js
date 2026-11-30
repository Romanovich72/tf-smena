window.TrainingEngine = (() => {
  const mix = list => { const a=[...list]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
  const joinRecovery=(lead,line)=>`${lead}${/[.!?…]\s*$/u.test(lead)?String(line).replace(/^([а-яё])/u,letter=>letter.toLocaleUpperCase('ru')):line}`;
  const guestNames = {analyst:'Алексей',driver:'Максим',woman:'Елена',novice:'Илья'};
  const nameForms = {
    analyst: 'алексе(?:й|я|ю|ем|е)',
    driver: 'максим(?:а|у|ом|е)?',
    woman: 'елен(?:а|ы|е|у|ой|ою)',
    novice: 'иль(?:я|и|е|ю|ёй|ей|ёю|ею)'
  };
  function mentionsGuest(clientId, line) {
    const forms = nameForms[clientId];
    return Boolean(forms && new RegExp('(?<![\\p{L}\\p{N}_])' + forms + '(?![\\p{L}\\p{N}_])', 'iu').test(line || ''));
  }
  function addressesGuest(session, text) {
    const name = guestNames[session.clientId];
    if (!session.nameKnown || !name) return false;
    return new RegExp('(?:^|[.!?…]\\s*|,\\s+)' + name + '(?=\\s*[,!?…]|\\.(?:\\s|$))', 'iu').test(text);
  }
  function start(client,mode='practice',startIndex=null){
    const context=client.starts[startIndex??Math.floor(Math.random()*client.starts.length)];
    return {mode,clientId:client.id,clientName:client.name,image:client.image,context,trust:50,roughRun:0,revealedClues:0,revealedClueIds:[],earlyPriceLeak:false,step:0,answers:[],lastOutcome:null,lastFailedCriterion:null,failedCriteria:[],lastClientReply:'',nameKnown:mentionsGuest(client.id,context.prompt),done:false,outcome:null};
  }
  function clueIdsFor(session){return new Set([...(session.revealedClueIds||[]),...session.answers.flatMap(answer=>answer.events||[]).filter(id=>['C3','C4','C5'].includes(id))])}
  // Only interpret the vocabulary used in the scripted C5 conversation.
  function trainingCompany(reply=''){
    const clause=reply.toLowerCase().split(/,\s*а (?:вместо этого )?/u).at(-1);
    const people=[
      [/супругой|супруга(?=[., ]|$)/u,'с супругой'],
      [/супругом/u,'с супругом'], [/коллег[аоу]/u,'с коллегой'],
      [/подруг[аоу]/u,'с подругой'], [/друг(?:ом|а|у)?(?=[., ]|$)/u,'с другом']
    ];
    const person=people.find(([pattern])=>pattern.test(clause))?.[1];
    if(person && /только (?:на (?:первый )?визит|посмотреть|сопровожд)/u.test(clause))return {kind:'visit'};
    // A rejected companion alone does not imply that the guest trains solo.
    if(/(?:^| )од(?:ин|на),?\s+не с /u.test(clause))return {kind:'solo'};
    if(/не планирую|не буду|не с другом|не знаю|ещё не (?:решил|сказал|уточнил)|пока не говорила/u.test(clause))return {kind:'unknown'};
    if(person && /возможно|может присоединиться/u.test(clause))return {kind:'possible',person};
    if(person && /не определил/u.test(clause))return {kind:'unknown'};
    if(person && /с (?:другом|супругой|супругом|коллегой|подругой)|присоединяется|приходит/u.test(clause))return {kind:'together',person,occasional:/иногда/u.test(clause)};
    if(/(?:^| )од(?:ин|на)(?=[., ]|$)/u.test(clause))return {kind:'solo'};
    return {kind:'undisclosed'};
  }
  function options(session){
    const step=session.context.steps?.[session.step];
    if(!step)return null;
    const [criterion,stepPrompt,stepAnswers]=step;
    const presentation=session.context.presentation;
    const clues=clueIdsFor(session);
    const need=clues.has('C3')
      ? (clues.has('C4')?'both':'experience')
      : (clues.has('C4')?'motive':'blind');
    const spokenC5=session.answers.find(answer=>answer.events.includes('C5'));
    const scriptedC5=session.context.steps.find(step=>step[0]==='C5')?.[2].find(answer=>answer.events.includes('C5'));
    const company=spokenC5 && spokenC5.reply===scriptedC5?.reply ? presentation?.company : undefined;
    const fullPresentation=need==='both'?(presentation?.fullC6??company):undefined;
    const companyFact=criterion==='C6'?trainingCompany(session.lastClientReply):{};
    const companyDisclosed=Boolean(companyFact.person);
    let prompt=stepPrompt,answers=stepAnswers;
    if(criterion==='C2' && !/(?:сколько(?: у вас)? стоит|стоимост[ьи]|по цене|цена|цену|почём)/iu.test(session.lastClientReply)){
      const neutral=session.context.neutralC2??window.TRAINING_DATA.neutralC2;
      answers=stepAnswers.map((answer,index)=>{
        const [text,reply]=neutral[index];
        const {earlyLeakKind,...base}=answer;
        return {...base,text,reply};
      });
    }
    if(criterion==='C4'){
      const context=presentation?.c4Context??window.TRAINING_DATA.c4Context?.[session.clientId];
      const variant=clues.has('C3')?context?.afterExperience:context?.closed;
      if(variant){prompt=variant.prompt;answers=stepAnswers.map((answer,index)=>({...answer,text:variant.choices[index]??answer.text}))}
    }
    if(criterion==='C5'&&presentation?.companyQuestion){
      const {mentioned,text}=presentation.companyQuestion;
      if(session.answers.some(answer=>mentioned.test(answer.reply)))
        answers=stepAnswers.map(answer=>answer.events.includes('C5')?{...answer,text}:answer);
    }
    if(criterion==='C7'&&need==='blind'){
      const context=window.TRAINING_DATA.c7Context?.[session.clientId];
      if(context){prompt=context.prompt;answers=stepAnswers.map((answer,index)=>index===0?{...answer,text:context.text}:answer)}
    }
    if(criterion==='C6'&&!clues.has('C3')&&!clues.has('C4')){
      const blind=presentation?.blindC6??window.TRAINING_DATA.blindC6?.[session.clientId];
      if(blind){prompt=blind.prompt;answers=blind.answers}
    }
    if(criterion==='C6'&&(clues.has('C3')||clues.has('C4'))){
      const choices=fullPresentation?.choices??presentation?.choices??window.TRAINING_DATA.knownC6Choices?.[session.clientId]?.[need==='both'?'both':'partial'];
      const reactions=fullPresentation?.replies??presentation?.replies??window.TRAINING_DATA.knownC6Replies?.[session.clientId];
      const trust=session.context.c6Trust;
      const penalties=need==='both'&&(!trust?.needsCompany||company)?trust?.full:trust?.partial;
      if(choices)answers=answers.map((answer,index)=>{
        const choice=choices[index];
        const text=typeof choice==='string'?choice:choice?.text;
        return {...answer,text:text??answer.text,reply:reactions?.[index]??answer.reply,
          delta:choice?.delta??answer.delta,rough:choice?.rough??answer.rough,...penalties?.[index-1]};
      });
    }
    if(criterion==='C9'&&!clues.has('C3')&&!clues.has('C4')){
      const closed=presentation?.c9Closed??window.TRAINING_DATA.c9Closed?.[session.clientId];
      if(closed){prompt=closed.prompt;answers=stepAnswers.map((answer,index)=>({...answer,text:closed.choices[index]??answer.text}))}
    }

    const valueLine=(presentation?.value??window.TRAINING_DATA.valueDialogue[session.clientId])?.[need]?.[criterion];
    if(valueLine){
      const {text,reply}=typeof valueLine==='string'?{text:valueLine}:valueLine;
      answers=answers.map(answer=>answer.events.includes(criterion)?{...answer,text,reply:reply??answer.reply}:answer);
      if(need!=='both')prompt={
        C6:'Предложите подходящую особенность клуба с учётом слов гостя.',
        C9:'Предложите за 10 минут проверить то, что важно гостю.',
        C7:'Свяжите цену с тем, что рассказал гость, и предложите выбор оплаты.'
      }[criterion]??prompt;
    }
    const generalOffer=need==='blind'&&['C7','C9'].includes(criterion);
    const companyTurn=criterion==='C6'?company?.c6?.[need]:generalOffer?undefined:company?.turns[criterion];
    if(companyTurn){
      answers=answers.map(answer=>answer.events.includes(criterion)?{
        ...answer,...companyTurn,...(criterion==='C6'?{companionContext:true}:{})
      }:answer);
    }
    const recoveringC5=session.lastOutcome&&session.lastFailedCriterion==='C5'&&criterion==='C6';
    if(criterion==='C6'&&!presentation?.company&&companyDisclosed&&!recoveringC5){
      const lead=companyFact.kind==='possible' ? ', если придёте ' : companyFact.occasional ? ', если иногда заниматься ' : ', в том числе ';
      const companyTail=lead+companyFact.person;
      if(companyTail){
        const standardIndex=answers.findIndex(answer=>answer.events?.includes('C6'));
        const target=standardIndex<0?0:standardIndex;
        answers=answers.map((answer,index)=>index===target?{
          ...answer,
          text:companyFact.occasional && need==='both'
            ? answer.text.replace(/[^.!?]+\?$/u,' Так удобно'+companyTail+'?')
            : answer.text.replace(/\?$/u, companyTail+'?'),
          companionContext:true
        }:answer);
      }
    }
    if(criterion==='C8'){
      answers=window.TRAINING_DATA.paymentOptions(session.context,session.lastClientReply,stepAnswers,clues.has('C3'));
    }
    if(criterion==='C10' && session.lastOutcome==='standard' && session.context.lateObjection){
      answers=answers.map((answer,index)=>{
        const [text,reply]=session.context.lateObjection.close[index];
        return {...answer,text,reply};
      });
    }
    const paymentLead=criterion==='C10' && window.TRAINING_DATA.paymentRecovery.get(session.lastClientReply);
    if(paymentLead && session.lastOutcome==='standard'){
      answers=answers.map(answer=>({...answer,text:joinRecovery(paymentLead,answer.text)}));
    }
    if(!session.nameKnown){
      const guestName=guestNames[session.clientId];
      if(guestName)answers=answers.map(answer=>({...answer,text:answer.text.replaceAll(`${guestName}, `,'')}));
    }
    if(['soft','hard'].includes(session.lastOutcome)&&session.lastFailedCriterion){
      let recovery=window.TRAINING_DATA.recoveryCopy?.[session.clientId]?.[session.lastFailedCriterion];
      if(session.lastFailedCriterion==='C5'&&criterion==='C6'){
        const reply=session.lastClientReply||'';
        const kind=companyFact.kind==='visit'?'visit':/(знакомств|первого визит|встреч)/i.test(reply)?'visit':/(распис|график|слот|врем[яеи])/i.test(reply)?'schedule':/(карт|формат|тариф|стоим|цен|семейн)/i.test(reply)?'card':'other';
        recovery=window.TRAINING_DATA.c5RecoveryCopy?.[session.clientId]?.[kind]||recovery;
      }
      if(session.lastFailedCriterion==='C7'&&criterion==='C8'){
        if(session.context.priceDetail) recovery=session.context.priceDetail+' '+recovery;
        if(window.TRAINING_DATA.quotesAnnualPrice(session.answers.at(-1)?.text))
          recovery='Поправлюсь: названная мной цена за год была неточной. '+recovery;
      }
      if(session.lastFailedCriterion==='C8'&&criterion==='C10') recovery=paymentLead||recovery;
      const reopensExperience=criterion==='C4'&&session.lastFailedCriterion==='C3'&&/(хотел[аи]? сначала рассказать|не успел[аи]? рассказать|хотел[аи]? рассказать.*опыт|не рассказал[аи].*опыт|мешало заниматься раньше)/i.test(session.lastClientReply||'');
      if(reopensExperience){
        const repair=presentation?.experienceRepair??window.TRAINING_DATA.c4ExperienceRecoveryChoices?.[session.clientId];
        if(repair?.length===answers.length){
          answers=answers.map((answer,index)=>({...answer,text:repair[index].text,reply:repair[index].reply,recoveryFrom:session.lastFailedCriterion,recoveryOutcome:session.lastOutcome}));
          prompt=`${prompt} Учтите последнюю реплику клиента: «${session.lastClientReply}»`;
          recovery=null;
        }
      }
      if(session.lastFailedCriterion==='C6'&&criterion==='C9'){
        const reply=session.lastClientReply||'';
        if(/дорог|маршрут|сколько обычно занимает|время в пути|какой вечерний слот/i.test(reply))recovery=window.TRAINING_DATA.c6ReplyRecovery?.route?.[session.clientId]||recovery;
        else if(/сервис|сопровожд|встреч|очеред|по шагам|первые упражнения|тренер/i.test(reply))recovery=window.TRAINING_DATA.c6ReplyRecovery?.service?.[session.clientId]||recovery;
        else if(trainingCompany(reply).person)recovery=window.TRAINING_DATA.c6ReplyRecovery?.companion?.[session.clientId]||recovery;
        else {
          const recoverySet=clues.has('C4')?window.TRAINING_DATA.c6NeedRecovery:clues.has('C3')?window.TRAINING_DATA.c6ExperienceRecovery:window.TRAINING_DATA.c6GenericRecovery;
          recovery=presentation?.afterC6?.[need]??(recoverySet?.[session.clientId]||recovery);
        }
      }
      if(session.lastFailedCriterion==='C9'&&criterion==='C7'){
        const reply=session.lastClientReply||'';
        if (/(куда идти|не понять[, ]+куда|добрат|маршрут|вход|где меня встрет|подтвержден|подтверждён)/i.test(reply))
          recovery=window.TRAINING_DATA.c9LogisticsRecovery?.[session.clientId]||recovery;
        else if (/(точн|дат[ауые]|врем[яеи]|слот|заранее|согласован|организован|не понят)/i.test(reply))
          recovery=window.TRAINING_DATA.c9TimeRecovery?.[session.clientId]||recovery;
      }
      if(session.lastFailedCriterion==='C4'&&criterion==='C5'){
        const reply=session.lastClientReply||'';
        if (/(не решил[аи]?|не решила|не определил[аи]?|пока не решил|пока не решила|не объяснил[аи].*(?:результат|задач)|какой результат.*приоритет|какую задачу.*главн|трудно сформулировать результат|пока только присматриваюсь|не знаю.*присматриваюсь)/i.test(reply))
          recovery=window.TRAINING_DATA.c4PauseBridge||recovery;
        else if (/(плав|спин|энерг|восстан|тонус|выносл|переключ|дорог|маршрут|график|комфорт|перегруз|поддерж|регулярн|форму|заниматься.*после)/i.test(reply))
          recovery=window.TRAINING_DATA.c4AcknowledgedNeedRecovery?.[session.clientId]||recovery;
      }
      if(!reopensExperience){
        answers=answers.map(answer=>({
          ...answer,
          text:recovery && criterion==='C6' && answer.events.includes('C6') && need==='both'
            ? answer.text.replace('. ', '. '+recovery)
            : recovery && !['C2','C3'].includes(criterion) && (answer.events.includes(criterion)||!['C4','C5','C6'].includes(criterion))
              ? joinRecovery(recovery,answer.text)
              : answer.text,
          recoveryFrom:session.lastFailedCriterion,
          recoveryOutcome:session.lastOutcome
        }));
        prompt=`${prompt} Учтите последнюю реплику клиента: «${session.lastClientReply}»`;
      }
    }
    return {criterion,prompt,answers:mix(answers).map((a,i)=>({...a,text:String(a.text).replace(/^([а-яё])/u,letter=>letter.toLocaleUpperCase('ru')),display:i+1}))};
  }
  function choose(session,answer){
    if(session.done)return session;
    const criterion=session.context.steps?.[session.step]?.[0];
    const earlyStage=['C1','C2','C3','C4','C5','C6'].includes(criterion);
    const quotesMoney = /\d\s*(?:₽|руб(?:лей|ля|ль|\.)?)(?![а-яё])/iu.test(answer.text);
    const premature = earlyStage && clueIdsFor(session).size < 2 && (quotesMoney || answer.earlyLeakKind);
    const earlyLeakTriggered = Boolean(window.TRAINING_DATA.quotesAnnualPrice(answer.text) || premature);
    const clueIds=clueIdsFor(session);
    answer.events.filter(id=>['C3','C4','C5'].includes(id)).forEach(id=>clueIds.add(id));
    const trackedAnswer={...answer,earlyLeakTriggered,addressedGuestByName:addressesGuest(session,answer.text)};
    if((session.earlyPriceLeak||earlyLeakTriggered)&&answer.pricePressureReply)trackedAnswer.reply=answer.pricePressureReply;
    const nameKnown=session.nameKnown || mentionsGuest(session.clientId,trackedAnswer.reply);
    const turnOutcome=answer.events.includes(criterion)?'standard':answer.rough?'hard':'soft';
    const failedCriteria=turnOutcome==='standard'?(session.failedCriteria||[]):[...new Set([...(session.failedCriteria||[]),criterion])];
    const trustDelta=answer.delta-(earlyLeakTriggered?8:0);
    const nextStep=answer.returnTo?session.context.steps.findIndex(step=>step[0]===answer.returnTo):session.step+1;
    const next={...session,answers:[...session.answers,trackedAnswer],trust:Math.max(0,Math.min(100,session.trust+trustDelta)),roughRun:answer.rough?session.roughRun+1:0,revealedClues:clueIds.size,revealedClueIds:[...clueIds],earlyPriceLeak:session.earlyPriceLeak||earlyLeakTriggered,step:nextStep>=0?nextStep:session.step+1,lastOutcome:turnOutcome,lastFailedCriterion:turnOutcome==='standard'?null:criterion,failedCriteria,lastClientReply:trackedAnswer.reply||'',nameKnown};
    if(next.trust<=15||next.roughRun>=2){next.done=true;next.outcome='hangup';return next;}
    if(next.step>=session.context.steps.length){next.done=true;next.outcome=result(next).outcome;}
    return next;
  }
  function timeout(session){
    const criterion=session.context.steps?.[session.step]?.[0];
    if(session.done || !criterion)return session;
    const trust=Math.max(0,session.trust-8);
    const timeouts=[...(session.timeouts||[]),{criterion,trustBefore:session.trust,trustAfter:trust}];
    if(trust<=15)return {...session,trust,timeouts,done:true,outcome:'hangup'};
    return {...session,trust,timeouts};
  }
  function score(s){
    const got = new Set(s.answers.flatMap(answer => answer.events));
    const greetingCompleted = s.answers[0]?.events.includes('C1');
    const namedTurns = s.answers.filter(answer => answer.addressedGuestByName).length;
    if (!greetingCompleted || !s.nameKnown || namedTurns < 2) got.delete('C1');
    return Object.fromEntries(window.TRAINING_DATA.checklist.map(c => [c.id, got.has(c.id) ? 2 : 0]));
  }
  function result(s){
    const scores=score(s),total=Object.values(scores).reduce((a,b)=>a+b,0);
    const passed=s.outcome!=='hangup'&&!s.earlyPriceLeak&&total>=16&&scores.C4===2&&scores.C9===2&&scores.C10===2;
    let outcome=s.outcome;
    if(s.done && outcome!=='hangup'){
      const agreement=s.answers.findLast(answer=>answer.visitAgreement)?.visitAgreement;
      if(agreement==='confirmed'&&passed)outcome='iron';
      else outcome=agreement==='confirmed'||agreement==='accepted'?'cold':'think';
    }
    return {scores,total,earlyPriceLeak:Boolean(s.earlyPriceLeak),passed,outcome};
  }
  return {trainingCompany,start,options,choose,timeout,score,result,mix};
})();
