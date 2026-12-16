const SUPABASE_URL='https://qfkpguzgasxpldvpyjlr.supabase.co';
const SUPABASE_KEY='sb_publishable_JiaTb-vumn1bRVXA_od93g_Ei5qsnRt';
const API_HEADERS={
  apikey:SUPABASE_KEY,
  Authorization:`Bearer ${SUPABASE_KEY}`,
  'Content-Type':'application/json'
};
let sessions=[];
let selectedDayKey='tue';
let selectedClassKey='';
let selectedSessionIds=new Set();
let calendarMonth='';
let classChosen=false;
let selectedPass='single';
const trackedClassOptions=new Set();

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
const bangkokParts=value=>new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Bangkok',weekday:'short',day:'numeric',month:'long',year:'numeric',
  hour:'2-digit',minute:'2-digit',hour12:false
}).formatToParts(new Date(value)).reduce((a,p)=>(a[p.type]=p.value,a),{});
const dateKey=value=>{const p=bangkokParts(value);return `${p.year}-${String(p.month).toLowerCase()}-${String(p.day).padStart(2,'0')}`};
const ymd=value=>{const p=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).reduce((a,x)=>(a[x.type]=x.value,a),{});return `${p.year}-${p.month}-${p.day}`};
const dayKey=value=>({Mon:'mon',Tue:'tue',Wed:'wed',Sat:'sat',Sun:'sun'})[bangkokParts(value).weekday]||'tue';
const nextDay=value=>new Date(new Date(value).getTime()+86400000).toISOString();
const isPoi=item=>String(item.title||'').toLowerCase().includes('poi');
const isPrivate=item=>item?.activity_type==='private'||String(item?.title||'').toLowerCase().includes('private lesson');
const privatePrice=count=>1000+500*Number(count);
const classDate=value=>{
  const p=bangkokParts(value);
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}`;
};
const classTime=(start,end)=>{
  const a=bangkokParts(start),b=bangkokParts(end);
  return `${a.hour}:${a.minute}–${b.hour}:${b.minute}`;
};
const price=value=>value===0?'Free':`${Number(value).toLocaleString('en-US')} THB`;
const analyticsClassId=(name,age='')=>`${name||'class'}-${age}`
  .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
const classAnalytics=item=>({
  class_name:item?.title||'Unknown class',
  age_group:item?.age_group||'',
  content_id:analyticsClassId(item?.title,item?.age_group),
  content_type:'class'
});
function pricingFor(item,count){
  const adult=String(item.age_group||'').toLowerCase().includes('adult')||String(item.title||'').toLowerCase().includes('adult');
  const single=Number(item.price_thb),five=adult?1800:1600,ten=adult?3500:2900;
  if(isPoi(item))return {total:single*count,clips:count,label:'Workshop price',adult:false,single,five:0,ten:0,regular:single*count};
  let best={total:single*count,clips:count,label:'Regular price'};
  for(let tens=0;tens<=Math.ceil(count/10)+1;tens++)for(let fives=0;fives<=2;fives++)for(let singles=0;singles<=count;singles++){
    const clips=tens*10+fives*5+singles;if(clips<count)continue;
    const total=tens*ten+fives*five+singles*single;
    if(total<best.total)best={total,clips,label:tens?`${tens*10}-Class Pass`:fives?`${fives*5}-Class Pass`:'Regular price'};
  }
  return {...best,adult,single,five,ten,regular:single*count};
}
function chosenOffer(item,count){
  const base=pricingFor(item,count);
  if(isPoi(item)||selectedPass==='single')return {...base,total:base.single*count,clips:count,label:count===1?'Single class':'Single classes'};
  if(selectedPass==='five')return {...base,total:base.five,clips:5,label:'5-Class Pass'};
  return {...base,total:base.ten,clips:10,label:'10-Class Pass'};
}

const params=new URLSearchParams(location.search);
const requestedDay=params.get('day');
const requestedClass=params.get('class');
let requestedClassApplied=false;
if(['mon','tue','wed','sat','sun'].includes(requestedDay))selectedDayKey=requestedDay;
function matchesRequestedClass(item){
  const text=`${item.title||''} ${item.age_group||''}`.toLowerCase();
  return requestedClass==='adult'?text.includes('adult'):
    requestedClass==='mini'?(text.includes('mini')||text.includes('play')):
    requestedClass==='poi'?text.includes('poi'):
    requestedClass==='kids'?(text.includes('7')&&text.includes('9')):
    requestedClass==='junior'?(text.includes('10')&&text.includes('12')):false;
}
function readStored(key){try{return sessionStorage.getItem(key)}catch{return null}}
function writeStored(key,value){try{sessionStorage.setItem(key,value)}catch{}}
function currentSource(){
  const explicit=params.get('source')||params.get('utm_source');
  if(explicit)return explicit.toLowerCase().slice(0,100);
  let host='';try{host=new URL(document.referrer).hostname.toLowerCase()}catch{}
  if(/(^|\.)instagram\.com$/.test(host))return 'instagram';
  if(/(^|\.)(facebook\.com|fb\.com)$/.test(host))return 'facebook';
  if(/(^|\.)google\.[a-z.]+$/.test(host))return 'google';
  if(host===location.hostname)return readStored('nellies_source')||'direct';
  return 'direct';
}
const bookingSource=currentSource();
writeStored('nellies_source',bookingSource);
let firstSource=bookingSource;
try{const previous=localStorage.getItem('nellies_first_source');if(previous)firstSource=previous;else localStorage.setItem('nellies_first_source',firstSource)}catch{}
const landingPath=params.get('landing')==='watch'?'/watch':(params.has('source')||params.has('utm_source'))?location.pathname:readStored('nellies_landing')||location.pathname;
function campaignValue(key){return params.get(key)||readStored('nellies_'+key)||null}
if(params.has('source')||['utm_source','utm_medium','utm_campaign','utm_content','utm_term'].some(key=>params.has(key))){
  const clean=new URL(location.href);
  clean.searchParams.delete('source');
  for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'])clean.searchParams.delete(key);
  history.replaceState(null,'',clean.pathname+clean.search+clean.hash);
}

async function rpc(name,body={}){
  const response=await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`,{
    method:'POST',headers:API_HEADERS,body:JSON.stringify(body)
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok){
    const message=data?.message||data?.details||'Something went wrong. Please try again.';
    throw new Error(message);
  }
  return data;
}

async function loadSessions(){
  document.getElementById('dateClasses').innerHTML='<div class="note">Loading classes…</div>';
  try{
    sessions=await rpc('list_bookable_sessions_v3');
    renderClasses();
  }catch(error){
    document.getElementById('dateClasses').innerHTML=`<div class="note">Could not load classes. ${esc(error.message)}</div>`;
  }
}

function renderClasses(){
  const classPicker=document.getElementById('classPicker'),grid=document.getElementById('calendarGrid'),panel=document.getElementById('dateClasses');
  classPicker.innerHTML='';grid.innerHTML='';panel.innerHTML='';
  const availableItems=selectedDayKey==='sun'
    ?sessions.filter(item=>dayKey(item.starts_at)==='sat'&&isPoi(item)).map(item=>({item,displayDate:nextDay(item.starts_at)}))
    :sessions.filter(item=>dayKey(item.starts_at)===selectedDayKey).map(item=>({item,displayDate:item.starts_at}));
  const classKey=item=>`${item.title}|${item.age_group||''}|${classTime(item.starts_at,item.ends_at)}`;
  const choices=[...new Map(availableItems.map(({item})=>[classKey(item),item])).entries()];
  if(!requestedClassApplied&&requestedClass){
    const requested=choices.find(([,item])=>matchesRequestedClass(item));
    requestedClassApplied=true;
    if(requested){selectedClassKey=requested[0];classChosen=true}
  }
  if(!choices.some(([key])=>key===selectedClassKey)){selectedClassKey='';classChosen=false}
  const visibleChoices=classChosen?choices.filter(([key])=>key===selectedClassKey):choices;
  visibleChoices.forEach(([key,item])=>{const impressionKey=`${selectedDayKey}|${key}`;if(!trackedClassOptions.has(impressionKey)){trackedClassOptions.add(impressionKey);trackBooking('class_option_shown','browse',0,{...classAnalytics(item),selected_day:selectedDayKey})}const b=document.createElement('button');b.className='class-choice';b.type='button';b.setAttribute('aria-selected',String(classChosen&&key===selectedClassKey));b.innerHTML=`${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}<small>${esc(classTime(item.starts_at,item.ends_at))} · ${esc(price(item.price_thb))}</small>`;b.addEventListener('click',()=>{trackBooking('class_selected','browse',0,{...classAnalytics(item),selected_day:selectedDayKey});selectedClassKey=key;classChosen=true;selectedPass='single';selectedSessionIds.clear();calendarMonth='';renderClasses()});classPicker.appendChild(b)});
  if(classChosen){const change=document.createElement('button');change.className='change-class';change.type='button';change.textContent='CHANGE CLASS';change.addEventListener('click',()=>{classChosen=false;selectedClassKey='';selectedPass='single';selectedSessionIds.clear();calendarMonth='';renderClasses()});classPicker.appendChild(change)}
  document.getElementById('bookingDetails').hidden=!classChosen;
  if(!classChosen)return;
  const selectedItem=choices.find(([key])=>key===selectedClassKey)?.[1],passSection=document.getElementById('passSection'),passPicker=document.getElementById('passPicker');
  passSection.hidden=isPoi(selectedItem)||isPrivate(selectedItem);document.getElementById('dateHeading').textContent=isPoi(selectedItem)?'3. Choose workshop date':isPrivate(selectedItem)?'3. Choose private lesson date':'4. Choose one or more dates';passPicker.innerHTML='';
  if(!isPoi(selectedItem)&&!isPrivate(selectedItem)){const prices=pricingFor(selectedItem,1),options=[['single','PAY PER CLASS',prices.single,`1 class · ${price(prices.single)}`],['five','5-CLASS PASS',prices.five,`${price(prices.five/5)} / class`],['ten','10-CLASS PASS',prices.ten,`${price(prices.ten/10)} / class`]];options.forEach(([key,label,total,detail])=>{const b=document.createElement('button');b.type='button';b.className=`pass-option${key==='ten'?' best':''}`;b.setAttribute('aria-selected',String(selectedPass===key));b.innerHTML=`<strong>${label}</strong><span>${price(total)}</span><small>${detail}</small>`;b.addEventListener('click',()=>{trackBooking('price_selected','browse',0,{class_name:selectedItem.title,age_group:selectedItem.age_group||'',price_option:key,price_thb:total});selectedPass=key;const limit=key==='five'?5:key==='ten'?10:Infinity;if(selectedSessionIds.size>limit)selectedSessionIds=new Set([...selectedSessionIds].slice(0,limit));renderClasses()});passPicker.appendChild(b)})}
  const matching=availableItems.filter(({item})=>classKey(item)===selectedClassKey);
  const byDate=new Map(matching.map(entry=>[ymd(entry.displayDate),entry]));
  const months=[...new Set([...byDate.keys()].map(key=>key.slice(0,7)))];
  if(!calendarMonth||!months.includes(calendarMonth))calendarMonth=months[0]||'';
  if(!calendarMonth){document.getElementById('calendarTitle').textContent='NO DATES';panel.innerHTML='<div class="note">No classes available for this day.</div>';return}
  const [year,month]=calendarMonth.split('-').map(Number),monthIndex=month-1;
  document.getElementById('calendarTitle').textContent=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(year,monthIndex,1))).toUpperCase();
  const firstOffset=(new Date(Date.UTC(year,monthIndex,1)).getUTCDay()+6)%7,daysInMonth=new Date(Date.UTC(year,month,0)).getUTCDate();
  for(let i=0;i<firstOffset;i++)grid.appendChild(document.createElement('span'));
  for(let day=1;day<=daysInMonth;day++){
    const key=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,entry=byDate.get(key),b=document.createElement('button');
    b.type='button';b.className='calendar-day';b.textContent=day;
    if(entry){const left=Number(entry.item.spots_left);b.classList.add(left?'available':'full');b.disabled=!left;b.setAttribute('aria-pressed',String(selectedSessionIds.has(entry.item.id)));b.setAttribute('aria-label',`${key} · ${left?left+' spots left':'full'}`);b.addEventListener('click',()=>{if(selectedSessionIds.has(entry.item.id))selectedSessionIds.delete(entry.item.id);else{trackBooking('date_selected','browse',1,{class_name:entry.item.title,age_group:entry.item.age_group||'',class_date:key,price_option:selectedPass});const limit=isPrivate(entry.item)?1:selectedPass==='five'?5:selectedPass==='ten'?10:Infinity;if(isPrivate(entry.item))selectedSessionIds.clear();if(selectedSessionIds.size<limit)selectedSessionIds.add(entry.item.id)}renderClasses()})}else b.disabled=true;
    grid.appendChild(b);
  }
  const monthIndexNow=months.indexOf(calendarMonth),prev=document.getElementById('prevMonth'),next=document.getElementById('nextMonth');
  prev.disabled=monthIndexNow<=0;next.disabled=monthIndexNow<0||monthIndexNow>=months.length-1;
  prev.onclick=()=>{if(monthIndexNow>0){calendarMonth=months[monthIndexNow-1];renderClasses()}};
  next.onclick=()=>{if(monthIndexNow<months.length-1){calendarMonth=months[monthIndexNow+1];renderClasses()}};
  const selected=matching.map(({item})=>item).filter(item=>selectedSessionIds.has(item.id)).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
  document.getElementById('selectedDate').textContent=selected.length?(isPrivate(selectedItem)?'1 private lesson selected':isPoi(selectedItem)?`${selected.length} two-day workshop${selected.length===1?'':'s'} selected`:`${selected.length} date${selected.length===1?'':'s'} selected`):'No dates selected';
  const offer=selectedItem?chosenOffer(selectedItem,selected.length):null,priceBox=document.getElementById('priceBox');
  if(!selected.length)priceBox.innerHTML=isPrivate(selectedItem)?'Choose a date, then select 1–4 dancers.':'Choose one or more dates to see the price.';
  else if(isPrivate(selectedItem))priceBox.innerHTML='<strong>From 1,500 THB</strong>1 dancer · Choose 1–4 dancers in the next step.<br>Pay at the studio.';
  else if(selectedPass==='single'&&!isPoi(selectedItem)&&selected.length<5){const remaining=5-selected.length,passPrice=pricingFor(selectedItem,1).five,extra=passPrice-offer.total;priceBox.innerHTML=`<strong>${price(offer.total)}</strong>${offer.label}<span class="unlock">Add ${remaining} more class${remaining===1?'':'es'} or choose the 5-Class Pass${extra>0?` for ${price(extra)} more`:''}.</span>`}
  else priceBox.innerHTML=`<strong>${price(offer.total)}</strong>${offer.label}${selectedPass!=='single'?`<span class="save">${selected.length} class${selected.length===1?'':'es'} booked · ${Math.max(0,offer.clips-selected.length)} clip${Math.max(0,offer.clips-selected.length)===1?'':'s'} remaining</span><br>Pay at the studio.`:''}`;
  const bookButton=document.getElementById('bookSelected');bookButton.disabled=!selected.length;bookButton.textContent=selected.length?(isPrivate(selectedItem)?'BOOK PRIVATE LESSON':isPoi(selectedItem)?`BOOK ${selected.length===1?'WORKSHOP':selected.length+' WORKSHOPS'} · ${price(offer.total)}`:selectedPass==='single'?`BOOK ${selected.length} CLASS${selected.length===1?'':'ES'} · ${price(offer.total)}`:`BOOK ${offer.label.toUpperCase()} · ${price(offer.total)}`):'SELECT DATES';bookButton.onclick=()=>openBooking(selected,false);
}

function trackBooking(stage,kind,count,details={}){
  try{
    if(typeof window.gtag!=='function')return;
    const test=location.pathname.endsWith('/booking-test.html')||params.get('analytics_test')==='1'||localStorage.getItem('nellies_test_analytics_consent')==='yes';
    if(test&&params.get('analytics_test')!=='1'&&localStorage.getItem('nellies_test_analytics_consent')!=='yes')return;
    const allowed=['direct','facebook','instagram','google','google_maps','flyer','flyer_video','unknown'];
    const reportableDetails=details.class_name&&!details.content_id
      ?{...details,content_id:analyticsClassId(details.class_name,details.age_group),content_type:'class'}
      :details;
    window.gtag('event',(test?'test_':'')+stage,{
      ...reportableDetails,booking_type:kind,session_count:count,...(test?{debug_mode:true}:{}),
      booking_source:allowed.includes(bookingSource)?bookingSource:'unknown',
      first_source:allowed.includes(firstSource)?firstSource:'unknown',
      page_location:location.origin+location.pathname,page_referrer:''
    });
  }catch{}
}

function openBooking(items,isWaitlist){
  if(!Array.isArray(items))items=[items];
  const item=items[0];
  const dialog=document.getElementById('bookingDialog');
  const modal=document.getElementById('modalContent');
  const isCourse=Boolean(item.course_id);
  const poi=isPoi(item);
  const privateLesson=isPrivate(item);
  const kind=isWaitlist?'waitlist':isCourse?'course':poi?'workshop':privateLesson?'private':selectedPass!=='single'?'pass':'drop_in';
  const analyticsDetails={...classAnalytics(item),price_option:selectedPass};
  let completed=false,pending=false;
  const onClose=()=>{if(!completed&&!pending)trackBooking('booking_abandoned',kind,items.length,analyticsDetails)};
  dialog.addEventListener('close',onClose,{once:true});
  trackBooking('booking_started',kind,items.length,analyticsDetails);
  const minimumParticipants=privateLesson?1:poi?3:4;
  const isAdult=privateLesson||!isCourse&&(String(item.title||'')+' '+String(item.age_group||'')).toLowerCase().includes('adult');
  const courseSessions=isCourse?sessions.filter(s=>s.course_id===item.course_id).sort((a,b)=>a.course_week-b.course_week):[];
  const lastCourseSession=courseSessions.at(-1);
  const left=isCourse?Math.min(...courseSessions.map(s=>Number(s.spots_left))):Number(item.spots_left);
  modal.innerHTML=`<div class="modal-logo"><img src="nellies-logo.png" alt="Nellies Studio" style="display:block;width:min(100%,330px);height:auto;margin:auto"><div class="tag">FIND YOUR RHYTHM</div></div>
  <div class="modal-title">${isWaitlist?'JOIN THE WAITLIST':isCourse?'BOOK THE 8-WEEK COURSE':poi?'BOOK THE 2-DAY WORKSHOP':privateLesson?'BOOK A PRIVATE LESSON':items.length>1?`BOOK ${items.length} CLASSES`:'BOOK YOUR SPOT'}</div>
  <div class="selected"><h2>${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}</h2>
    ${isCourse?`<p style="line-height:1.5">One booking reserves the same place for all 8 weekly classes. You receive one confirmation email for the complete course.</p>`:classDescription(item)?`<p style="line-height:1.5">${esc(classDescription(item))}</p>`:""}<div class="facts"><div><div class="fact-label">${isCourse||poi?'DATES':items.length>1?'SELECTED DATES':'DATE'}</div><div class="fact-value">${poi?`${esc(classDate(item.starts_at))}<br>${esc(classDate(nextDay(item.starts_at)))}`:items.map(x=>esc(classDate(x.starts_at))).join('<br>')}${isCourse?`–${esc(classDate(lastCourseSession.starts_at))}`:''}</div></div>
    <div><div class="fact-label">TIME</div><div class="fact-value">${esc(classTime(item.starts_at,item.ends_at))}</div></div>
    <div><div class="fact-label">${items.length>1?'TOTAL PRICE':'PRICE'}</div><div class="fact-value" id="bookingPrice">${esc(price(privateLesson?privatePrice(1):isCourse?item.course_total_price_thb:chosenOffer(item,items.length).total))}${!isCourse&&!privateLesson&&selectedPass!=='single'?`<br>${esc(chosenOffer(item,items.length).label)} · Pay at studio`:''}${privateLesson?'<br>Pay at studio':''}</div></div>
    <div><div class="fact-label">LOCATION</div><div class="fact-value">${esc(item.location_name)}</div></div></div>
    <div class="selected-spots">${isWaitlist?'Class full · Join the waitlist':`${left} ${isCourse?'course ':''}spot${left===1?'':'s'} left`}</div>
  </div>
  <form id="bookingForm">
    ${isAdult?`<label>${privateLesson?'Contact name':'Your name'}<input name="dancer" minlength="2" maxlength="100" required autocomplete="name"></label>`:`<label>Parent / guardian name<input name="parent" minlength="2" maxlength="100" required autocomplete="name"></label>
    <label>Dancer's name<input name="dancer" minlength="2" maxlength="100" required></label>
    <label>Dancer's age<input name="age" type="number" min="2" max="99" inputmode="numeric" required></label>`}
    ${privateLesson?`<label>Number of dancers<select name="participants" required><option value="1">1 dancer · 1,500 THB</option><option value="2">2 dancers · 2,000 THB</option><option value="3">3 dancers · 2,500 THB</option><option value="4">4 dancers · 3,000 THB</option></select></label>`:''}
    <label>Email address<input name="email" type="email" maxlength="254" required autocomplete="email"></label>
    <label>Phone / WhatsApp<input name="phone" type="tel" minlength="6" maxlength="40" required autocomplete="tel"></label>
    <label class="check"><input name="marketing" type="checkbox"><span>Yes, send me news about upcoming classes and events.</span></label>
    <p style="font-size:12px;line-height:1.5"><strong>${privateLesson?'Private lesson':isCourse?'Course':poi?'Workshop':'Class'} &amp; cancellation policy</strong><br>${privateLesson?'Your booking reserves the complete private lesson. Cancel online no later than 24 hours before the lesson. Payment is made at the studio.':`A minimum of ${minimumParticipants} participants is required. If there are too few bookings, the ${isCourse?'course':poi?'workshop':'class'} will be cancelled no later than 3 hours before it starts and you will be notified by email. You can cancel ${isCourse?'the complete course':poi?'the complete workshop':'your booking'} up to 4 hours before ${isCourse||poi?'the first class':'class starts'}. Emergency cancellations may occur later.`}</p>
    <div class="actions"><button class="cancel" type="button">CANCEL</button><button class="confirm" type="submit">${isWaitlist?'JOIN WAITLIST':isCourse?'CONFIRM COURSE':poi?'CONFIRM 2-DAY WORKSHOP':items.length>1?`CONFIRM ${items.length} BOOKINGS`:'CONFIRM BOOKING'}</button></div>
  </form>`;
  modal.querySelector('.cancel').addEventListener('click',()=>dialog.close());
  if(privateLesson)modal.querySelector('[name="participants"]').addEventListener('change',event=>{modal.querySelector('#bookingPrice').innerHTML=`${esc(price(privatePrice(event.target.value)))}<br>Pay at studio`});
  modal.querySelector('#bookingForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('.confirm');
    button.disabled=true;
    pending=true;
    trackBooking('booking_submitted',kind,items.length,analyticsDetails);
    button.textContent='SAVING…';
    const form=new FormData(event.currentTarget);
    const dancerName=String(form.get('dancer')||'').trim();
    const participantCount=privateLesson?Number(form.get('participants')):1;
    const common={
      p_dancer_name:dancerName,
      p_dancer_age:isAdult?null:Number(form.get('age')),
      p_guardian_name:isAdult?dancerName:form.get('parent'),
      p_email:form.get('email'),
      p_phone:form.get('phone'),
      p_first_source:firstSource,
      p_booking_source:bookingSource,
      p_marketing_consent:form.get('marketing')==='on'
    };
    try{
      const results=isCourse
        ?await rpc('create_course_booking_v1',{
          ...common,p_course_id:item.course_id,p_landing_path:landingPath,
          p_utm_source:campaignValue('utm_source'),p_utm_medium:campaignValue('utm_medium'),
          p_utm_campaign:campaignValue('utm_campaign')
        })
        :poi
        ?await rpc('create_poi_booking_v1',{
          ...common,p_session_id:item.id,p_landing_path:landingPath,
          p_utm_source:campaignValue('utm_source'),p_utm_medium:campaignValue('utm_medium'),
          p_utm_campaign:campaignValue('utm_campaign')
        })
        :privateLesson
        ?await rpc('create_private_booking_v1',{
          p_session_id:item.id,p_dancer_name:common.p_dancer_name,p_guardian_name:common.p_guardian_name,
          p_email:common.p_email,p_phone:common.p_phone,p_participant_count:participantCount,
          p_first_source:common.p_first_source,p_booking_source:common.p_booking_source,
          p_marketing_consent:common.p_marketing_consent,p_landing_path:landingPath,
          p_utm_source:campaignValue('utm_source'),p_utm_medium:campaignValue('utm_medium'),p_utm_campaign:campaignValue('utm_campaign')
        })
        :isWaitlist
        ?await rpc('join_waitlist_v2',{...common,p_session_id:item.id})
        :selectedPass!=='single'
        ?await rpc('create_pass_booking_v1',{
          ...common,p_session_ids:items.map(x=>x.id),p_total_clips:selectedPass==='five'?5:10,
          p_landing_path:landingPath,p_utm_source:campaignValue('utm_source'),
          p_utm_medium:campaignValue('utm_medium'),p_utm_campaign:campaignValue('utm_campaign')
        })
        :await Promise.all(items.map(x=>rpc('create_booking_v2',{
          ...common,p_session_id:x.id,p_landing_path:landingPath,
          p_utm_source:campaignValue('utm_source'),p_utm_medium:campaignValue('utm_medium'),p_utm_campaign:campaignValue('utm_campaign')
        })));
      const result=Array.isArray(results)?results[0]:results;
      completed=true;pending=false;
      trackBooking(isWaitlist?'waitlist_joined':'booking_completed',kind,items.length,analyticsDetails);
      const cancelUrl=result.cancellation_token
        ?`${location.origin}${location.pathname}?cancel=${encodeURIComponent(result.cancellation_token)}`:'';
      modal.innerHTML=`<div class="modal-logo"><img src="nellies-logo.png" alt="Nellies Studio" style="display:block;width:min(100%,330px);height:auto;margin:auto"><div class="tag">FIND YOUR RHYTHM</div></div>
      <div class="success"><div class="success-mark">✓</div>
      <h2>${isWaitlist?'You are on the waitlist':isCourse?'Your course is booked':poi?'Your 2-day workshop is booked':privateLesson?'Your private lesson is booked':'Thank you for your booking'}</h2>
      <p><strong>${esc(form.get('dancer'))}</strong> is welcome to Nellies Studio.<br>
      ${esc(item.title)}<br>${poi?`${esc(classDate(item.starts_at))}<br>${esc(classDate(nextDay(item.starts_at)))}`:items.map(x=>esc(classDate(x.starts_at))).join('<br>')}${isCourse?`–${esc(classDate(lastCourseSession.starts_at))}`:''}<br>${esc(classTime(item.starts_at,item.ends_at))}<br><br>
      ${privateLesson?`${participantCount} dancer${participantCount===1?'':'s'} · ${esc(price(privatePrice(participantCount)))} · Pay at the studio.<br><br>`:selectedPass!=='single'&&!isCourse&&!isWaitlist?`${esc(chosenOffer(item,items.length).label)} · ${esc(price(chosenOffer(item,items.length).total))}<br>${chosenOffer(item,items.length).clips-items.length} clips remaining · Pay at the studio.<br><br>`:''}<strong>Please bring:</strong><br>• Water bottle<br>• Comfortable clothes and sneakers<br><br>See you on the dance floor!</p>
      <p style="font-size:12px;line-height:1.5">${privateLesson?'Your booking reserves the complete private lesson. You can cancel online up to 24 hours before it starts.':`${isCourse?'All 8 classes are reserved and one combined confirmation email is queued. ':poi?'Both workshop days are reserved and one combined confirmation email is queued. ':''}A minimum of ${minimumParticipants} participants is required. If there are too few bookings, the ${isCourse?'course':poi?'workshop':'class'} will be cancelled no later than 3 hours before it starts and you will be notified by email. You can cancel ${isCourse?'the complete course':poi?'the complete workshop':'your booking'} up to 4 hours before ${isCourse||poi?'the first class':'class starts'}. Emergency cancellations may occur later.`}</p>
      ${cancelUrl?`<p><a href="${esc(cancelUrl)}" style="color:#fff">Cancel ${isCourse?'the complete course':poi?'the complete workshop':'this booking'}</a></p>`:''}
      <button class="confirm" type="button">DONE</button></div>`;
      modal.querySelector('.confirm').addEventListener('click',()=>{dialog.close();loadSessions()});
    }catch(error){
      pending=false;
      trackBooking('booking_failed',kind,items.length,analyticsDetails);
      alert(error.message.includes('full')?'The class just became full. Please reload and join the waitlist.':error.message);
      button.disabled=false;
      button.textContent=isWaitlist?'JOIN WAITLIST':isCourse?'CONFIRM COURSE':poi?'CONFIRM 2-DAY WORKSHOP':'CONFIRM BOOKING';
      await loadSessions();
    }
  });
  dialog.showModal();
}

async function handleCancellation(){
  const token=new URLSearchParams(location.search).get('cancel');
  if(!token)return;
  const dialog=document.getElementById('bookingDialog');
  const modal=document.getElementById('modalContent');
  modal.innerHTML=`<div class="modal-logo"><img src="nellies-logo.png" alt="Nellies Studio" style="display:block;width:min(100%,330px);height:auto;margin:auto"><div class="tag">FIND YOUR RHYTHM</div></div>
  <div class="success"><h2>Cancel booking?</h2><p>Regular classes can be cancelled up to 4 hours before they start. Private lessons can be cancelled up to 24 hours before.</p>
  <div class="actions"><button class="cancel" type="button">KEEP BOOKING</button><button class="confirm" type="button">CANCEL BOOKING</button></div></div>`;
  modal.querySelector('.cancel').addEventListener('click',()=>{dialog.close();history.replaceState({},'',location.pathname)});
  modal.querySelector('.confirm').addEventListener('click',async event=>{
    event.currentTarget.disabled=true;
    try{
      await rpc('cancel_booking',{p_cancellation_token:token,p_reason:'Cancelled by customer'});
      modal.innerHTML='<div class="success"><div class="success-mark">✓</div><h2>Booking cancelled</h2><p>Your place has been released.</p><button class="confirm" type="button">DONE</button></div>';
      modal.querySelector('.confirm').addEventListener('click',()=>{dialog.close();history.replaceState({},'',location.pathname);loadSessions()});
    }catch(error){alert(error.message);event.currentTarget.disabled=false}
  });
  dialog.showModal();
}

document.querySelectorAll('.tab').forEach(tab=>{
  tab.setAttribute('aria-selected',String(tab.dataset.day===selectedDayKey));
  tab.addEventListener('click',()=>{
  selectedDayKey=tab.dataset.day;trackBooking('day_selected','browse',0,{selected_day:selectedDayKey});selectedClassKey='';classChosen=false;selectedPass='single';selectedSessionIds.clear();
  document.querySelectorAll('.tab').forEach(t=>t.setAttribute('aria-selected',String(t===tab)));
  renderClasses();
  });
});
loadSessions().then(handleCancellation);

function classDescription(item){const t=String(item.title||'').toLowerCase(),a=String(item.age_group||'');if(isPrivate(item))return 'A 60-minute private dance lesson for 1–4 dancers. The booking reserves the complete studio time. Pay at the studio.';if(t.includes('poi'))return 'This is a two-day workshop. One booking reserves both Saturday and Sunday at the same time. Total price: 1,000 THB.';if(t.includes('course'))return '';if(t.includes('adult'))return 'Dance, move and have fun! Learn choreography in a relaxed atmosphere. All levels welcome.';if(t.includes('mini')||t.includes('play'))return 'Fun and playful dance with music, rhythm and movement!';if(t.includes('teen'))return 'Explore Hip Hop, K-Pop & Street Dance! Build skills, confidence and creativity.';if(t.includes('kids')&&a.includes('7'))return 'Fun Hip Hop, K-Pop & Street Dance! Learn new moves and build confidence.';if(t.includes('kids')&&a.includes('10'))return 'Energetic Hip Hop, K-Pop & Street Dance! Learn choreography and develop your dance skills.';return ''}
