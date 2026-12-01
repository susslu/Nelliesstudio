const SUPABASE_URL='https://qfkpguzgasxpldvpyjlr.supabase.co';
const SUPABASE_KEY='sb_publishable_JiaTb-vumn1bRVXA_od93g_Ei5qsnRt';
const API_HEADERS={
  apikey:SUPABASE_KEY,
  Authorization:`Bearer ${SUPABASE_KEY}`,
  'Content-Type':'application/json'
};
let sessions=[];
let selectedDateKey='';
let selectedDayKey='tue';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
const bangkokParts=value=>new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Bangkok',weekday:'short',day:'numeric',month:'long',year:'numeric',
  hour:'2-digit',minute:'2-digit',hour12:false
}).formatToParts(new Date(value)).reduce((a,p)=>(a[p.type]=p.value,a),{});
const dateKey=value=>{const p=bangkokParts(value);return `${p.year}-${String(p.month).toLowerCase()}-${String(p.day).padStart(2,'0')}`};
const dayKey=value=>({Tue:'tue',Wed:'wed',Sat:'sat',Sun:'sun'})[bangkokParts(value).weekday]||'tue';
const nextDay=value=>new Date(new Date(value).getTime()+86400000).toISOString();
const isPoi=item=>String(item.title||'').toLowerCase().includes('poi');
const classDate=value=>{
  const p=bangkokParts(value);
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}`;
};
const classTime=(start,end)=>{
  const a=bangkokParts(start),b=bangkokParts(end);
  return `${a.hour}:${a.minute}–${b.hour}:${b.minute}`;
};
const price=value=>value===0?'Free':`${Number(value).toLocaleString('en-US')} THB`;

const params=new URLSearchParams(location.search);
function readStored(key){try{return sessionStorage.getItem(key)}catch{return null}}
function writeStored(key,value){try{sessionStorage.setItem(key,value)}catch{}}
function currentSource(){
  const explicit=params.get('source')||params.get('utm_source');
  if(explicit)return explicit.toLowerCase().slice(0,100);
  let host='';try{host=new URL(document.referrer).hostname.toLowerCase()}catch{}
  if(/(^|\.)instagram\.com$/.test(host))return 'instagram';
  if(/(^|\.)(facebook\.com|fb\.com)$/.test(host))return 'facebook';
  if(/(^|\.)google\.[a-z.]+$/.test(host))return 'google';
  if(host===location.hostname)return readStored('nellies_test_source')||'direct';
  return 'direct';
}
const bookingSource=currentSource();
writeStored('nellies_test_source',bookingSource);
let firstSource=bookingSource;
try{const previous=localStorage.getItem('nellies_first_source');if(previous)firstSource=previous;else localStorage.setItem('nellies_first_source',firstSource)}catch{}
const landingPath=params.get('landing')==='watch'?'/watch':(params.has('source')||params.has('utm_source'))?location.pathname:readStored('nellies_test_landing')||location.pathname;
function campaignValue(key){return params.get(key)||readStored('nellies_test_'+key)||null}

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
    sessions=await rpc('list_bookable_sessions_v2');
    renderClasses();
  }catch(error){
    document.getElementById('dateClasses').innerHTML=`<div class="note">Could not load classes. ${esc(error.message)}</div>`;
  }
}

function renderClasses(){
  const picker=document.getElementById('datePicker');
  const panel=document.getElementById('dateClasses');
  picker.innerHTML='';
  panel.innerHTML='';
  const availableItems=selectedDayKey==='sun'
    ?sessions.filter(item=>dayKey(item.starts_at)==='sat'&&isPoi(item)).map(item=>({item,displayDate:nextDay(item.starts_at)}))
    :sessions.filter(item=>dayKey(item.starts_at)===selectedDayKey).map(item=>({item,displayDate:item.starts_at}));
  const dates=[...new Map(availableItems.map(({displayDate})=>[dateKey(displayDate),displayDate])).entries()];
  if(!selectedDateKey||!dates.some(([key])=>key===selectedDateKey))selectedDateKey=dates[0]?.[0]||'';
  dates.slice(0,12).forEach(([key,value])=>{
    const p=bangkokParts(value),button=document.createElement('button');
    button.className='date-choice';button.type='button';button.setAttribute('aria-selected',String(key===selectedDateKey));
    button.innerHTML=`<span>${esc(p.weekday.toUpperCase())}</span><strong>${esc(p.day)}</strong><span>${esc(p.month.slice(0,3).toUpperCase())}</span>`;
    button.addEventListener('click',()=>{selectedDateKey=key;renderClasses()});picker.appendChild(button);
  });
  if(!selectedDateKey){panel.innerHTML='<div class="note">No classes available yet.</div>';return}
  document.getElementById('selectedDate').textContent=classDate(dates.find(([key])=>key===selectedDateKey)?.[1]);
  const seenCourses=new Set();
  availableItems.filter(({displayDate})=>dateKey(displayDate)===selectedDateKey).map(({item})=>item).forEach(item=>{
    if(item.course_id){
      if(seenCourses.has(item.course_id))return;
      seenCourses.add(item.course_id);
      const courseSessions=sessions.filter(s=>s.course_id===item.course_id).sort((a,b)=>a.course_week-b.course_week);
      const left=Math.min(...courseSessions.map(s=>Number(s.spots_left)));
      const last=courseSessions.at(-1);
      const row=document.createElement('div');
      row.className='class';
      row.innerHTML=`<div>
        <div class="time">${esc(classDate(item.starts_at))}–${esc(classDate(last.starts_at))} · ${esc(classTime(item.starts_at,item.ends_at))}</div>
        <div class="name">${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}</div>
        <div class="detail">8-week course · ${esc(price(item.course_total_price_thb))}</div>
        <div class="availability">${left===0?'Fully booked':`${left} course spot${left===1?'':'s'} left`}</div>
      </div><button class="book" ${left===0?'disabled':''}>${left===0?'FULL':'BOOK COURSE'}</button>`;
      if(left>0)row.querySelector('.book').addEventListener('click',()=>openBooking(item,false));
      panel.appendChild(row);
      return;
    }
    const left=Number(item.spots_left);
    const row=document.createElement('div');
    row.className='class';
    row.innerHTML=`<div>
      <div class="time">${esc(classDate(item.starts_at))} · ${esc(classTime(item.starts_at,item.ends_at))}</div>
      <div class="name">${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}</div>
      <div class="detail">${esc(price(item.price_thb))}</div>
      <div class="availability">${left===0?'Fully booked · Waitlist available':`${left} spot${left===1?'':'s'} left`}</div>
    </div><button class="book">${left===0?'WAITLIST':'BOOK'}</button>`;
    row.querySelector('.book').addEventListener('click',()=>openBooking(item,left===0));
    panel.appendChild(row);
  });
  if(!panel.children.length)panel.innerHTML='<div class="note">No classes available on this date.</div>';
}

function openBooking(item,isWaitlist){
  const dialog=document.getElementById('bookingDialog');
  const modal=document.getElementById('modalContent');
  const isCourse=Boolean(item.course_id);
  const courseSessions=isCourse?sessions.filter(s=>s.course_id===item.course_id).sort((a,b)=>a.course_week-b.course_week):[];
  const lastCourseSession=courseSessions.at(-1);
  const left=isCourse?Math.min(...courseSessions.map(s=>Number(s.spots_left))):Number(item.spots_left);
  modal.innerHTML=`<div class="modal-logo"><img src="nellies-logo.png" alt="Nellies Studio" style="display:block;width:min(100%,330px);height:auto;margin:auto"><div class="tag">FIND YOUR RHYTHM</div></div>
  <div class="modal-title">${isWaitlist?'JOIN THE WAITLIST':isCourse?'BOOK THE 8-WEEK COURSE':'BOOK YOUR SPOT'}</div>
  <div class="selected"><h2>${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}</h2>
    ${isCourse?`<p style="line-height:1.5">One booking reserves the same place for all 8 weekly classes. You receive one confirmation email for the complete course.</p>`:classDescription(item)?`<p style="line-height:1.5">${esc(classDescription(item))}</p>`:""}<div class="facts"><div><div class="fact-label">${isCourse?'DATES':'DATE'}</div><div class="fact-value">${esc(classDate(item.starts_at))}${isCourse?`–${esc(classDate(lastCourseSession.starts_at))}`:''}</div></div>
    <div><div class="fact-label">TIME</div><div class="fact-value">${esc(classTime(item.starts_at,item.ends_at))}</div></div>
    <div><div class="fact-label">PRICE</div><div class="fact-value">${esc(price(isCourse?item.course_total_price_thb:item.price_thb))}</div></div>
    <div><div class="fact-label">LOCATION</div><div class="fact-value">${esc(item.location_name)}</div></div></div>
    <div class="selected-spots">${isWaitlist?'Class full · Join the waitlist':`${left} ${isCourse?'course ':''}spot${left===1?'':'s'} left`}</div>
  </div>
  <form id="bookingForm">
    <label>Parent / guardian name<input name="parent" minlength="2" maxlength="100" required autocomplete="name"></label>
    <label>Dancer's name<input name="dancer" minlength="2" maxlength="100" required></label>
    <label>Dancer's age<input name="age" type="number" min="2" max="99" inputmode="numeric" required></label>
    <label>Email address<input name="email" type="email" maxlength="254" required autocomplete="email"></label>
    <label>Phone / WhatsApp<input name="phone" type="tel" minlength="6" maxlength="40" required autocomplete="tel"></label>
    <label class="check"><input name="marketing" type="checkbox"><span>Yes, send me news about upcoming classes and events.</span></label>
    <p style="font-size:12px;line-height:1.5"><strong>${isCourse?'Course':'Class'} &amp; cancellation policy</strong><br>A minimum of 4 participants is required. If there are too few bookings, the ${isCourse?'course':'class'} will be cancelled no later than 3 hours before it starts and you will be notified by email. You can cancel ${isCourse?'the complete course':'your booking'} up to 4 hours before ${isCourse?'the first class':'class starts'}. Emergency cancellations may occur later.</p>
    <div class="actions"><button class="cancel" type="button">CANCEL</button><button class="confirm" type="submit">${isWaitlist?'JOIN WAITLIST':isCourse?'CONFIRM COURSE':'CONFIRM BOOKING'}</button></div>
  </form>`;
  modal.querySelector('.cancel').addEventListener('click',()=>dialog.close());
  modal.querySelector('#bookingForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.currentTarget.querySelector('.confirm');
    button.disabled=true;
    button.textContent='SAVING…';
    const form=new FormData(event.currentTarget);
    const common={
      p_dancer_name:form.get('dancer'),
      p_dancer_age:Number(form.get('age')),
      p_guardian_name:form.get('parent'),
      p_email:form.get('email'),
      p_phone:form.get('phone'),
      p_first_source:firstSource,
      p_booking_source:bookingSource,
      p_marketing_consent:form.get('marketing')==='on'
    };
    try{
      const result=isCourse
        ?await rpc('create_course_booking_v1',{
          ...common,p_course_id:item.course_id,p_landing_path:landingPath,
          p_utm_source:campaignValue('utm_source'),p_utm_medium:campaignValue('utm_medium'),
          p_utm_campaign:campaignValue('utm_campaign')
        })
        :isWaitlist
        ?await rpc('join_waitlist_v2',{...common,p_session_id:item.id})
        :await rpc('create_booking_v2',{
          ...common,p_session_id:item.id,
          p_landing_path:landingPath,
          p_utm_source:campaignValue('utm_source'),
          p_utm_medium:campaignValue('utm_medium'),
          p_utm_campaign:campaignValue('utm_campaign')
        });
      // Test-only event names: never count these as production conversions.
      // Do not send names, contact details, ages, tokens or URLs to analytics.
      try {
        if(typeof window.gtag==='function' && localStorage.getItem('nellies_test_analytics_consent')==='yes'){
          const allowed=['direct','facebook','instagram','google','google_maps','flyer','flyer_video','unknown'];
          window.gtag('event',isWaitlist?'test_waitlist_joined':'test_booking_completed',{
            booking_source:allowed.includes(bookingSource)?bookingSource:'unknown',
            first_source:allowed.includes(firstSource)?firstSource:'unknown',
            page_location:location.origin+location.pathname,
            page_referrer:''
          });
        }
      } catch {}
      const cancelUrl=result.cancellation_token
        ?`${location.origin}${location.pathname}?cancel=${encodeURIComponent(result.cancellation_token)}`:'';
      modal.innerHTML=`<div class="modal-logo"><img src="nellies-logo.png" alt="Nellies Studio" style="display:block;width:min(100%,330px);height:auto;margin:auto"><div class="tag">FIND YOUR RHYTHM</div></div>
      <div class="success"><div class="success-mark">✓</div>
      <h2>${isWaitlist?'You are on the waitlist':isCourse?'Your course is booked':'Thank you for your booking'}</h2>
      <p><strong>${esc(form.get('dancer'))}</strong> is welcome to Nellies Studio.<br>
      ${esc(item.title)}<br>${esc(classDate(item.starts_at))}${isCourse?`–${esc(classDate(lastCourseSession.starts_at))}`:''} · ${esc(classTime(item.starts_at,item.ends_at))}<br><br>
      Bring sneakers and water.<br>See you on the dance floor!</p>
      <p style="font-size:12px;line-height:1.5">${isCourse?'All 8 classes are reserved and one combined confirmation email is queued. ':''}A minimum of 4 participants is required. If there are too few bookings, the ${isCourse?'course':'class'} will be cancelled no later than 3 hours before it starts and you will be notified by email. You can cancel ${isCourse?'the complete course':'your booking'} up to 4 hours before ${isCourse?'the first class':'class starts'}. Emergency cancellations may occur later.</p>
      ${cancelUrl?`<p><a href="${esc(cancelUrl)}" style="color:#fff">Cancel ${isCourse?'the complete course':'this booking'}</a></p>`:''}
      <p style="font-size:11px">Database test: confirmation emails are sent to the studio only.</p>
      <button class="confirm" type="button">DONE</button></div>`;
      modal.querySelector('.confirm').addEventListener('click',()=>{dialog.close();loadSessions()});
    }catch(error){
      alert(error.message.includes('full')?'The class just became full. Please reload and join the waitlist.':error.message);
      button.disabled=false;
      button.textContent=isWaitlist?'JOIN WAITLIST':isCourse?'CONFIRM COURSE':'CONFIRM BOOKING';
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
  <div class="success"><h2>Cancel booking?</h2><p>You can cancel online until 4 hours before the class.</p>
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

document.querySelectorAll('.tab').forEach(tab=>tab.addEventListener('click',()=>{
  selectedDayKey=tab.dataset.day;selectedDateKey='';
  document.querySelectorAll('.tab').forEach(t=>t.setAttribute('aria-selected',String(t===tab)));
  renderClasses();
}));
loadSessions().then(handleCancellation);

function classDescription(item){const t=String(item.title||'').toLowerCase(),a=String(item.age_group||'');if(t.includes('poi'))return 'This is a two-day workshop. One booking reserves both Saturday and Sunday at the same time. Total price: 1,000 THB.';if(t.includes('course'))return '';if(t.includes('adult'))return 'Dance, move and have fun! Learn choreography in a relaxed atmosphere. All levels welcome.';if(t.includes('mini')||t.includes('play'))return 'Fun and playful dance with music, rhythm and movement!';if(t.includes('teen'))return 'Explore Hip Hop, K-Pop & Street Dance! Build skills, confidence and creativity.';if(t.includes('kids')&&a.includes('7'))return 'Fun Hip Hop, K-Pop & Street Dance! Learn new moves and build confidence.';if(t.includes('kids')&&a.includes('10'))return 'Energetic Hip Hop, K-Pop & Street Dance! Learn choreography and develop your dance skills.';return ''}
