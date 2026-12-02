const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadApp(pressure, storage = new Map([['tf-noir-pressure-v1', String(pressure)]]), faults = {}) {
  const intervals = new Map();
  const tones = [];
  let nextInterval = 0;
  let buttons = new Map();
  let html = '';
  let clip = '';
  const temporaryFields=new Set();
  function readMockIdentity(){try{return JSON.parse(storage.get('tf-noir-identity-v1')||'null')}catch{return null}}
  const node = key => {
    if(!buttons.has(key)){
      const attrs=new Map();
      const id=typeof key==='string'&&key.startsWith('#')?key.slice(1):undefined;
      const details=readMockIdentity();
      buttons.set(key,{
        id,value:id==='managerName'?details?.name||'':id==='managerClub'?details?.club||'':'',
        textContent:'',
        setAttribute(name,value){attrs.set(name,value)},
        getAttribute(name){return attrs.get(name)??null},
        removeAttribute(name){attrs.delete(name)},
        focus(){this.focused=true},select(){this.selected=true}
      });
    }
    return buttons.get(key);
  };
  const root = {
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; buttons = new Map(); },
    querySelector: node,
    querySelectorAll: selector => ({
      '[data-go]': [Object.assign(node('home'), {dataset:{go:'home'}}), Object.assign(node('profile'), {dataset:{go:'profile'}})],
      '[data-client]': ['analyst','driver','woman','novice'].map(client=>Object.assign(node(client), {dataset:{client}})),
      '[data-drill]': Array.from({length:10},(_,i)=>Object.assign(node('drill-C'+(i+1)),{dataset:{drill:'C'+(i+1)}})),
      '[data-scope]': ['personal','all'].map(scope=>Object.assign(node('scope-'+scope), {dataset:{scope}})),
      '[data-filter]': ['all','shift','practice'].map(filter=>Object.assign(node('filter-'+filter), {dataset:{filter}})),
      '.choices .answer': [0,1,2,3].map(node)
    })[selector] || []
  };
  const document={
    querySelector:()=>root,
    createElement:()=>({style:{},select(){this.selected=true},remove(){temporaryFields.delete(this)}}),
    body:{append:field=>temporaryFields.add(field)}
  };
  if(faults.fallback){
    document.execCommand=command=>{
      assert.equal(command,'copy');
      const result=faults.fallback();
      if(result===true)clip=[...temporaryFields].find(field=>field.selected).value;
      return result;
    };
  }
  const env = {
    structuredClone, document,
    localStorage:{
      getItem(key){faults.beforeRead?.(key);return storage.get(key)??null},
      setItem(key,value){faults.beforeWrite?.(key,value);storage.set(key,value)},
      removeItem:key=>storage.delete(key)
    },
    confirm:faults.confirm??(()=>true),
    navigator:faults.clipboardUnavailable?{}:{clipboard:{writeText:async text=>{await faults.clipboard?.();clip=text}}},
    setInterval(callback, ms) { assert.equal(ms,1000); intervals.set(++nextInterval,callback); return nextInterval; },
    clearInterval:id=>intervals.delete(id),
    AudioContext:class {
      currentTime=0;
      destination={};
      createOscillator() { return {frequency:{setValueAtTime:hz=>tones.push(hz)},connect(){},start(){},stop(){}}; }
      createGain() { return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}; }
    }
  };
  env.window=env;
  vm.createContext(env);
  for(const file of ['scenarios','engine','report','app']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file+'.js'),'utf8'),env,{filename:file+'.js'});
  }
  let stage;
  const options=env.TrainingEngine.options;
  env.TrainingEngine.options=session=>stage=options(session);
  let activeSession;
  const start=env.TrainingEngine.start,timeout=env.TrainingEngine.timeout;
  env.TrainingEngine.start=(client,mode,index)=>activeSession=start(client,mode,index??(client.id===(faults.practiceClient??'analyst')?faults.practiceOpening:null));
  env.TrainingEngine.timeout=session=>activeSession=timeout(session);
  const click=key=>node(key).onclick({preventDefault(){},currentTarget:node(key)});
  const choose=(kind='correct')=>{
    const index=stage.answers.findIndex(a=>typeof kind==='function'?kind(a):kind==='rough'?a.rough:kind==='correct'?a.events.includes(stage.criterion):!a.events.length&&!a.rough);
    assert.ok(index>=0);
    click(index);
  };
  const tick=count=>{
    for(let i=0;i<count;i++){
      assert.equal(intervals.size,1);
      intervals.values().next().value();
    }
  };
  return {click,choose,tick,intervals,tones,node,root,storage,temporaryFields,history:()=>JSON.parse(storage.get('tf-noir-training-v1')||'[]'),clipboard:()=>clip,
    stage:()=>stage, trust:()=>activeSession?.trust, engine:env.TrainingEngine, data:env.TRAINING_DATA, report:env.TrainingReport,
    setIdentity(name,club){node('#managerName').value=name;node('#managerClub').value=club;node('#managerName').oninput()},
    completeCall(){for(let i=0;i<10;i++)choose()},
    practice(client='analyst'){click('#free');click(client)}};
}

test('Заметки в силовой ветке показывают только раскрытые факты и сохраняются при переигрывании',()=>{
  const app=loadApp(false, undefined, {practiceOpening:2});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.practice();
  app.choose();
  app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose('soft'); // C3: do not reveal the experience.
  assert.doesNotMatch(notes(),/стойк|бассейн|выносливость/u);
  app.choose();
  assert.match(notes(),/вернуть силу и постепенно набрать выносливость/u);
  assert.doesNotMatch(notes(),/стойк|бассейн/u);
  app.choose();
  assert.match(app.root.innerHTML,/Life Fitness.*Concept2/u);
  for(let move=0;move<5;move++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,2);
  assert.equal(record.result.total,18);
  app.click('#replay');
  assert.match(app.root.innerHTML,/выбираю между двумя клубами/u);
  assert.match(notes(),/Фиксируйте важные детали/u);
});

test('Семейные заметки раскрываются по очереди, звонок повторяется, смена с ним даёт 80/80',async()=>{
  const app=loadApp(false,undefined,{practiceOpening:3});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.practice();
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/перестал из-за семейного графика/u);
  assert.doesNotMatch(notes(),/без лишних разъездов|Сын 8 лет/u);
  app.choose();
  assert.match(notes(),/без лишних разъездов/u);
  assert.doesNotMatch(notes(),/Сын 8 лет/u);
  app.choose();
  assert.match(notes(),/Сын 8 лет, интересуется плаванием/u);
  assert.doesNotMatch(notes(),/супруг/u);
  for(let i=0;i<5;i++)app.choose();
  assert.equal(app.history()[0].contextIndex,3);
  assert.equal(app.history()[0].result.total,20);
  app.click('#replay');
  assert.match(app.root.innerHTML,/Рассматриваю ваш фитнес-клуб/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home');
  app.setIdentity('Анна','Люблино');
  app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(record=>record.clientId)).size,4);
  assert.equal(shift.find(record=>record.clientId==='analyst').contextIndex,3);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/);
});

test('Обеденная ветка показывает только известные заметки, переигрывается и входит в смену 80/80',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'driver',practiceOpening:2});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.setIdentity('Марина','Люблино');
  app.practice('driver');
  assert.match(app.root.innerHTML,/Территория Фитнеса Люблино, менеджер Марина/u);
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/Раньше занимался силовыми/u);
  assert.doesNotMatch(notes(),/Работает рядом|компьютером/u);
  app.choose();
  assert.match(notes(),/Около часа вместе с дорогой/u);
  assert.doesNotMatch(notes(),/компьютером/u);
  app.choose();
  assert.match(notes(),/Планирует посещать клуб один.*после работы за компьютером/u);
  for(let i=0;i<5;i++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,2);
  assert.equal(record.result.total,20);
  assert.equal(record.answers.at(-1).visitAgreement,'confirmed');
  app.click('#replay');
  assert.match(app.root.innerHTML,/коротко, я сейчас на работе/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home'); app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(call=>call.clientId)).size,4);
  assert.equal(shift.find(call=>call.clientId==='driver').contextIndex,2);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/);
});

test('Вечерняя ветка Максима раскрывает заметки и сохраняет контекст в звонке и смене',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'driver',practiceOpening:3});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.setIdentity('Марина','Люблино');
  app.practice('driver');
  assert.match(app.root.innerHTML,/Территория Фитнеса Люблино, менеджер Марина/u);
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/Раньше регулярно посещал бассейн/u);
  assert.doesNotMatch(notes(),/плавать и отдыхать|19:00/u);
  app.choose();
  assert.match(notes(),/Хочет плавать и отдыхать/u);
  assert.doesNotMatch(notes(),/19:00/u);
  app.choose();
  assert.match(notes(),/Планирует посещать клуб один.*после 19:00/u);
  for(let i=0;i<5;i++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,3);
  assert.equal(record.result.total,20);
  assert.match(record.answers.at(-1).reply,/^Да, завтра в 19:30/u);
  assert.equal(record.answers.at(-1).visitAgreement,'confirmed');
  app.click('#replay');
  assert.match(app.root.innerHTML,/давайте коротко, времени немного/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home'); app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(call=>call.clientId)).size,4);
  assert.equal(shift.find(call=>call.clientId==='driver').contextIndex,3);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Марина · Клуб: Люблино/u);
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/u);
});

test('Групповые занятия Елены раскрывают заметки, переигрываются и дают смену 80/80',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'woman',practiceOpening:2});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.setIdentity('Марина','Люблино');
  app.practice('woman');
  assert.match(app.root.innerHTML,/Территория Фитнеса Люблино, менеджер Марина/u);
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/Раньше посещала Pilates/u);
  assert.doesNotMatch(notes(),/подвижность|подругой/u);
  app.choose();
  assert.match(notes(),/Предпочитает невысокую интенсивность/u);
  assert.doesNotMatch(notes(),/подругой/u);
  app.choose();
  assert.match(notes(),/Возможно, будет посещать с подругой/u);
  for(let i=0;i<5;i++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,2);
  assert.equal(record.result.total,20);
  assert.match(record.answers.at(-1).reply,/^Да, завтра в 19:00 удобно\. Уточню у подруги/u);
  assert.equal(record.answers.at(-1).visitAgreement,'confirmed');
  app.click('#replay');
  assert.match(app.root.innerHTML,/Хотела бы уточнить, какие групповые программы/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home'); app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(call=>call.clientId)).size,4);
  assert.equal(shift.find(call=>call.clientId==='woman').contextIndex,2);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Марина · Клуб: Люблино/u);
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/u);
});

test('Персональный тренинг Елены раскрывает заметки, переигрывается и даёт смену 80/80',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'woman',practiceOpening:3});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.setIdentity('Марина','Люблино');
  app.practice('woman');
  assert.match(app.root.innerHTML,/Территория Фитнеса Люблино, менеджер Марина/u);
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/Раньше занималась с персональным тренером/u);
  assert.doesNotMatch(notes(),/стать сильнее|будние дни/u);
  app.choose();
  assert.match(notes(),/Хочет стать сильнее и улучшить форму/u);
  assert.doesNotMatch(notes(),/будние дни/u);
  app.choose();
  assert.match(notes(),/Планирует посещать клуб одна.*вечером в будние дни/u);
  for(let i=0;i<5;i++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,3);
  assert.equal(record.result.total,20);
  assert.match(record.answers.at(-1).reply,/^Да, в понедельник в 19:00 удобно/u);
  assert.equal(record.answers.at(-1).visitAgreement,'confirmed');
  app.click('#replay');
  assert.match(app.root.innerHTML,/сколько сейчас стоит годовая карта/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home'); app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(call=>call.clientId)).size,4);
  assert.equal(shift.find(call=>call.clientId==='woman').contextIndex,3);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Марина · Клуб: Люблино/u);
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/u);
});

test('Ветка снижения веса Ильи раскрывает заметки, переигрывается и входит в смену 80/80',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'novice',practiceOpening:2});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.setIdentity('Марина','Люблино');
  app.practice('novice');
  assert.match(app.root.innerHTML,/Территория Фитнеса Люблино, менеджер Марина/u);
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/Пробовал заниматься дома/u);
  assert.doesNotMatch(notes(),/снизить вес|посещать клуб один/u);
  app.choose();
  assert.match(notes(),/Хочет снизить вес, стать выносливее и энергичнее/u);
  assert.doesNotMatch(notes(),/посещать клуб один/u);
  app.choose();
  assert.match(notes(),/Скорее всего, будет заниматься один/u);
  for(let i=0;i<5;i++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,2);
  assert.equal(record.result.total,20);
  assert.match(record.answers.at(-1).reply,/Да, завтра смогу\. В 18:30 удобно/u);
  assert.equal(record.answers.at(-1).visitAgreement,'confirmed');
  app.click('#replay');
  assert.match(app.root.innerHTML,/Я раньше особо не занимался/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home'); app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(call=>call.clientId)).size,4);
  assert.equal(shift.find(call=>call.clientId==='novice').contextIndex,2);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Марина · Клуб: Люблино/u);
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/u);
});

test('Силовой сценарий Ильи сохраняет заметки, контекст переигрывания и отчёт смены',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'novice',practiceOpening:3});
  const notes=()=>app.root.innerHTML.match(/<aside class="dossier">(.*?)<\/aside>/u)[1];
  app.setIdentity('Марина','Люблино');
  app.practice('novice');
  assert.match(app.root.innerHTML,/Территория Фитнеса Люблино, менеджер Марина/u);
  app.choose(); app.choose();
  assert.match(notes(),/Фиксируйте важные детали/u);
  app.choose();
  assert.match(notes(),/Занимался дома с гантелями по видео/u);
  assert.doesNotMatch(notes(),/мышечную массу|будет заниматься с другом/u);
  app.choose();
  assert.match(notes(),/набрать мышечную массу, стать сильнее и видеть прогресс/u);
  assert.doesNotMatch(notes(),/будет заниматься с другом/u);
  app.choose();
  assert.match(notes(),/Возможно, будет заниматься с другом. Друг пока не определился/u);
  for(let i=0;i<5;i++)app.choose();
  const [record]=app.history();
  assert.equal(record.contextIndex,3);
  assert.equal(record.result.total,20);
  assert.match(record.answers.at(-1).reply,/18:30 смогу.*Другу тоже предложу/u);
  assert.equal(record.answers.at(-1).visitAgreement,'confirmed');
  await app.click('#copy');
  assert.match(app.clipboard(),/20\/20/u);
  app.click('#replay');
  assert.match(app.root.innerHTML,/сколько стоит карта\? Хочу попробовать заниматься в тренажёрном зале/u);
  assert.match(notes(),/Фиксируйте важные детали/u);

  app.click('home'); app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const shift=app.history().slice(1);
  assert.equal(new Set(shift.map(call=>call.clientId)).size,4);
  assert.equal(shift.find(call=>call.clientId==='novice').contextIndex,3);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Марина · Клуб: Люблино/u);
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/u);
});

const c1Card=app=>app.root.innerHTML.match(/<h3>C1 · [\s\S]*?<\/article>/u)?.[0];

test('Правильное приветствие остаётся контекстом при одном обращении у Максима и Елены',async()=>{
  for(const clientId of ['driver','woman']){
    const app=loadApp(false,undefined,{practiceClient:clientId,practiceOpening:1});
    app.practice(clientId);
    for(let i=0;i<10;i++)app.choose(i===1?a=>a.id.endsWith('-C2-2'):i===3?a=>a.id.endsWith('-C4-2'):'correct');
    const [record]=app.history();
    assert.equal(record.result.scores.C1,0);
    assert.equal(record.nameKnown,true);
    assert.equal(record.answers.filter(a=>a.addressedGuestByName).length,1);
    const card=c1Card(app);
    assert.match(card,/Приветствие в звонке:<\/b> Территория Фитнеса.*менеджер Анастасия/u);
    assert.match(card,/Корпоративное приветствие выполнено\. Имя клиента получено\. Обращений по имени: 1 из 2 необходимых\./u);
    assert.match(card,/Используй имя клиента естественно в ходе разговора/u);
    assert.doesNotMatch(card,/Почему это ошибка|Эталон из методички/u);
    await app.click('#copy');
    assert.match(app.clipboard(),/C1 Приветствие и имя: 0\/2\n  Корпоративное приветствие выполнено\..*Обращений по имени: 1 из 2 необходимых/u);
    assert.doesNotMatch(app.clipboard(),/C1 Приветствие и имя: 0\/2\n  Эталон:/u);
  }
});

test('C1 различает незапрошенное имя и недочёты представления',()=>{
  for(const [variant,omission,askedName] of [
    [1,'менеджер не назвал клуб и не представился',false],
    [2,'менеджер не представился',true],
    [3,'менеджер не назвал клуб',false]
  ]){
    const app=loadApp(false,undefined,{practiceOpening:1});
    app.practice();
    app.choose(a=>a.id===`analyst-C1-${variant}`);
    for(let i=1;i<10;i++)app.choose();
    const [record]=app.history();
    assert.equal(record.result.scores.C1,0);
    assert.equal(record.nameKnown,askedName);
    const card=c1Card(app);
    assert.ok(card.includes(`Корпоративное приветствие выполнено не полностью: ${omission}.`));
    if(askedName){
      assert.match(card,/Имя клиента получено/u);
      assert.doesNotMatch(card,/Имя клиента не было запрошено|Обращений по имени:/u);
    }else{
      assert.match(card,/Имя клиента не было запрошено/u);
      assert.doesNotMatch(card,/Обращений по имени:|Имя клиента не было получено/u);
    }
  }
});

test('C1 с нулём обращений объясняется, а при зачёте предупреждения нет',()=>{
  const timed=loadApp(true,undefined,{practiceOpening:1});
  timed.practice();
  timed.choose();
  timed.tick(33*5);
  const [incomplete]=timed.history();
  assert.equal(incomplete.answers.length,1);
  assert.equal(incomplete.result.scores.C1,0);
  assert.equal(incomplete.nameKnown,true);
  assert.match(c1Card(timed),/Имя клиента получено\. Обращений по имени: 0 из 2/u);

  const app=loadApp(false,undefined,{practiceOpening:1});
  app.practice();
  app.completeCall();
  const [record]=app.history();
  assert.equal(record.result.scores.C1,2);
  assert.ok(record.answers.filter(a=>a.addressedGuestByName).length>=2);
  assert.equal(c1Card(app),undefined);
  assert.equal(app.report.c1Feedback(record),null);
});

test('C1 в старых отчётах сообщает о недостающих данных без пересчёта истории',()=>{
  const summaries=[
    {type:'practice',clientName:'Максим',result:{scores:{C1:0},total:18}},
    {type:'practice',clientName:'Елена',result:{scores:{C1:0},total:18},answers:[
      {criterion:'C1',events:['C1'],asksGuestName:true,text:'Приветствие'},
      {criterion:'C2',addressedGuestByName:true,text:'Выбранный ответ'}
    ]},
    {type:'practice',clientName:'Алексей',result:{scores:{C1:0},total:18},answers:[
      {events:['C1'],asksGuestName:true,addressedGuestByName:false,text:'Приветствие'},
      {addressedGuestByName:true,text:'Выбранный ответ'}
    ]}
  ];
  const original=JSON.stringify(summaries);
  const storage=new Map([['tf-noir-training-v1',original]]);
  const app=loadApp(false,storage);
  const [missing,partial,available]=app.report.read();
  for(const summary of [missing,partial]){
    const detail=app.report.c1Feedback(summary);
    assert.match(detail.explanation,/Подробная причина незачёта C1 недоступна/u);
    assert.match(app.report.text(summary),/C1 Приветствие и имя: 0\/2[\s\S]*Подробная причина незачёта C1 недоступна/u);
    assert.doesNotMatch(detail.explanation,/Обращений по имени:|менеджер не представился/u);
  }
  assert.match(app.report.c1Feedback(available).explanation,/Корпоративное приветствие выполнено\. Имя клиента получено\. Обращений по имени: 1 из 2/u);
  assert.equal(storage.get('tf-noir-training-v1'),original);
});

test('Смена показывает и копирует причину незачёта C1 отдельно для нужного клиента',async()=>{
  const app=loadApp(false,undefined,{practiceClient:'driver',practiceOpening:1});
  app.setIdentity('Анна','Люблино');
  app.click('#shift');
  for(let call=0;call<4;call++){
    const isDriver=app.root.innerHTML.includes('ТОРОПЫГА ЗА РУЛЁМ');
    for(let i=0;i<10;i++)app.choose(isDriver&&i===1?a=>a.id==='driver-C2-2':isDriver&&i===3?a=>a.id==='driver-C4-2':'correct');
  }
  assert.match(app.root.innerHTML,/74<small> \/ 80/u);
  assert.match(c1Card(app),/Обращений по имени: 1 из 2 необходимых/u);
  await app.click('#copy');
  const lines=app.clipboard().split('\n');
  const withExplanation=lines.filter(line=>line.includes('Обращений по имени'));
  assert.equal(withExplanation.length,1);
  const driver=app.history().find(call=>call.clientId==='driver');
  const greeting=driver.answers[0].text.replaceAll('Анастасия','Анна').replaceAll('Южное Бутово','Люблино');
  const block=app.clipboard().split('\n\n').find(text=>text.startsWith(driver.shiftCallIndex+'. Торопыга за рулём'));
  assert.match(block,/^\d\. Торопыга за рулём — 14\/20 \(не зачтено\)\n.*Не закрыты обяз\.: C4 \([^)]+\)/u);
  assert.ok(block.includes('- C1 · Приветствие и имя: «'+greeting+'»\n'+withExplanation[0]));
  assert.match(withExplanation[0],/^  ↳ Корпоративное приветствие выполнено/u);
  assert.match(lines.join('\n'),/Итого: 74\/80 · смена не зачтена/u);
});

const rushReminder='У меня мало времени. Давайте быстрее, пожалуйста.';

function callView(app){
  const html=app.root.innerHTML;
  return {
    line:html.match(/<p class="customer">(.*?)<\/p>/u)?.[1],
    trust:Number(html.match(/<i style="width:(\d+)%"><\/i>/u)?.[1]),
    notes:html.match(/<aside class="dossier">(.*?)<\/aside>/u)?.[1],
    choices:[...html.matchAll(/class="answer-text">(.*?)<\/span>/gu)].map(match=>match[1])
  };
}

test('Тайм-аут оставляет реплику, заметки и порядок четырёх кнопок на текущем этапе',()=>{
  const cases=[
    [0,'C1',/сколько стоит карта\? Хочу попробовать заниматься/u],
    [1,'C2',/Илья\. Хотел бы узнать/u],
    [4,'C5',/Хочу набрать мышечную массу/u],
    [4,'C5',/С временем пока рано решать/u,3],
    [6,'C9',/А дальше обязательно постоянно заниматься с персональным тренером\?/u],
    [8,'C8',/Лучше помесячно\. Как это работает\?/u],
    [9,'C10',/не хочется сразу покупать ещё и пакет тренировок/u]
  ];
  for(const [moves,criterion,prompt,miss] of cases){
    const app=loadApp(true,undefined,{practiceClient:'novice',practiceOpening:3});
    app.practice('novice');
    for(let i=0;i<moves;i++) app.choose(i===miss?a=>a.id.endsWith('-C4-2'):'correct');
    const before=callView(app);
    assert.match(before.line,prompt);
    assert.equal(before.choices.length,4);
    if(moves>=4&&miss===undefined)assert.match(before.notes,/набрать мышечную массу/u);
    assert.doesNotMatch(app.root.innerHTML,/<div class="rush">/u);

    const timer=app.intervals.keys().next().value;
    app.tick(32);
    assert.equal(app.node('#timer').textContent,'1');
    app.tick(1);
    assert.deepEqual(callView(app),{...before,trust:before.trust-8});
    assert.equal(app.root.innerHTML.split(rushReminder).length-1,1);
    assert.ok(app.root.innerHTML.includes(`<div class="rush">${rushReminder}</div>`));
    assert.match(app.root.innerHTML,/<b id="timer">33<\/b>/u);
    assert.equal(app.intervals.size,1);
    assert.notEqual(app.intervals.keys().next().value,timer);

    app.choose();
    assert.doesNotMatch(app.root.innerHTML,/<div class="rush">/u);
    for(let i=moves+1;i<10;i++)app.choose();
    assert.equal(app.intervals.size,0);
    const [record]=app.history();
    assert.equal(record.answers[moves].criterion,criterion);
    assert.deepEqual(record.timeouts,[{criterion,trustBefore:before.trust,trustAfter:before.trust-8}]);
  }
});

test('При переигрывании предупреждение сбрасывается, а без давления таймер и предупреждение отсутствуют',()=>{
  const app=loadApp(true,undefined,{practiceClient:'novice',practiceOpening:3});
  app.practice('novice');
  const original=callView(app).line;
  app.tick(33);
  app.completeCall();
  assert.deepEqual(app.history()[0].timeouts,[{criterion:'C1',trustBefore:50,trustAfter:42}]);
  assert.equal(app.intervals.size,0);
  app.click('#replay');
  assert.equal(callView(app).line,original);
  assert.doesNotMatch(app.root.innerHTML,/<div class="rush">/u);
  assert.match(app.root.innerHTML,/<b id="timer">33<\/b>/u);
  assert.equal(app.intervals.size,1);

  const calm=loadApp(false,undefined,{practiceClient:'novice',practiceOpening:3});
  calm.practice('novice');
  assert.equal(callView(calm).line,original);
  for(let i=0;i<10;i++){
    assert.doesNotMatch(calm.root.innerHTML,/<div class="rush">|id="timer"/u);
    assert.equal(calm.intervals.size,0);
    calm.choose();
  }
  assert.equal(calm.history()[0].timeouts,undefined);
});

test('Таймер — отдельные события, один интервал и одна запись после обрыва', async()=>{
  const app=loadApp(true);
  app.setIdentity('Анна','Люблино');
  app.click('#shift');
  const opening=callView(app);
  app.tick(32);
  assert.equal(app.node('#timer').textContent,'1');
  app.tick(1);
  assert.equal(app.root.innerHTML.split(rushReminder).length-1,1);
  app.tick(33);
  assert.deepEqual(callView(app),opening);
  assert.equal(app.trust(),34);
  assert.equal(app.root.innerHTML.split(rushReminder).length-1,1);
  const staleTick=app.intervals.values().next().value;
  const staleClick=app.node(0).onclick;
  app.tick(99);
  assert.match(app.root.innerHTML,/ЗВОНОК 2 ИЗ 4/);
  assert.doesNotMatch(app.root.innerHTML,/<div class="rush">/u);
  assert.equal(app.trust(),50);
  assert.match(app.root.innerHTML,/<b id="timer">33<\/b>/u);
  staleTick();
  staleClick();
  const [first]=app.history();
  assert.equal(app.history().length,1);
  assert.equal(first.outcome,'hangup');
  assert.equal(first.answers.length,0);
  assert.equal(first.trust,10);
  assert.deepEqual(first.timeouts,[50,42,34,26,18].map(trustBefore=>({criterion:'C1',trustBefore,trustAfter:trustBefore-8})));
  for(let call=0;call<3;call++)for(let move=0;move<10;move++)app.choose();
  assert.equal(app.intervals.size,0);
  assert.equal(app.history().length,4);
  assert.ok(app.history().slice(1).every(record=>!('timeouts' in record)));
  assert.match(app.root.innerHTML,/Истечения времени: 5\. Этапы: C1\./);
  await app.click('#copy');
  assert.match(app.clipboard(),/Истечения времени: 5\. Этапы: C1\./);
  assert.equal(app.clipboard().split('Истечения времени').length,2);
  assert.match(app.clipboard(),/Доверие 10\/100/u);
  assert.match(app.clipboard(),/- C1 · Приветствие и имя: ответ не выбран \(тайм-аут\)\n  ↳ Звонок завершился до первой реплики менеджера\./u);
  app.click('#again');
  assert.equal(app.intervals.size,1);
  const beforeNavigation=app.intervals.values().next().value;
  app.click('profile');
  assert.equal(app.intervals.size,0);
  for(let i=0;i<33;i++)beforeNavigation();
  assert.equal(app.history().length,4);
  app.click('home');
  app.practice();
  for(let i=0;i<10;i++)app.choose();
  app.click('#replay');
  assert.equal(app.intervals.size,1);
  app.click('home');
  assert.equal(app.intervals.size,0);
});

test('В звонке звук нейтрален, оценки слышны в микроотработке',()=>{
  const app=loadApp(false);
  const tones=()=>app.tones.splice(0);
  app.setIdentity('Анна','Люблино');
  app.click('#shift');
  app.choose();assert.deepEqual(tones(),[880]);
  app.choose('soft');assert.deepEqual(tones(),[880]);
  app.click('home');app.practice();
  app.choose();assert.deepEqual(tones(),[880]);
  app.choose('soft');assert.deepEqual(tones(),[880]);
  assert.equal(app.intervals.size,0);
  app.click('home');app.practice();
  for(let i=0;i<9;i++)app.choose();
  tones();app.choose();assert.deepEqual(tones(),[523,659,784]);
  app.click('#replay');
  app.choose('rough');tones();app.choose('rough');assert.deepEqual(tones(),[440,330,220]);
  app.click('profile');
  app.click('#weakDrill');
  app.choose();assert.deepEqual(tones(),[740,980]);
  app.click('#nextDrill');app.choose('soft');assert.deepEqual(tones(),[175]);
  app.click('#nextDrill');app.click('#soundToggle');app.choose();
  assert.deepEqual(tones(),[]);
  assert.equal(app.storage.get('tf-noir-sound-v1'),'false');
  app.click('#nextDrill');
  assert.match(app.root.innerHTML,/MICRO-DRILL · ЗАВЕРШЕНО/);
});

const historyKey='tf-noir-training-v1';
const identityKey='tf-noir-identity-v1';
const legacyCall={
  type:'shift',clientId:'analyst',clientName:'Аналитик',date:'2026-11-01T09:00:00.000Z',
  outcome:'iron',trust:74,earlyPriceLeak:false,answers:[],
  result:{outcome:'iron',passed:true,total:20,earlyPriceLeak:false,scores:Object.fromEntries(Array.from({length:10},(_,i)=>['C'+(i+1),2]))}
};
const savedHistory=app=>JSON.parse(JSON.stringify(app.report.summarizeHistory(app.history())));

test('Профиль группирует две полные, одну незавершённую и одну незачтённую смену', async()=>{
  const app=loadApp(false,new Map([[historyKey,JSON.stringify([legacyCall])],[identityKey,JSON.stringify({name:'Анна',club:'Южное Бутово'})]]));
  app.click('#shift');
  app.completeCall();
  app.report.saveIdentity({name:'Дмитрий',club:'Люблино'});
  for(let i=0;i<3;i++)app.completeCall();
  const first=app.history().slice(1,5);
  assert.equal(new Set(first.map(record=>record.shiftId)).size,1);
  assert.ok(first[0].shiftId);
  assert.deepEqual(first.map(record=>record.shiftCallIndex),[1,2,3,4]);
  assert.ok(first.every(record=>record.shiftSize===4 && record.identity.name==='Анна'&&record.identity.club==='Южное Бутово'));
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Анна · Клуб: Южное Бутово/);
  assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/);
  app.click('#profile');
  assert.match(app.root.innerHTML,/<b>1<\/b><span>ЗАВЕРШЁННЫЕ СМЕНЫ/);
  assert.equal(savedHistory(app).shiftCalls-savedHistory(app).legacyShiftCalls,4);

  app.click('home');
  app.setIdentity('Дмитрий','Люблино');
  app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  const second=app.history().slice(5,9);
  assert.ok(second.every(record=>record.shiftId===second[0].shiftId && record.identity.name==='Дмитрий'));
  assert.notEqual(second[0].shiftId,first[0].shiftId);
  assert.match(app.root.innerHTML,/>80<small> \/ 80/);
  app.click('#profile');
  assert.match(app.root.innerHTML,/<b>1<\/b><span>ЗАВЕРШЁННЫЕ СМЕНЫ/);
  assert.match(app.root.innerHTML,/Менеджер: Дмитрий · Клуб: Люблино/u);
  app.click('scope-all');
  assert.match(app.root.innerHTML,/<b>2<\/b><span>ЗАВЕРШЁННЫЕ СМЕНЫ/);
  assert.equal(savedHistory(app).shiftCalls-savedHistory(app).legacyShiftCalls,8);
  app.click('home');
  app.click('#shift');
  app.completeCall();app.completeCall();
  app.click('profile');
  const partial=app.history().slice(9);
  assert.equal(partial.length,2);
  assert.equal(partial[0].shiftId,partial[1].shiftId);
  assert.deepEqual(savedHistory(app),{completedShifts:2,passedShifts:2,incompleteShifts:1,shiftCalls:11,legacyShiftCalls:1,practices:0});
  assert.match(app.root.innerHTML,/<b>11<\/b><span>ВСЕГО ПОПЫТОК/);
  assert.match(app.root.innerHTML,/Звонки рабочих смен — 11.*Незавершённые смены — 1/);
  assert.match(app.root.innerHTML,/Старые звонки без привязки к смене — 1/);
  app.click('home');app.click('#shift');
  app.choose('rough');app.choose('rough');
  assert.match(app.root.innerHTML,/ЗВОНОК 2 ИЗ 4/);
  for(let i=0;i<3;i++)app.completeCall();
  const mixed=app.history().slice(11);
  assert.equal(mixed.length,4);
  assert.equal(mixed[0].outcome,'hangup');
  assert.notEqual(mixed[0].shiftId,partial[0].shiftId);
  assert.ok(mixed.every(record=>record.shiftId===mixed[0].shiftId));
  assert.match(app.root.innerHTML,/>60<small> \/ 80/);
  assert.match(app.root.innerHTML,/НЕ ЗАСЧИТАНО/);
  assert.deepEqual(savedHistory(app),{completedShifts:3,passedShifts:2,incompleteShifts:1,shiftCalls:15,legacyShiftCalls:1,practices:0});
  assert.deepEqual(app.history()[0],legacyCall);
});

test('Исторический отчёт использует снимок идентификации, фильтры сохраняют старую историю', async()=>{
  const storage=new Map([[historyKey,JSON.stringify([legacyCall])]]);
  const app=loadApp(false,storage);
  app.setIdentity('Анна','Южное Бутово');
  app.practice();app.completeCall();
  app.click('home');app.setIdentity('Дмитрий','Люблино');
  app.practice();app.completeCall();
  const [old,first,second]=app.history();
  assert.deepEqual(first.identity,{name:'Анна',club:'Южное Бутово'});
  assert.deepEqual(second.identity,{name:'Дмитрий',club:'Люблино'});
  assert.ok([first,second].every(record=>record.type==='practice' && !('shiftId' in record)));
  assert.match(app.report.text(first),/Менеджер: Анна\nКлуб: Южное Бутово/);
  assert.match(app.report.text(second),/Менеджер: Дмитрий\nКлуб: Люблино/);
  assert.match(app.report.text(old),/Менеджер: не указан\nКлуб: не указан/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Дмитрий\nКлуб: Люблино/);
  app.click('#replay');app.completeCall();
  assert.equal(app.history().at(-1).type,'practice');
  assert.equal(app.history().at(-1).shiftId,undefined);

  const reloaded=loadApp(false,storage);
  reloaded.click('profile');
  assert.deepEqual(reloaded.history()[0],legacyCall);
  assert.equal(reloaded.report.profile('all')[0].total,4);
  assert.equal(reloaded.report.profile('shift')[0].total,1);
  assert.equal(reloaded.report.profile('practice')[0].total,3);
  assert.match(reloaded.root.innerHTML,/<b>2<\/b><span>ВСЕГО ПОПЫТОК/u);
  assert.doesNotMatch(reloaded.root.innerHTML,/Старые звонки без привязки к смене/u);
  reloaded.click('scope-all');
  assert.match(reloaded.root.innerHTML,/<b>4<\/b><span>ВСЕГО ПОПЫТОК/u);
  for(const filter of ['shift','practice','all']){
    reloaded.click('filter-'+filter);
    assert.match(reloaded.root.innerHTML,new RegExp('data-filter="'+filter+'" class="selected"'));
  }
  reloaded.click('#weakDrill');
  for(let i=0;i<3;i++){reloaded.choose();reloaded.click('#nextDrill')}
  assert.equal(reloaded.history().length,4);
  reloaded.click('#toProfile');
  reloaded.click('#clear');
  assert.deepEqual(reloaded.history(),[]);
  assert.equal(storage.has(historyKey),false);
  assert.equal(storage.has(identityKey),true);
});

test('Повторный порядковый номер не заменяет пропущенный звонок',()=>{
  const app=loadApp(false);
  const group=[1,2,2,4].map(shiftCallIndex=>({...legacyCall,shiftId:'duplicate',shiftSize:4,shiftCallIndex}));
  assert.equal(app.report.summarizeHistory(group).incompleteShifts,1);
  assert.equal(app.report.summarizeHistory(group).completedShifts,0);
  assert.equal(app.report.summarizeHistory([...group,{...group[0],shiftCallIndex:3}]).completedShifts,1);
});

test('При отказе записи итог, разбор, отчёт и переигрывание берутся из текущего звонка',async()=>{
  const old={...legacyCall,type:'practice',clientId:'driver',clientName:'СТАРЫЙ КЛИЕНТ',identity:{name:'Старый менеджер',club:'Старый клуб'}};
  const raw=JSON.stringify([old]);
  const storage=new Map([[historyKey,raw]]);
  const app=loadApp(false,storage,{beforeWrite:key=>{
    if(key===historyKey)throw Object.assign(new Error('quota'),{name:'QuotaExceededError'});
  }});
  app.setIdentity('Анна','Южное Бутово');
  app.practice();app.completeCall();
  assert.match(app.root.innerHTML,/>20<small> \/ 20/);
  assert.match(app.root.innerHTML,/Душный скептик \/ Аналитик/);
  assert.match(app.root.innerHTML,/Результат не удалось сохранить в историю браузера/);
  assert.doesNotMatch(app.root.innerHTML,/СТАРЫЙ КЛИЕНТ/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Менеджер: Анна\nКлуб: Южное Бутово/);
  assert.match(app.clipboard(),/Душный скептик \/ Аналитик[\s\S]*Результат: 20\/20/);
  assert.doesNotMatch(app.clipboard(),/Старый менеджер|СТАРЫЙ КЛИЕНТ/);
  app.click('#replay');
  assert.match(app.root.innerHTML,/ДУШНЫЙ СКЕПТИК \/ АНАЛИТИК/);
  for(let i=0;i<7;i++)app.choose();
  app.choose(answer=>answer.earlyLeakKind==='price');
  app.choose();app.choose();
  assert.match(app.root.innerHTML,/Что ты выбрал:[\s\S]*89 100/);
  await app.click('#copy');
  assert.match(app.clipboard(),/Результат: 18\/20[\s\S]*ранняя утечка цены: да/i);
  assert.equal(storage.get(historyKey),raw);
  assert.match(app.report.text(old),/Менеджер: Старый менеджер\nКлуб: Старый клуб/);
});

test('Частичный и полный отказ записи смены сохраняют фактический итог и состав отчёта',async()=>{
  let failure='second';
  const attempted=[];
  const storage=new Map([[historyKey,JSON.stringify([legacyCall])]]);
  const app=loadApp(false,storage,{beforeWrite:(key,value)=>{
    if(key!==historyKey)return;
    const record=JSON.parse(value).at(-1);
    attempted.push(record.shiftId);
    if(failure==='all'||(failure==='second'&&record.shiftCallIndex===2))throw new Error('write failed');
  }});
  app.setIdentity('Анна','Люблино');
  app.click('#shift');
  const play=()=>{for(let i=0;i<4;i++)app.completeCall()};
  const check=async count=>{
    assert.match(app.root.innerHTML,/>80<small> \/ 80/);
    assert.match(app.root.innerHTML,/outcome good/);
    assert.equal((app.root.innerHTML.match(/<strong>20\/20<\/strong>/g)||[]).length,4);
    await app.click('#copy');
    const sections=app.clipboard().split('\n\n');
    assert.equal(sections.length,6);
    for(let i=1;i<=4;i++)assert.match(sections[i],new RegExp('^'+i+'\\. .+ — 20/20 \\(зачтено\\)\\nЖелезная запись · Доверие \\d+/100$','u'));
    assert.match(app.clipboard(),/Итого: 80\/80 · смена зачтена/);
    if(count){
      assert.ok(app.root.innerHTML.includes('Не удалось сохранить в историю '+count+' из 4 звонков'));
      assert.match(sections[5],new RegExp('^Не сохранено в истории браузера: '+count+' из 4 звонков\\.\\nСимулятор «Ночная смена» · Автор: Павел Аринин$','u'));
    }else{
      assert.doesNotMatch(app.root.innerHTML,/Не удалось сохранить в историю/);
      assert.doesNotMatch(app.clipboard(),/Не сохранено в истории/);
    }
  };
  play();await check(1);
  assert.deepEqual(app.history().slice(1).map(record=>record.shiftCallIndex),[1,3,4]);
  assert.equal(savedHistory(app).completedShifts,0);
  assert.equal(savedHistory(app).incompleteShifts,1);
  app.click('#again');
  failure='all';
  play();await check(4);
  assert.equal(app.history().length,4);
  app.click('#again');
  failure=null;
  play();await check(0);
  assert.equal(app.history().length,8);
  assert.equal(savedHistory(app).completedShifts,1);
  assert.deepEqual(app.history()[0],legacyCall);
  assert.equal(new Set(attempted).size,3);
});

test('Недоступная или повреждённая история не перезаписывается',()=>{
  for(const [raw,readError] of [[JSON.stringify([legacyCall]),'SecurityError'],['[{',null],['{}',null],['',null]]){
    const storage=new Map([[historyKey,raw]]);
    let writes=0;
    const app=loadApp(false,storage,{
      beforeRead:key=>{if(key===historyKey&&readError)throw Object.assign(new Error('read blocked'),{name:readError})},
      beforeWrite:key=>{if(key===historyKey)writes++}
    });
    app.practice();app.completeCall();
    assert.match(app.root.innerHTML,/>20<small> \/ 20/);
    assert.match(app.root.innerHTML,/Результат не удалось сохранить/);
    assert.equal(storage.get(historyKey),raw);
    assert.equal(writes,0);
  }
});

test('Подтверждение копирования зависит от результата API, при отказе выделяется ручной отчёт',async()=>{
  const rejected=async()=>{throw new Error('Clipboard denied')};
  const cases=[
    [{},true],
    [{clipboardUnavailable:true,fallback:()=>true},true],
    [{clipboard:rejected,fallback:()=>true},true],
    [{clipboardUnavailable:true},false],
    [{clipboard:rejected,fallback:()=>false},false],
    [{clipboard:rejected,fallback:()=>{throw new Error('copy failed')}},false]
  ];
  for(const [faults,copied] of cases){
    const app=loadApp(false,undefined,faults);
    app.practice();app.completeCall();
    await app.click('#copy');
    assert.equal(app.temporaryFields.size,0);
    assert.equal(app.node('#copy').disabled,false);
    assert.equal(app.node('#copy').textContent.includes('Отчёт скопирован'),copied);
    assert.equal(app.node('#manualReport').hidden,copied);
    const text=copied?app.clipboard():app.node('#reportText').value;
    assert.match(text,/Результат: 20\/20/);
    assert.match(text,/Автор: Павел Аринин/);
    assert.match(text,/обязательные этапы C4, C9, C10 закрыты/);
    if(!copied)assert.equal(app.node('#reportText').selected,true);
  }
});

test('После обрыва и отказа записи ручной отчёт содержит текущие тайм-ауты',async()=>{
  const app=loadApp(true,undefined,{
    beforeWrite:key=>{if(key===historyKey)throw new Error('write unavailable')},
    clipboardUnavailable:true
  });
  app.practice();app.tick(165);
  assert.match(app.root.innerHTML,/клиент бросил трубку/);
  await app.click('#copy');
  assert.match(app.node('#reportText').value,/Результат: 0\/20[\s\S]*hangup/);
  assert.match(app.node('#reportText').value,/Истечения времени: 5\. Этапы: C1\./);
  assert.equal(app.history().length,0);
});

test('Разбор C8 показывает пример для озвученного барьера, а отчёт указывает пропуск C8',async()=>{
  for(const [opening,pattern] of [[0,/отдельная рекуррентная карта/iu],[3,/банковскую рассрочку/iu]]){
    const app=loadApp(false,undefined,{practiceClient:'novice',practiceOpening:opening});
    app.practice('novice');
    for(let i=0;i<8;i++) app.choose();
    app.choose('rough');
    app.choose();
    const quote=app.root.innerHTML.match(/class="review-quote">([^<]+)/u)?.[1];
    assert.match(quote,pattern);
    await app.click('#copy');
    assert.match(app.clipboard(),/18\/20/u);
    assert.match(app.clipboard(),/провалы \(0\/2\): C8/u);
  }
});

test('Отмена выхода сохраняет звонок и интервал, подтверждение сохраняет только завершённые звонки',()=>{
  for(const pressure of [false,true]) for(const shift of [false,true]){
    let allow=false;
    const app=loadApp(pressure,undefined,{confirm:message=>{
      assert.match(message,/Прервать текущий звонок/);
      assert.equal(message.includes('смена останется незавершённой'),shift);
      return allow;
    }});
    if(shift){app.setIdentity('Анна','Люблино');app.click('#shift');app.completeCall()}else app.practice();
    for(let i=0;i<4;i++)app.choose();
    if(pressure)app.tick(3);
    const html=app.root.innerHTML,stage=app.stage(),timer=[...app.intervals.keys()];
    app.click('home');
    assert.equal(app.root.innerHTML,html);
    assert.equal(app.stage(),stage);
    assert.deepEqual([...app.intervals.keys()],timer);
    if(pressure){app.tick(1);assert.equal(app.node('#timer').textContent,'29')}
    allow=true;app.click('profile');
    assert.match(app.root.innerHTML,/СТАТИСТИКА ТРЕНАЖЁРА/);
    assert.equal(app.intervals.size,0);
    assert.equal(app.history().length,shift?1:0);
    assert.equal(savedHistory(app).incompleteShifts,shift?1:0);
  }
});
test('Микроотработка показывает выбранный движком эталон для каждого критерия и гостя',()=>{
  for(const id of ['analyst','driver','woman','novice'])for(let i=1;i<=10;i++){
    const app=loadApp(false);
    const guest=app.data.clients.find(c=>c.id===id);
    app.engine.mix=()=>[guest,...app.data.clients.filter(c=>c!==guest)];
    app.setIdentity('Павел','Клуб 1');app.click('profile');app.click('drill-C'+i);
    const right=app.stage().answers.find(a=>a.events.includes('C'+i));
    const expected=right.text.replaceAll('Анастасия','Павел').replaceAll('Южное Бутово','Клуб 1');
    app.choose('soft');assert.ok(app.root.innerHTML.includes('<q>'+expected+'</q>'));
  }
});

test('F-02: ошибки C6 с равным штрафом получают разные объяснения на экране и в отчёте',async()=>{
  for(const [kind,word] of [['offTarget','другое направление'],['evasion','Подбор оставлен гостю']]){
    const app=loadApp(false,undefined,{practiceOpening:3});
    app.practice();
    for(let i=0;i<5;i++)app.choose();
    const option=app.stage().answers.find(a=>a.c6Error===kind);
    assert.equal(option.delta,-8);
    app.choose(a=>a===option);
    for(let i=0;i<4;i++)app.choose();
    await app.click('#copy');
    for(const text of [app.root.innerHTML,app.clipboard()])assert.ok(text.includes(word));
    const record=app.history()[0];
    delete record.answers.find(a=>a.criterion==='C6').c6Error;
    assert.match(app.report.text(record),/недостаточно данных для определения типа ошибки C6/u);
  }
});

test('F-02: тайм-аут до ответа отделён от недостигнутых этапов и от ценового нарушения',async()=>{
  const app=loadApp(true);app.practice();app.tick(33*5);
  await app.click('#copy');
  for(const text of [app.root.innerHTML,app.clipboard()]){
    assert.match(text,/до первой реплики|Этап показан, ответ не выбран/u);
    assert.equal(text.split('До этих этапов звонок не дошёл').length,2);
  }
  assert.equal((app.root.innerHTML.match(/class="review-card"/g)||[]).length,1);
  const record=app.history()[0];
  record.answers=[{criterion:'C1',text:'89.100 рублей',earlyLeakTriggered:true}];
  delete record.timeouts;
  const f=app.report.feedback(record);
  assert.equal(f.unreached[0],'C2');
  assert.match(f.price,/запрещённая годовая цена.*−8.*не засчитывается/u);
});

test('F-02: итог микроотработки соответствует трём фактическим ответам',()=>{
  for(const [count,title] of [[0,'Стоит повторить этап'],[2,'Часть ответов по стандарту'],[3,'Все ответы по стандарту']]){
    const app=loadApp(false);app.click('profile');app.click('drill-C6');
    for(let i=0;i<3;i++){app.choose(i<count?'correct':'soft');app.click('#nextDrill')}
    assert.ok(app.root.innerHTML.includes(count+' из 3'));
    assert.ok(app.root.innerHTML.includes(title));
  }
});

test('Рабочая смена требует имя и клуб и снимает ошибку после ввода',()=>{
  for(const [name,club,first] of [['','Люблино','#managerName'],['Анна','','#managerClub'],['  ','  ','#managerName']]){
    const app=loadApp(true);
    assert.doesNotMatch(app.root.innerHTML,/datalist|pilotClubs/iu);
    assert.match(app.root.innerHTML,/id="shiftIdentityError"[^>]*role="alert"/u);
    app.setIdentity(name,club);
    app.click('#shift');
    assert.equal(app.stage(),undefined);
    assert.equal(app.intervals.size,0);
    assert.equal(app.node(first).focused,true);
    assert.equal(app.node(first).getAttribute('aria-invalid'),'true');
    assert.match(app.node('#shiftIdentityError').textContent,/укажите имя менеджера и клуб/u);
    app.setIdentity(' Анна ',' Другой клуб ');
    assert.equal(app.node(first).getAttribute('aria-invalid'),null);
    assert.equal(app.node('#shiftIdentityError').textContent,'');
    app.click('#shift');
    assert.equal(app.stage().criterion,'C1');
    assert.equal(app.intervals.size,1);
  }
});

test('В смене доверие скрыто после ответов и тайм-аута, в тренировке шкала работает без идентификации',()=>{
  const shift=loadApp(true);
  shift.setIdentity('Анна','Чебоксары');shift.click('#shift');
  for(const action of [()=>{},()=>shift.choose(),()=>shift.choose('rough'),()=>shift.tick(33)]){
    action();
    assert.doesNotMatch(shift.root.innerHTML,/class="trust\b|trust-up|trust-down/u);
    assert.match(shift.root.innerHTML,/РАБОЧАЯ СМЕНА · ОЦЕНКА ПОСЛЕ ЗАВЕРШЕНИЯ/u);
  }
  assert.match(shift.root.innerHTML,/class="rush"/u);
  const practice=loadApp(true);
  practice.practice();
  assert.equal(callView(practice).trust,50);
  assert.match(practice.root.innerHTML,/class="trust /u);
  practice.choose();practice.choose();
  const before=callView(practice).trust;
  assert.ok(before>50);
  assert.match(practice.root.innerHTML,/trust-up/u);
  practice.tick(33);
  assert.equal(callView(practice).trust,before-8);
  assert.match(practice.root.innerHTML,/trust-down/u);
});

test('Персональный профиль нормализует имя и клуб и считает средний балл и слабый критерий по вкладке',()=>{
  const call=(identity,total,weak,type='practice')=>({
    ...legacyCall,type,identity,result:{...legacyCall.result,total,scores:{...legacyCall.result.scores,[weak]:0}}
  });
  const anna={name:'Анна',club:'Южное Бутово'};
  const annaOther={name:'Анна',club:'Люблино'};
  const colleague={name:'Марина',club:'Южное Бутово'};
  const rows=[
    call(anna,18,'C4','shift'),
    call({name:'  анна  ',club:'Южное  бутово'},17,'C7'),
    call(annaOther,12,'C3'),call(colleague,19,'C5'),legacyCall,
    call({name:'Анна',club:''},8,'C1')
  ];
  const storage=new Map([[historyKey,JSON.stringify(rows)]]);
  const app=loadApp(false,storage);
  function check(count,score,weak){
    assert.ok(app.root.innerHTML.includes('<b>'+count+'</b><span>ВСЕГО ПОПЫТОК'));
    assert.ok(app.root.innerHTML.includes('<b>'+score+'</b><span>СРЕДНИЙ БАЛЛ'));
    if(weak)assert.ok(app.root.innerHTML.includes('id="weakDrill" data-criterion="'+weak+'"'));
  }
  app.click('profile');check(0,'—');
  assert.match(app.root.innerHTML,/Укажите имя менеджера и клуб/u);
  assert.doesNotMatch(app.root.innerHTML,/id="clear"|Старые звонки/u);
  app.click('scope-all');check(6,'15.7/20');
  assert.match(app.root.innerHTML,/Старые звонки без привязки к смене — 2/u);
  app.click('home');app.setIdentity(anna.name,anna.club);app.click('profile');app.click('scope-personal');
  check(2,'17.5/20','C4');
  app.click('filter-practice');check(2,'17/20','C7');
  app.click('filter-shift');check(2,'18/20','C4');
  app.click('home');app.setIdentity(annaOther.name,annaOther.club);app.click('profile');
  check(1,'—');
  app.click('filter-all');check(1,'12/20','C3');
  app.click('home');app.setIdentity(colleague.name,colleague.club);app.click('profile');
  check(1,'19/20','C5');
  assert.equal(app.history().length,6);
});

test('Очистка истории учитывает область и сохраняет данные при сбоях',()=>{
  const anna={name:'Анна',club:'Люблино'};
  const mine={...legacyCall,identity:{name:' АННА ',club:'люблино'}};
  const otherClub={...legacyCall,identity:{name:'Анна',club:'Чебоксары'}};
  const otherPerson={...legacyCall,identity:{name:'Марина',club:'Люблино'}};
  const original=JSON.stringify([mine,otherClub,otherPerson,legacyCall]);
  let confirmDelete=false,fail=false;
  const prompts=[];
  const storage=new Map([[historyKey,original],[identityKey,JSON.stringify(anna)]]);
  const app=loadApp(false,storage,{
    confirm:message=>{prompts.push(message);return confirmDelete},
    beforeWrite:key=>{if(fail&&key===historyKey)throw Error('write failed')}
  });
  app.click('profile');app.click('#clear');
  assert.match(prompts.at(-1),/только.*Анна.*Люблино/u);
  assert.equal(storage.get(historyKey),original);
  confirmDelete=true;fail=true;app.click('#clear');
  assert.equal(storage.get(historyKey),original);
  assert.match(app.node('#historyError').textContent,/Не удалось очистить/u);
  fail=false;app.click('#clear');
  assert.deepEqual(app.history(),[otherClub,otherPerson,legacyCall]);
  assert.doesNotMatch(app.root.innerHTML,/id="clear"/u);
  app.click('scope-all');
  storage.set(historyKey,'{broken');
  app.click('#clear');
  assert.match(prompts.at(-1),/всех сотрудников в этом браузере/u);
  assert.equal(storage.get(historyKey),'{broken');
  storage.set(historyKey,original);
  app.click('#clear');
  assert.equal(storage.has(historyKey),false);
  assert.equal(storage.has(identityKey),true);
});

const transcriptBlocks=app=>[...app.root.innerHTML.matchAll(/<details class="transcript"([^>]*)>([\s\S]*?)<\/details>/gu)];

test('Эталонная тренировка показывает свёрнутый диалог с персонализацией и итоговым доверием',()=>{
  const app=loadApp(false,undefined,{practiceOpening:1});
  app.setIdentity('Марина','Тестовый клуб');app.practice();app.completeCall();
  const [record]=app.history();
  assert.equal(record.result.total,20);
  assert.doesNotMatch(app.root.innerHTML,/class="miss-review"/u);
  const blocks=transcriptBlocks(app);
  assert.equal(blocks.length,1);
  const [,attrs,dialogue]=blocks[0];
  assert.equal(attrs,'');
  assert.match(dialogue,/<summary>Стенограмма звонка — раскрыть диалог<\/summary>/u);
  assert.ok(dialogue.includes(record.contextPrompt));
  assert.match(dialogue,/Менеджер:<\/b> [^<]*Тестовый клуб[^<]*Марина|Менеджер:<\/b> [^<]*Марина[^<]*Тестовый клуб/u);
  assert.ok(dialogue.includes(record.answers[0].reply));
  assert.equal((dialogue.match(/>Стандарт</gu)||[]).length,10);
  assert.ok(dialogue.includes('Итог: Железная запись · Доверие: '+record.trust+'/100'));
});

test('Стенограмма размечает ошибку, ценовое нарушение и тайм-аут этапа отдельно от разбора и отчёта',async()=>{
  const app=loadApp(true,undefined,{practiceOpening:1});
  app.practice();
  for(let i=0;i<7;i++)app.choose();
  assert.equal(app.stage().criterion,'C7');
  app.tick(33);
  app.choose(a=>app.data.quotesAnnualPrice(a.text));
  app.choose();app.choose();
  const [record]=app.history();
  assert.ok(record.answers.find(a=>a.criterion==='C7').earlyLeakTriggered);
  assert.match(app.root.innerHTML,/<\/details><details class="transcript">/u);
  const [,attrs,dialogue]=transcriptBlocks(app)[0];
  assert.equal(attrs,'');
  assert.match(dialogue,/C7 · Тайм-аут[\s\S]*?<b>C7<\/b>[\s\S]*?>Ошибка<[\s\S]*?>Ценовое нарушение</u);
  await app.click('#copy');
  assert.match(app.clipboard(),/ранняя утечка цены: да/u);
  assert.doesNotMatch(app.clipboard(),/Стенограмма|Итог: .*Доверие:/u);
  assert.ok(!app.clipboard().includes(record.answers[0].reply));
});

test('Стенограмма сохраняет стартовую реплику при обрыве на C1 до первого ответа',()=>{
  const app=loadApp(true,undefined,{practiceOpening:1});
  app.practice();app.tick(33*5);
  const [record]=app.history();
  assert.equal(record.outcome,'hangup');
  assert.equal(record.answers.length,0);
  const [,attrs,dialogue]=transcriptBlocks(app)[0];
  assert.equal(attrs,'');
  assert.ok(dialogue.includes(record.contextPrompt));
  assert.equal((dialogue.match(/C1 · Тайм-аут/gu)||[]).length,5);
  assert.doesNotMatch(dialogue,/Менеджер:/u);
  assert.match(dialogue,/Итог: Слив · клиент бросил трубку · Доверие: 10\/100/u);
});

test('Полная смена показывает четыре независимые свёрнутые стенограммы под итогами звонков',()=>{
  const app=loadApp(false);
  app.setIdentity('Анна','Люблино');app.click('#shift');
  for(let i=0;i<4;i++)app.completeCall();
  assert.match(app.root.innerHTML,/80<small> \/ 80/u);
  const blocks=transcriptBlocks(app);
  assert.equal(blocks.length,4);
  const rows=app.history();
  assert.equal(new Set(rows.map(r=>r.clientName)).size,4);
  blocks.forEach(([,attrs,dialogue],index)=>{
    assert.equal(attrs,'');
    assert.ok(dialogue.startsWith('<summary>'+rows[index].clientName+' · стенограмма звонка</summary>'));
  });
  assert.equal((app.root.innerHTML.match(/class="shift-call-detail"/gu)||[]).length,4);
});

test('Профиль всего браузера открывается с неполной записью и сохраняет историю',()=>{
  const raw=JSON.stringify([{type:'shift',result:{}},legacyCall]);
  const storage=new Map([[historyKey,raw]]);
  const app=loadApp(false,storage);
  app.click('profile');
  app.click('scope-all');
  assert.match(app.root.innerHTML,/<b>2<\/b><span>ВСЕГО ПОПЫТОК/u);
  assert.match(app.root.innerHTML,/<b>20\/20<\/b><span>СРЕДНИЙ БАЛЛ/u);
  assert.equal(app.report.profile('shift')[0].total,1);
  assert.equal(storage.get(historyKey),raw);
});

test('Профиль исключает этапы после обрыва и учитывает достигнутый этап с тайм-аутом',()=>{
  const app=loadApp(true,undefined,{practiceOpening:1});
  app.practice();app.choose();app.tick(33*5);
  const [interrupted]=app.history();
  assert.equal(interrupted.outcome,'hangup');
  assert.equal(interrupted.timeouts.at(-1).criterion,'C2');
  const raw=app.storage.get(historyKey);
  const attempts=()=>app.report.profile('practice');
  const stat=id=>attempts().find(c=>c.id===id);
  assert.equal(stat('C1').total,1);
  assert.equal(stat('C2').total,1);
  assert.equal(stat('C2').done,0);
  assert.equal(stat('C3').total,0);
  app.click('#profile');app.click('scope-all');
  assert.match(app.root.innerHTML,/data-drill="C3"[^]*?<b>—<\/b>/u);
  assert.equal(app.storage.get(historyKey),raw);

  app.click('home');app.practice();app.completeCall();
  assert.equal(stat('C2').rate,50);
  assert.equal(stat('C3').total,1);
  assert.equal(stat('C3').rate,100);
});

test('Отчёт полной смены содержит персонализированную реплику по критерию с нулём',async()=>{
  const app=loadApp(false,undefined,{practiceOpening:1});
  app.engine.mix=list=>[...list];
  app.setIdentity('Марина','Люблино');app.click('#shift');
  const failed=app.stage().answers.find(a=>!a.events.includes('C1')&&a.text.includes('Анастасия'));
  assert.ok(failed);
  app.choose(a=>a.id===failed.id);
  for(let i=1;i<10;i++)app.choose();
  for(let i=1;i<4;i++)app.completeCall();
  assert.equal(app.history()[0].result.scores.C1,0);
  await app.click('#copy');
  const personalized=failed.text.replaceAll('Анастасия','Марина').replaceAll('Южное Бутово','Люблино');
  assert.ok(app.clipboard().includes('- C1 · Приветствие и имя: «'+personalized+'»\n  ↳ '));
  assert.equal((app.clipboard().match(/^- /gmu)||[]).length,1);
  assert.doesNotMatch(app.clipboard(),/Выбранная реплика:|ранняя утечка цены: нет|провалы \(0\/2\)/u);
  assert.match(app.clipboard(),/Автор: Павел Аринин/u);
});

test('Массовые ошибки и обрыв по тайм-ауту сохраняют реплики и порядок ходов в отчёте смены',async()=>{
  const app=loadApp(true);
  app.engine.mix=list=>[...list];
  const start=app.engine.start;
  app.engine.start=(client,mode)=>start(client,mode,0);
  app.setIdentity('Марина','Люблино');
  app.click('#shift');
  app.choose(answer=>!answer.events.length&&answer.text.includes('Анастасия'));
  app.choose(answer=>app.data.quotesAnnualPrice(answer.text));
  assert.equal(app.stage().criterion,'C3');
  while(!app.history().length)app.tick(33);

  for(let call=1;call<4;call++){
    for(let i=0;i<5;i++)app.choose();
    while(app.history().length===call){
      const option=app.stage().answers.filter(answer=>!answer.events.length&&!answer.rough)
        .sort((a,b)=>b.delta-a.delta||a.id.localeCompare(b.id))[0];
      assert.ok(option);
      app.choose(answer=>answer===option);
    }
  }

  await app.click('#copy');
  const records=app.history();
  const report=app.clipboard();
  const [header,...sections]=report.split('\n\n');
  const footer=sections.pop();
  assert.equal(sections.length,4);
  const total=records.reduce((sum,call)=>sum+call.result.total,0);
  assert.equal(header,`ТФ — ОТЧЁТ ПО СМЕНЕ\nМенеджер: Марина · Клуб: Люблино\nИтого: ${total}/80 · смена не зачтена`);
  assert.equal(footer,'Симулятор «Ночная смена» · Автор: Павел Аринин');
  assert.equal(sections[0].split('\n')[0],'1. Душный скептик / Аналитик — 0/20 (не зачтено)');
  const title=id=>app.data.checklist.find(criterion=>criterion.id===id).title;
  assert.ok(sections[0].includes('Не закрыты обяз.: '+['C4','C9','C10'].map(id=>id+' ('+title(id)+')').join(', ')+' · Истечения времени:'));
  assert.ok(sections[0].includes('- C3 · '+title('C3')+': ответ не выбран (тайм-аут)'));
  assert.match(sections[0],/- C3 · [^\n]+: ответ не выбран \(тайм-аут\)\n  ↳ Этап показан, ответ не выбран: время истекло\.\n⚠ Названа запрещённая годовая цена 89 100\./u);
  assert.ok(sections[0].endsWith('Не пройдено этапов: '+app.report.feedback(records[0]).unreached.length+'.'));
  assert.doesNotMatch(report,/ранняя утечка цены:|провалы \(0\/2\)|Анастасия|Южное Бутово/u);

  let quotedMoves=0;
  records.forEach((call,index)=>{
    const expected=call.answers.filter(answer=>call.result.scores[answer.criterion]===0)
      .map(answer=>`- ${answer.criterion} · ${title(answer.criterion)}: «${answer.text.replaceAll('Анастасия','Марина').replaceAll('Южное Бутово','Люблино')}»`);
    const actual=sections[index].split('\n').filter(line=>/^- C\d+ · [^\n]+: «/u.test(line));
    assert.deepEqual(actual,expected);
    quotedMoves+=expected.length;
  });
  assert.ok(quotedMoves>=12);
  assert.match(sections[1],/- C6 · [^\n]+: «[^\n]+»\n  ↳ [^\n]+\n- C9 · [^\n]+: «[^\n]+»\n- C7 · [^\n]+: «/u);
});

test('Свободная тренировка без клуба показывает название сети один раз',()=>{
  const app=loadApp(false);
  app.practice();
  assert.match(app.root.innerHTML,/Территория Фитнеса, менеджер/u);
  assert.doesNotMatch(app.root.innerHTML,/Южное Бутово|Территория Фитнеса Территория Фитнеса/u);
});
