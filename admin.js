const SUPABASE_URL='https://qfkpguzgasxpldvpyjlr.supabase.co';
const SUPABASE_KEY='sb_publishable_JiaTb-vumn1bRVXA_od93g_Ei5qsnRt';
const ADMIN_EMAIL='nelliesstudiolanta@gmail.com';
const client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const loginView=document.getElementById('loginView');
const adminView=document.getElementById('adminView');
const loginStatus=document.getElementById('loginStatus');
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
const formatDate=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Bangkok',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(value));
const formatTime=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
const whatsapp=phone=>String(phone||'').replace(/\D/g,'');
let adminSelectedDay=null;

document.getElementById('sendLink').addEventListener('click',async event=>{
  event.currentTarget.disabled=true;
  loginStatus.textContent='Sending…';
  const {error}=await client.auth.signInWithOtp({
    email:ADMIN_EMAIL,
    options:{emailRedirectTo:'https://nelliesstudio.com/admin.html',shouldCreateUser:true}
  });
  if(error){
    loginStatus.textContent=error.message;
    event.currentTarget.disabled=false;
    return;
  }
  loginStatus.textContent='Login link sent. Open the email on this phone and tap the link.';
  event.currentTarget.textContent='LINK SENT';
});

document.getElementById('logout').addEventListener('click',async()=>{
  await client.auth.signOut();
  location.replace('admin.html');
});
document.getElementById('refresh').addEventListener('click',loadDashboard);
async function start(){
  const {data:{session}}=await client.auth.getSession();
  if(!session)return;
  const email=(session.user.email||'').toLowerCase();
  if(email!==ADMIN_EMAIL){
    await client.auth.signOut();
    loginStatus.textContent='This account is not authorized.';
    return;
  }
  loginView.classList.add('hidden');
  adminView.classList.remove('hidden');
  document.getElementById('adminSub').textContent=`Nellies Studio · signed in as ${email}`;
  await loadDashboard();
}

async function loadDashboard(){
  const root=document.getElementById('classes');
  root.innerHTML='<div class="loading">Loading bookings…</div>';
  const now=new Date().toISOString();
  const [sessionsResult,bookingsResult,passesResult,passUsesResult,coursePassUsesResult,rosterResult,archivesResult,contactsResult]=await Promise.all([
    client.from('class_sessions').select('id,title,age_group,starts_at,ends_at,capacity,status,confirmed_to_run_at,online_bookable,activity_type,price_thb,course_id,course_week,admin_note').order('starts_at'),
    client.from('bookings').select('id,session_id,dancer_name,dancer_age,guardian_name,email,phone,status,marketing_consent,booking_source,first_source,cancellation_token,created_at,participant_count,total_price_thb,payment_status').order('created_at'),
    client.from('studio_pass_cards').select('id,dancer_name,guardian_name,email,phone,total_clips,remaining_clips,price_per_class_thb,total_price_thb,payment_status,status,created_at').order('created_at'),
    client.from('studio_pass_uses').select('id,pass_card_id,booking_id,used_at,reversed_at').order('used_at'),
    client.from('course_pass_uses').select('id,pass_card_id,session_id,roster_id,used_at,reversed_at').order('used_at'),
    client.from('course_roster').select('id,course_id,dancer_name,dancer_age,guardian_name,email,phone,status,created_at').order('created_at'),
    client.from('customer_archives').select('id,dancer_name,email,phone,archived_at').order('archived_at'),
    client.from('calendly_contact_archive').select('name,email,phone,first_event_at,last_event_at,last_event_name,event_count,active_invites,cancelled_invites,utm_source,utm_medium,marketing_consent').order('name')
  ]);
  if(sessionsResult.error||bookingsResult.error||passesResult.error||passUsesResult.error||coursePassUsesResult.error||rosterResult.error||archivesResult.error||contactsResult.error){
    root.innerHTML=`<div class="error">${esc(sessionsResult.error?.message||bookingsResult.error?.message||passesResult.error?.message||passUsesResult.error?.message||coursePassUsesResult.error?.message||rosterResult.error?.message||archivesResult.error?.message||contactsResult.error?.message||'Could not load bookings.')}</div>`;
    return;
  }
  const sickResult=await client.from('course_session_sick').select('session_id,roster_id');if(sickResult.error){root.textContent=sickResult.error.message;return;}
  renderManual(sessionsResult.data,bookingsResult.data);
  render(sessionsResult.data.filter(x=>x.status==='scheduled'&&!/^TEST\s*[–-]/i.test(x.title)),bookingsResult.data,passesResult.data,passUsesResult.data,coursePassUsesResult.data,rosterResult.data,sickResult.data);
  renderStatistics(sessionsResult.data,bookingsResult.data,rosterResult.data,passesResult.data,passUsesResult.data,coursePassUsesResult.data);
  renderCustomers(bookingsResult.data,passesResult.data,rosterResult.data,archivesResult.data,contactsResult.data);
}

function activityColor(item){const t=item.title.toLowerCase(),a=item.activity_type;if(a==='private')return '#d50000';if(a==='rental')return '#f4511e';if(a==='school')return '#0b8043';if(a==='other')return '#616161';if(/8.week/.test(t))return '#8e24aa';if(t.includes('adult'))return '#7986cb';if(t.includes('mini')||t.includes('play'))return '#e67c73';if(t.includes('teen'))return '#039be5';if(t.includes('poi'))return '#9e69af';if(t.includes('thai'))return '#0b8043';if(/7\s*[–-]\s*9/.test(t+' '+item.age_group))return '#f6bf26';if(/10\s*[–-]\s*12/.test(t+' '+item.age_group))return '#33b679';return '#616161';}
function passMatches(card,person){
  const sameName=String(card.dancer_name||'').trim().toLowerCase()===String(person.dancer_name||'').trim().toLowerCase();
  const email=String(person.email||'').trim().toLowerCase(),phone=whatsapp(person.phone);
  if(person.roster_id&&!email&&!phone)return sameName;
  return sameName&&((card.email&&String(card.email).toLowerCase()===email)||(card.phone&&whatsapp(card.phone)===phone));
}
function render(sessions,bookings,passCards,passUses,coursePassUses,roster,sick){
  const root=document.getElementById('classes');
  root.innerHTML='';
  if(!sessions.length){root.innerHTML='<div class="empty">No upcoming classes.</div>';return}
  const day=v=>new Date(+new Date(v)+25200000).toISOString().slice(0,10);
  const todayDay=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Bangkok'});
  let selectedDay=adminSelectedDay||todayDay,bookedOnly=false,showHidden=false;
  const moveDay=n=>{const d=new Date(selectedDay+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);selectedDay=d.toISOString().slice(0,10);adminSelectedDay=selectedDay;draw()};
  let hidden=new Set();try{hidden=new Set(JSON.parse(localStorage.getItem('studioHiddenClasses')||'[]'))}catch{}
  const nav=document.createElement('div');nav.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0';
  nav.innerHTML='<button aria-label="Previous day">‹</button><strong style="min-width:180px;text-align:center"></strong><button aria-label="Next day">›</button><button>TODAY</button><button>ALL CLASSES</button><button>SHOW HIDDEN</button>';root.append(nav);
  const body=document.createElement('div');root.append(body);const [prev,next,todayBtn,filter,hiddenBtn]=nav.querySelectorAll('button');
  function draw(){body.innerHTML='';nav.querySelector('strong').textContent=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Bangkok',weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(new Date(selectedDay+'T12:00:00+07:00'));todayBtn.disabled=selectedDay===todayDay;
  sessions.filter(x=>day(x.starts_at)===selectedDay).forEach((item,index)=>{
    const list=bookings.filter(b=>b.session_id===item.id&&b.status==='confirmed');
    const coursePeople=item.course_id?roster.filter(r=>r.course_id===item.course_id&&r.status==='active'):[];
    const occupied=item.course_id?coursePeople.length:list.length;
    if((bookedOnly&&!occupied&&item.activity_type!=='rental')||(!showHidden&&hidden.has(item.id)))return;
    const section=document.createElement('section');
    section.className='class';section.style.borderLeft='5px solid '+activityColor(item);
    section.innerHTML=`<button class="class-head"><span><span class="time">${esc(formatTime(item.starts_at))}–${esc(formatTime(item.ends_at))}</span><span class="name">${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}</span></span><span class="count" style="color:${item.status==="cancelled"?"#df6868":occupied===0?"#999":occupied>=Math.min(4,item.capacity)?"#65b78b":"#e7b55e"}">${item.status==="cancelled"?"Cancelled":`${occupied}/${item.capacity}`}</span></button><div class="people"></div>`;
    const head=section.querySelector('.class-head');head.addEventListener('click',()=>{const open=!section.classList.contains('open');body.querySelectorAll('.class.open').forEach(x=>x.classList.remove('open'));section.classList.toggle('open',open)});head.style.padding='9px 12px';section.style.marginBottom='6px';
    const actionsBar=document.createElement('div');actionsBar.hidden=!hidden.has(item.id);actionsBar.style.padding='4px 10px';const hide=document.createElement('button');hide.type='button';hide.textContent=hidden.has(item.id)?'RESTORE':'HIDE';hide.onclick=()=>{if(hidden.has(item.id))hidden.delete(item.id);else hidden.add(item.id);try{localStorage.setItem('studioHiddenClasses',JSON.stringify([...hidden]))}catch{}draw()};actionsBar.append(hide);head.after(actionsBar);
    let sx=0,sy=0;head.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});head.addEventListener('touchend',e=>{const x=e.changedTouches[0].clientX-sx,y=e.changedTouches[0].clientY-sy;if(x< -45&&Math.abs(y)<35)actionsBar.hidden=false},{passive:true});
    const people=section.querySelector('.people');

    if(item.activity_type==='rental'){
      const paid=/^Paid in full\b/i.test(item.admin_note||'');
      section.querySelector('.count').textContent=paid?'Paid':'Unpaid';
      people.textContent='Studio rental · '+item.price_thb+' THB';
      const pay=document.createElement('button');pay.textContent=paid?'PAID · UNDO':'MARK PAID';pay.onclick=async()=>{if(!confirm(paid?'Mark unpaid?':'Mark rental paid?'))return;pay.disabled=true;const note=paid?'Unpaid':'Paid in full '+new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'}).format(new Date());const {error}=await client.from('class_sessions').update({admin_note:note}).eq('id',item.id).select('id').single();if(error){alert(error.message);pay.disabled=false}else await loadDashboard()};people.append(pay);
      const cancel=document.createElement('button');cancel.textContent='CANCEL RESERVATION';cancel.onclick=async()=>{if(!confirm('Cancel this rental?'))return;const {error}=await client.rpc('admin_class_decision',{p_session_id:item.id,p_decision:'cancel',p_reason:'Other reason'});if(error)alert(error.message);else await loadDashboard()};people.append(cancel);body.appendChild(section);return;
    }
    if(item.online_bookable===false){
      if(item.course_id){
        people.innerHTML='<div><strong>Course in progress · online booking closed</strong></div><div>'+occupied+' participants · '+Math.max(0,item.capacity-occupied)+' places remaining</div>';
        for(const person of coursePeople){
          const card=[...passCards].reverse().find(c=>passMatches(c,{...person,roster_id:person.id})&&c.status!=='cancelled');
          const absent=sick.some(x=>x.session_id===item.id&&x.roster_id===person.id);
          const use=card&&coursePassUses.find(u=>u.pass_card_id===card.id&&u.session_id===item.id&&u.roster_id===person.id&&!u.reversed_at);
          const row=document.createElement('div');row.className='person';
          row.innerHTML='<div><div class="dancer">'+esc(person.dancer_name)+'</div><div class="parent">Existing course participant'+(card?'<br><strong>'+card.total_clips+'-class pass: '+card.remaining_clips+'/'+card.total_clips+' clips left · '+(card.payment_status==='paid'?'Paid':'Pay at studio')+'</strong>':'')+'</div><div class="pass-actions"></div></div>';
          if(absent)row.style.opacity='.65';
          const actions=row.querySelector('.pass-actions');
          if(card){
            const payment=document.createElement('button');payment.type='button';payment.textContent=card.payment_status==='paid'?'PAID AT STUDIO':'PAY AT STUDIO · MARK PAID';
            payment.onclick=async()=>{const next=card.payment_status==='paid'?'pay_at_studio':'paid';if(!confirm('Change payment status to '+next+'?'))return;payment.disabled=true;const {error}=await client.rpc('admin_set_pass_payment_status_v1',{p_pass_card_id:card.id,p_payment_status:next});if(error){alert(error.message);payment.disabled=false}else await loadDashboard()};actions.append(payment);
            const clip=document.createElement('button');clip.type='button';clip.textContent=use?'RESTORE CLIP':absent?'ABSENT · NO CLIP':'USE 1 CLIP';clip.disabled=absent||(!use&&card.remaining_clips<=0);
            clip.onclick=async()=>{if(!confirm(use?'Restore this clip to the pass?':'Use one clip for this class?'))return;clip.disabled=true;const {error}=await client.rpc(use?'admin_reverse_course_pass_clip_v1':'admin_use_course_pass_clip_v1',{p_pass_card_id:card.id,p_session_id:item.id,p_roster_id:person.id});if(error){alert(error.message);clip.disabled=false}else await loadDashboard()};actions.append(clip);
          }
          const btn=document.createElement('button');btn.type='button';btn.textContent=absent?'ABSENT — UNDO':'MARK ABSENT';
          btn.setAttribute('aria-pressed',String(absent));
          btn.title=absent?'This participant is marked absent for this class. Tap to undo.':'Mark this participant absent for this class.';
          btn.onclick=async()=>{if(!absent&&use){alert('Restore the used clip before marking this participant sick.');return}btn.disabled=true;const q=client.from('course_session_sick');const {error}=await (absent?q.delete().eq('session_id',item.id).eq('roster_id',person.id):q.insert({session_id:item.id,roster_id:person.id}));if(error){alert(error.message);btn.disabled=false}else await loadDashboard()};
          row.append(btn);people.append(row)
        }
      }else{
        people.innerHTML='<div>Private · Not available for online booking</div><div>Price: '+esc(item.price_thb)+' THB</div>';if(item.status!=='cancelled'){const b=document.createElement('button');b.textContent='CANCEL RESERVATION';b.onclick=async()=>{if(!confirm('Cancel this reservation?'))return;const {error}=await client.rpc('admin_class_decision',{p_session_id:item.id,p_decision:'cancel',p_reason:'Other reason'});if(error)alert(error.message);else await loadDashboard()};people.append(b)}
      }
      body.appendChild(section);return;
    }
    if(list.length){
      const emails=[...new Set(list.map(p=>p.email).filter(Boolean))];
      const mail=document.createElement('a');
      mail.className='group-mail';
      mail.textContent='EMAIL WHOLE GROUP';
      mail.href=`mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent('Nellies Studio – '+item.title)}`;
      people.appendChild(mail);
    }else{
      people.innerHTML='<div class="empty">No bookings yet</div>';
    }
    if(!item.course_id){const walk=document.createElement('button');walk.type='button';walk.textContent='+ WALK-IN';walk.disabled=occupied>=item.capacity;walk.onclick=async()=>{const name=prompt('Dancer name (optional)','');if(name===null)return;walk.disabled=true;try{const {error}=await client.rpc('admin_add_walk_in_v1',{p_session_id:item.id,p_name:name.trim()});if(error){alert(error.message);return}await loadDashboard()}finally{walk.disabled=false}};people.append(walk);}
    const controls=document.createElement('div');
    controls.innerHTML='<button type="button">CONFIRM CLASS</button> <select aria-label="Cancellation reason"><option value="">Choose reason</option><option>Not enough participants</option><option>Instructor unavailable</option><option>Other reason</option></select> <button type="button">CANCEL CLASS</button>';
    const [yes,no]=controls.querySelectorAll('button'),reason=controls.querySelector('select');
    if(item.confirmed_to_run_at){yes.textContent='CLASS CONFIRMED';yes.disabled=true}
    async function decide(action){if(action==='cancel'&&!reason.value){alert('Choose reason');return}if(!confirm(action==='cancel'?'Cancel entire class and all bookings?':'Confirm class will run?'))return;const {error}=await client.rpc('admin_class_decision',{p_session_id:item.id,p_decision:action,p_reason:action==='cancel'?reason.value:null});if(error)alert(error.message);else await loadDashboard()}
    yes.onclick=()=>decide('confirm');no.onclick=()=>decide('cancel');people.append(controls);
    list.forEach(person=>{
      const card=[...passCards].reverse().find(c=>passMatches(c,person)&&c.status!=='cancelled');
      const use=card&&passUses.find(u=>u.pass_card_id===card.id&&u.booking_id===person.id&&!u.reversed_at);
      const row=document.createElement('div');
      row.className='person';
      const privateInfo=item.activity_type==='private'?`<br><strong>Private lesson: ${person.participant_count||1} dancer${Number(person.participant_count||1)===1?'':'s'} · ${Number(person.total_price_thb||item.price_thb).toLocaleString('en-US')} THB · Pay at studio</strong>`:'';
      row.innerHTML=`<div><div class="dancer">${esc(person.dancer_name)}${person.dancer_age?` · ${person.dancer_age} years`:''}</div><div class="parent">${person.dancer_age?'Parent: ':''}${esc(person.guardian_name)}${person.marketing_consent?' · Mailing list':''}<br>Source: ${esc(person.booking_source||'direct')}${privateInfo}${card?`<br><strong>${card.total_clips}-class pass: ${card.remaining_clips}/${card.total_clips} clips left · ${card.payment_status==='paid'?'Paid':'Pay at studio'}</strong>`:''}</div><div class="contact"><a href="mailto:${encodeURIComponent(person.email)}">EMAIL</a><a href="tel:${esc(person.phone)}">CALL</a><a href="https://wa.me/${whatsapp(person.phone)}" target="_blank" rel="noopener">WHATSAPP</a></div></div><div class="pass-actions"></div><button class="cancel-booking" type="button">CANCEL</button>`;
      const actions=row.querySelector('.pass-actions');
      const payment=document.createElement('button');payment.type='button';const current=card?.payment_status||person.payment_status||'pay_at_studio';payment.textContent=current==='paid'?'PAID AT STUDIO':'PAY AT STUDIO · MARK PAID';payment.onclick=async()=>{const next=current==='paid'?'pay_at_studio':'paid';if(!confirm('Change payment status to '+next+'?'))return;const {error}=await (card?client.rpc('admin_set_pass_payment_status_v1',{p_pass_card_id:card.id,p_payment_status:next}):client.rpc('admin_edit_payment_v1',{p_card:null,p_booking:person.id,p_total:0,p_left:0,p_price:0,p_status:next}));if(error)alert(error.message);else await loadDashboard()};actions.append(payment);
      if(card){const clip=document.createElement('button');clip.type='button';clip.textContent=use?'RESTORE CLIP':'USE 1 CLIP';clip.disabled=!use&&card.remaining_clips<=0;clip.onclick=async()=>{if(!confirm(use?'Restore this clip to the pass?':'Use one clip for this class?'))return;const {error}=await client.rpc(use?'admin_reverse_pass_clip':'admin_use_pass_clip',{p_pass_card_id:card.id,p_booking_id:person.id});if(error)alert(error.message);else await loadDashboard()};actions.append(clip)}
      row.querySelector('.cancel-booking').addEventListener('click',()=>cancelBooking(person,item));
      people.appendChild(row);
    });
    body.appendChild(section);
  });if(!body.children.length)body.innerHTML='<div class="empty">No classes on this day.</div>';}
  prev.onclick=()=>moveDay(-1);next.onclick=()=>moveDay(1);todayBtn.onclick=()=>{selectedDay=todayDay;adminSelectedDay=selectedDay;draw()};filter.onclick=()=>{bookedOnly=!bookedOnly;filter.textContent=bookedOnly?'BOOKED CLASSES':'ALL CLASSES';draw()};hiddenBtn.onclick=()=>{showHidden=!showHidden;hiddenBtn.textContent=showHidden?'HIDE HIDDEN':'SHOW HIDDEN';draw()};draw();
}

async function cancelBooking(person,item){
  if(!confirm(`Cancel ${person.dancer_name}'s booking for ${item.title}?`))return;
  const {error}=await client.from('bookings').update({
    status:'cancelled',cancelled_at:new Date().toISOString(),cancellation_reason:'Cancelled by admin',updated_at:new Date().toISOString()
  }).eq('id',person.id);
  if(error){alert(error.message);return}
  await loadDashboard();
}

client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_IN'&&session)start();
});
start();

function renderCustomers(bookings,passCards,roster,archives,calendlyContacts){
  let panel=document.getElementById('customerPanel');
  if(!panel){panel=document.createElement('section');panel.id='customerPanel';document.getElementById('classes').after(panel);}
  const groups=new Map();
  for(const b of bookings){
    const email=String(b.email||'').trim().toLowerCase();if(!email&&!b.phone)continue;
    const key=JSON.stringify([email||'phone:'+String(b.phone).replace(/\D/g,''),String(b.dancer_name||'').trim().toLowerCase()]);
    if(!groups.has(key))groups.set(key,{email,rows:[]});
    groups.get(key).rows.push(b);
  }
  const customers=[...groups.values()].map(c=>{
    const last=c.rows[c.rows.length-1],first=c.rows[0];
    const base={bookingId:last.id,paymentStatus:last.payment_status,email:c.email,name:last.guardian_name,dancer:last.dancer_name,age:last.dancer_age,phone:last.phone,first:first.first_source||first.booking_source||'unknown',source:last.booking_source||'unknown',count:c.rows.filter(b=>b.status==='confirmed').length,consent:last.marketing_consent===true};
    base.pass=[...passCards].reverse().find(p=>passMatches(p,{dancer_name:base.dancer,email:base.email,phone:base.phone})&&p.status!=='cancelled');return base;
  });
  for(const r of roster.filter(r=>r.status==='active')){
    const exists=customers.some(c=>String(c.dancer).trim().toLowerCase()===String(r.dancer_name).trim().toLowerCase());
    if(exists)continue;
    const base={rosterId:r.id,email:r.email||'',name:r.guardian_name||'Contact not added',dancer:r.dancer_name,age:r.dancer_age||'',phone:r.phone||'',first:'existing_customer',source:'existing_customer',count:0,consent:false};
    base.pass=[...passCards].reverse().find(p=>passMatches(p,{...r,roster_id:r.id})&&p.status!=='cancelled');customers.push(base);
  }
  const sameIdentity=(a,b)=>String(a.dancer||a.dancer_name||'').trim().toLowerCase()===String(b.dancer||b.dancer_name||'').trim().toLowerCase()&&((a.email&&b.email&&String(a.email).trim().toLowerCase()===String(b.email).trim().toLowerCase())||(a.phone&&b.phone&&whatsapp(a.phone)===whatsapp(b.phone))||(!a.email&&!a.phone&&!b.email&&!b.phone));
  for(const c of customers)c.archived=archives.some(a=>sameIdentity(c,a));
  panel.innerHTML='<h2>Customers</h2><p>Same dancer and matching email or phone are automatically combined.</p><label>Source <select id="customerSource"><option value="">All sources</option></select></label> <button type="button" id="showArchived">SHOW ARCHIVED</button><div id="customerRows"></div><div class="customer-export-actions"><button type="button" id="exportCustomers">EXPORT CUSTOMERS</button> <button type="button" id="exportCalendlyContacts">EXPORT '+calendlyContacts.length+' CALENDLY CONTACTS</button></div>';
  const select=panel.querySelector('select');
  for(const source of [...new Set(customers.map(c=>c.source))].sort()){const o=document.createElement('option');o.value=source;o.textContent=source;select.append(o);}
  let showArchived=false;
  const filtered=()=>customers.filter(c=>(showArchived?c.archived:!c.archived)&&(!select.value||c.source===select.value));
  function passVisual(card,dancer){const used=card.total_clips-card.remaining_clips;const clips=Array.from({length:card.total_clips},(_,i)=>'<span class="pass-clip '+(i<used?'used':'left')+'">'+(i<used?'×':'✓')+'</span>').join('');return '<section class="pass-card" aria-label="'+card.total_clips+'-class pass for '+esc(dancer)+'"><div class="pass-brand">NELLIES STUDIO · KOH LANTA</div><div class="pass-title">'+card.total_clips+' CLASS PASS</div><div class="pass-name">'+esc(dancer)+'</div><div class="pass-clips">'+clips+'</div><div class="pass-balance"><strong>'+card.remaining_clips+' LEFT</strong><span>'+card.price_per_class_thb+' THB / CLASS<br>'+(card.total_price_thb||card.price_per_class_thb*card.total_clips)+' THB TOTAL<br>'+(card.payment_status==='paid'?'PAID':'PAY AT STUDIO')+'<br>'+card.remaining_clips+' OF '+card.total_clips+' CLIPS REMAINING</span></div></section>'}
  function clipNumber(message,current){const raw=prompt(message,String(current));if(raw===null)return null;const n=Number(raw);if(!Number.isInteger(n)||n<0||n>10){alert('Enter a whole number from 0 to 10.');return null}return n}
  async function changePass(c,dialog){
const total=Number(dialog.querySelector('.payment-type').value),status=dialog.querySelector('.payment-state').value;
const remaining=total?Number(dialog.querySelector('.payment-left').value):0;
const price=total?Number(dialog.querySelector('.payment-price').value):0;
if(!Number.isInteger(remaining)||remaining<0||remaining>total||!Number.isInteger(price)||price<0){alert('Invalid clips or price');return false}
if(c.pass&&total===0&&!confirm('Switch to single payment? The existing pass will be archived.'))return false;
let card=c.pass?.id||null;
if(total&&!card){const {data,error}=await (c.rosterId?client.rpc('admin_create_roster_pass_card_v1',{p_roster_id:c.rosterId,p_total_clips:total,p_remaining_clips:remaining,p_price_per_class_thb:price}):client.rpc('admin_create_pass_card_v2',{p_dancer_name:c.dancer,p_guardian_name:c.name,p_email:c.email||null,p_phone:c.phone||null,p_total_clips:total,p_remaining_clips:remaining,p_price_per_class_thb:price}));if(error){alert(error.message);return false}card=data;}
const {error}=await client.rpc('admin_edit_payment_v1',{p_card:card,p_booking:c.bookingId||null,p_total:total,p_left:remaining,p_price:price,p_status:status});if(error){alert(error.message);return false}await loadDashboard();return true}
  function paymentEditor(c){return '<div style="display:grid;gap:8px;margin-top:15px"><label>Payment type <select class="payment-type"><option value="0">Single payment</option><option value="5">5-class pass</option><option value="10">10-class pass</option></select></label><label>Clips remaining <input class="payment-left" type="number" min="0" max="10"></label><label>THB / class <input class="payment-price" type="number" min="0"></label><label>Payment status <select class="payment-state"><option value="pay_at_studio">Pay at studio</option><option value="paid">Paid at studio</option></select></label></div>'}
  async function editCustomer(c){const dancer=prompt('Dancer name',c.dancer);if(dancer===null)return false;const guardian=prompt('Parent / contact',c.name==='Contact not added'?'':c.name);if(guardian===null)return false;const email=prompt('Email',c.email||'');if(email===null)return false;const phone=prompt('Phone',c.phone||'');if(phone===null)return false;const {error}=await client.rpc('admin_update_customer_v1',{p_dancer_name:c.dancer,p_email:c.email||null,p_phone:c.phone||null,p_roster_id:c.rosterId||null,p_new_dancer_name:dancer,p_new_guardian_name:guardian,p_new_email:email||null,p_new_phone:phone||null});if(error){alert(error.message);return false}await loadDashboard();return true}
  async function archiveCustomer(c,archive){const {error}=await client.rpc('admin_archive_customer_v1',{p_dancer_name:c.dancer,p_email:c.email||null,p_phone:c.phone||null,p_archive:archive});if(error){alert(error.message);return false}await loadDashboard();return true}
  function openCustomer(c){const dialog=document.createElement('dialog');dialog.className='customer-dialog';const phone=whatsapp(c.phone);dialog.innerHTML='<div class="customer-sheet"><div class="customer-sheet-head"><div><div class="pass-brand">CUSTOMER CARD</div><h2>'+esc(c.dancer)+'</h2><div class="sub">'+(c.age?esc(c.age)+' years · Parent / contact: ':'Contact: ')+esc(c.name)+'</div></div><button class="customer-close" type="button">CLOSE</button></div><div class="customer-details"><strong>Contact</strong><br>'+esc(c.email)+'<br>'+esc(c.phone)+'<div class="contact customer-contact"><a href="mailto:'+encodeURIComponent(c.email)+'">EMAIL</a><a href="tel:'+esc(c.phone)+'">CALL</a><a href="https://wa.me/'+phone+'" target="_blank" rel="noopener">WHATSAPP</a></div><br><strong>Customer history</strong><br>Confirmed bookings: '+c.count+'<br>First source: '+esc(c.first)+'<br>Latest source: '+esc(c.source)+'<br>Mailing list: '+(c.consent?'Yes':'No')+'</div>'+(c.pass?passVisual(c.pass,c.dancer):'<div class="pass-card"><div class="pass-brand">NELLIES STUDIO · KOH LANTA</div><div class="pass-title">NO CLIP CARD YET</div><div class="pass-name">Add the customer’s existing balance when ready.</div></div>')+paymentEditor(c)+'<div class="customer-card-actions"><button class="pass-edit" type="button">SAVE</button>'+'<button class="customer-edit" type="button">EDIT CUSTOMER</button><button class="customer-archive" type="button">'+(c.archived?'RESTORE CUSTOMER':'ARCHIVE CUSTOMER')+'</button><button class="customer-delete" type="button">DELETE CUSTOMER</button></div></div>';document.body.append(dialog);const close=()=>{dialog.close();dialog.remove()};dialog.querySelector('.customer-close').onclick=close;dialog.addEventListener('click',e=>{if(e.target===dialog)close()});const type=dialog.querySelector('.payment-type'),left=dialog.querySelector('.payment-left'),price=dialog.querySelector('.payment-price'),state=dialog.querySelector('.payment-state');type.value=String(c.pass?.total_clips||0);state.value=c.pass?.payment_status||c.paymentStatus||'pay_at_studio';const used=c.pass?c.pass.total_clips-c.pass.remaining_clips:0;const adult=c.pass?[350,360].includes(c.pass.price_per_class_thb):Number(c.age)>=16;function syncPayment(initial){const n=Number(type.value);left.parentElement.hidden=price.parentElement.hidden=!n;left.max=n;left.value=initial&&c.pass?c.pass.remaining_clips:Math.max(0,n-used);price.value=initial&&c.pass?c.pass.price_per_class_thb:n===5?(adult?360:320):n===10?(adult?350:290):0;}syncPayment(true);type.onchange=()=>{syncPayment(false);state.value='pay_at_studio'};dialog.querySelector('.pass-edit').onclick=async()=>{if(await changePass(c,dialog))close()};const paid=dialog.querySelector('.pass-paid');if(paid)paid.onclick=async()=>{const {error}=await client.rpc('admin_set_pass_payment_status_v1',{p_pass_card_id:c.pass.id,p_payment_status:'paid'});if(error)alert(error.message);else{close();await loadDashboard()}};dialog.querySelector('.customer-edit').onclick=async()=>{if(await editCustomer(c))close()};dialog.querySelector('.customer-archive').onclick=async()=>{if(await archiveCustomer(c,!c.archived))close()};dialog.querySelector('.customer-delete').onclick=async()=>{if(!confirm('Permanently delete '+c.dancer+'? This also deletes matching bookings and clip cards. Do not use for real customers with history.'))return;if(prompt('Type DELETE to confirm')!=='DELETE')return;const {error}=await client.rpc('admin_delete_test_customer_v1',{p_dancer_name:c.dancer,p_email:c.email||null,p_phone:c.phone||null,p_roster_id:c.rosterId||null});if(error){alert(error.message);return}close();await loadDashboard()};dialog.showModal()}
  function draw(){const root=panel.querySelector('#customerRows');root.innerHTML='';for(const c of filtered().sort((a,b)=>String(a.dancer||'').trim().localeCompare(String(b.dancer||'').trim(),'sv',{sensitivity:'base'}))){const row=document.createElement('button');row.type='button';row.className='customer-summary';row.innerHTML='<span><strong>'+esc(c.dancer)+(c.age?' · '+esc(c.age)+' years':'')+'</strong><small>'+esc(c.name)+' · '+esc(c.phone)+'</small></span><span class="clip-badge">'+(c.pass?c.pass.remaining_clips+'/'+c.pass.total_clips+' CLIPS':'NO CARD')+'</span>';row.onclick=()=>openCustomer(c);root.append(row)}if(!root.children.length)root.innerHTML='<p>No customers.</p>';}
  select.addEventListener('change',draw);panel.querySelector('#showArchived').onclick=()=>{showArchived=!showArchived;panel.querySelector('#showArchived').textContent=showArchived?'SHOW ACTIVE':'SHOW ARCHIVED';draw()};draw();
  panel.querySelector('#exportCustomers').addEventListener('click',()=>{
    const quote=v=>{let t=String(v??'');if(/^[\s]*[=+@-]/.test(t)||/^[\t\r\n]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
    const rows=[['Dancer name','Age','Parent / contact','Email','Phone','First source','Latest booking source','Confirmed bookings','Latest marketing consent','Pass clips left','Pass total clips'],...filtered().map(c=>[c.dancer,c.age,c.name,c.email,c.phone,c.first,c.source,c.count,c.consent?'Yes':'No',c.pass?.remaining_clips??'',c.pass?.total_clips??''])];
    const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nellies-studio-customers.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  panel.querySelector('#exportCalendlyContacts').addEventListener('click',()=>{
    const quote=v=>{let t=String(v??'');if(/^[\s]*[=+@-]/.test(t)||/^[\t\r\n]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
    const rows=[['Name','Email','Phone','First event','Last event','Last event name','Event count','Active invitations','Cancelled invitations','UTM source','UTM medium','Marketing consent'],...calendlyContacts.map(c=>[c.name,c.email,c.phone,c.first_event_at,c.last_event_at,c.last_event_name,c.event_count,c.active_invites,c.cancelled_invites,c.utm_source,c.utm_medium,'No'])];
    const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nellies-studio-calendly-contacts.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}

function occupancyColor(n,cap){return n<4?'#df6868':n>=cap?'#65b78b':'#85a9df'}
function occupancyLabel(n,cap){return n<4?'Below minimum':n>=cap?'Full':'Minimum reached'}
function renderStatistics(sessions,bookings,roster,passCards,passUses,coursePassUses){
 const occupied=x=>x.course_id?roster.filter(r=>r.course_id===x.course_id&&r.status==='active').length:bookings.filter(b=>b.status==='confirmed'&&b.session_id===x.id).length;
 const panel=document.getElementById('statsPanel');if(!panel)return;
 const old=panel.querySelector('select')?.value||'week';
 panel.innerHTML='<h2>Statistics</h2><p class="sub">Thailand time · refresh for latest data</p><label>Period <select id="statsPeriod"><option value="week">This week</option><option value="lastweek">Last week</option><option value="month">This month</option><option value="lastmonth">Last month</option><option value="all">All time</option></select></label><div id="statsBody"></div>';
 const select=panel.querySelector('select');select.value=old;
 let statsTab=panel.dataset.statsTab||'overview';
 const tabs=document.createElement('div');tabs.style.cssText='display:flex;gap:6px;margin:12px 0;flex-wrap:wrap';
 for(const [value,label] of [['overview','Overview'],['classes','Classes'],['rental','Rental']]){const btn=document.createElement('button');btn.type='button';btn.dataset.statsTab=value;btn.textContent=label;btn.style.cssText='flex:1;padding:12px 6px;min-width:0;color:#fff;border:1px solid #777;border-radius:8px;font-weight:600;font-size:14px;appearance:none;cursor:pointer';btn.onclick=()=>{statsTab=value;panel.dataset.statsTab=value;draw()};tabs.append(btn)}
 panel.querySelector('#statsBody').before(tabs);

 const day=v=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
 const date=v=>new Date(day(v)+'T00:00:00Z');
 const iso=d=>d.toISOString().slice(0,10);
 const add=(d,n)=>new Date(+d+n*86400000);
 const key=b=>JSON.stringify([(String(b.email||'').trim().toLowerCase()||'phone:'+String(b.phone||'').replace(/\D/g,'')),String(b.dancer_name||'').trim().toLowerCase()]);
 const colors=['#7299df','#d87ca8','#e7b55e','#54b5a3','#8fbd70','#a28ad4','#dc896a','#92929b'];
 const sourceColor=k=>({facebook:'#7299df',instagram:'#d87ca8',google_maps:'#e7b55e',google:'#a28ad4',flyer_video:'#54b5a3',flyer:'#46a99b',direct:'#92929b',whatsapp:'#8fbd70',phone:'#dc896a',walk_in:'#b4a36e',recommendation:'#c98be1'}[k]||'#777');
 const labels={facebook:'Facebook',instagram:'Instagram',google_maps:'Google Maps',google:'Google Search',flyer_video:'QR code / flyer',flyer:'Flyer',direct:'Direct / unknown',whatsapp:'WhatsApp',phone:'Phone',walk_in:'Walk-in',recommendation:'Recommendation',unknown:'Unknown'};
 function draw(){
 const today=date(Date.now()), monday=add(today,-((today.getUTCDay()+6)%7));
 let lo='',hi='9999-12-31';
 if(select.value==='week'){lo=iso(monday);hi=iso(add(monday,7))}
 if(select.value==='lastweek'){lo=iso(add(monday,-7));hi=iso(monday)}
 if(select.value==='month'||select.value==='lastmonth'){const y=today.getUTCFullYear(),m=today.getUTCMonth()+(select.value==='lastmonth'?-1:0);lo=iso(new Date(Date.UTC(y,m,1)));hi=iso(new Date(Date.UTC(y,m+1,1)))}
 const within=v=>v&&day(v)>=lo&&day(v)<hi;
 const rows=bookings.filter(b=>within(b.created_at)), confirmed=rows.filter(b=>b.status==='confirmed'), cancelled=rows.filter(b=>b.status==='cancelled');
 const prior=new Set(bookings.filter(b=>b.status==='confirmed'&&day(b.created_at)<lo).map(key));
 const unique=new Set(confirmed.map(key)), returning=[...unique].filter(k=>prior.has(k)).length;
 const rentals=sessions.filter(x=>within(x.starts_at)&&x.status!=='cancelled'&&x.activity_type==='rental');
 const rentalTotal=rentals.reduce((n,x)=>n+Number(x.price_thb||0),0),rentalPaid=rentals.filter(x=>/^Paid in full\b/i.test(x.admin_note||'')).reduce((n,x)=>n+Number(x.price_thb||0),0),rentalHours=rentals.reduce((n,x)=>n+(+new Date(x.ends_at)-+new Date(x.starts_at))/3600000,0);
 const cls=sessions.filter(x=>within(x.starts_at)&&x.status!=='cancelled'&&x.activity_type!=='rental'), ids=new Set(cls.map(x=>x.id));
 const seats=cls.reduce((n,x)=>n+Number(x.capacity||0),0), filled=cls.reduce((n,x)=>n+occupied(x),0);
 const counts=new Map();for(const b of confirmed){const k=b.booking_source||'unknown';counts.set(k,(counts.get(k)||0)+1)}
 const sources=[...counts].sort((a,b)=>b[1]-a[1]);let offset=0;
 const rings=sources.map(([k,n],i)=>{const pct=n/confirmed.length*100,part='<circle cx="100" cy="100" r="72" fill="none" stroke="'+sourceColor(k)+'" stroke-width="30" pathLength="100" stroke-dasharray="'+pct+' '+(100-pct)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 100 100)"/>';offset+=pct;return part}).join('');
 const legend=sources.map(([k,n],i)=>'<div class="statline"><span><i style="background:'+sourceColor(k)+'"></i>'+esc(labels[k]||k)+'</span><strong>'+n+' · '+Math.round(n/confirmed.length*100)+'%</strong></div>').join('');
 const weeks=Array.from({length:8},(_,i)=>add(monday,(i-7)*7)).map(d=>[iso(d),bookings.filter(b=>b.status==='confirmed'&&day(b.created_at)>=iso(d)&&day(b.created_at)<iso(add(d,7))).length]);
 const max=Math.max(1,...weeks.map(x=>x[1]));
 const bar=(label,n,total)=>'<div class="statline"><span>'+esc(label)+'</span><strong>'+n+'/'+total+'</strong></div><div class="statbar"><div style="width:'+Math.min(100,total?n/total*100:0)+'%"></div></div>';
 const groups=new Map();for(const x of cls){const k=x.title+' · '+(x.age_group||'');const g=groups.get(k)||[0,0];g[0]+=occupied(x);g[1]+=Number(x.capacity||0);groups.set(k,g)}
 const occupancy=cls.map(x=>{const n=occupied(x),cap=Number(x.capacity||0),color=occupancyColor(n,cap);return '<div class="statline"><span>'+esc(x.title)+' · '+esc(x.age_group||'')+'<br><small>'+esc(formatDate(x.starts_at))+' · '+esc(formatTime(x.starts_at))+'</small></span><strong style="color:'+color+'">'+n+'/'+cap+'</strong></div><div class="statbar"><div style="background:'+color+';width:'+Math.min(100,cap?n/cap*100:0)+'%"></div></div><div class="statline" style="color:'+color+'"><span>'+occupancyLabel(n,cap)+'</span><span>'+(cap?Math.round(n/cap*100):0)+'%</span></div>'}).join('');
 const coords=weeks.map(([d,n],i)=>[28+i*39,110-n/max*85,n,d]);
 const trend='<svg viewBox="0 0 320 145" width="100%" role="img" aria-label="Weekly confirmed bookings"><path d="M28 25 V110 H301" stroke="#555" fill="none"/><polyline points="'+coords.map(p=>p[0]+','+p[1]).join(' ')+'" fill="none" stroke="#85a9df" stroke-width="2.5"/>'+coords.map(([x,y,n,d])=>'<circle cx="'+x+'" cy="'+y+'" r="3" fill="#85a9df"/><text x="'+x+'" y="'+(y-8)+'" fill="white" text-anchor="middle" font-size="10">'+n+'</text><text x="'+x+'" y="129" fill="#aaa" text-anchor="middle" font-size="8">'+d.slice(5)+'</text>').join('')+'</svg>';
 const metric=(label,value)=>'<div class="statcard"><small>'+label+'</small><strong>'+value+'</strong></div>';
 const sessionMap=new Map(sessions.map(x=>[x.id,x]));
 const free=b=>['nellie','susan'].includes(String(b.dancer_name||'').trim().toLowerCase());
 const redeemed=new Set(passUses.filter(u=>!u.reversed_at).map(u=>u.booking_id));
 const single=bookings.filter(b=>b.status==='confirmed'&&!free(b)&&!redeemed.has(b.id)&&!sessionMap.get(b.session_id)?.course_id&&sessionMap.get(b.session_id)?.status!=='cancelled'&&within(sessionMap.get(b.session_id)?.starts_at));
 const amount=b=>Number(b.total_price_thb??((sessionMap.get(b.session_id)?.price_thb||0)*(b.participant_count||1)));
 const paidSingle=single.filter(b=>b.payment_status==='paid');
 const drop=paidSingle.filter(b=>sessionMap.get(b.session_id)?.activity_type!=='private').reduce((n,b)=>n+amount(b),0);
 const priv=paidSingle.filter(b=>sessionMap.get(b.session_id)?.activity_type==='private').reduce((n,b)=>n+amount(b),0);
 const due=single.filter(b=>b.payment_status!=='paid').reduce((n,b)=>n+amount(b),0);
 const cards=passCards.filter(c=>c.status!=='cancelled'&&!free(c)&&within(c.created_at));
 const passPaid=cards.filter(c=>c.payment_status==='paid').reduce((n,c)=>n+Number(c.total_price_thb??c.total_clips*c.price_per_class_thb),0);
 const historicalPaidIds=new Set(['af4d7652-0431-426f-be46-a6d0293190ad','0e918276-5161-4310-93c0-d082beb59da4','218499b1-ce52-4386-abaf-ed0804d11058','a2ba4f0e-ad11-4511-a6ac-4228a055a5c9','fc86b225-f907-4013-afa5-c072faa5f048','61919f9a-f472-44d6-8280-27f2ba3362bd','c2b011a0-1a68-4de3-ad42-eacf9825a813','099f7817-870b-41a8-ac43-638cb3cd1f01']);
 const coursePaid=roster.filter(r=>historicalPaidIds.has(r.id)&&within(r.created_at)).length*2900;
 const clips=passUses.filter(u=>!u.reversed_at&&within(u.used_at)).length+coursePassUses.filter(u=>!u.reversed_at&&within(u.used_at)).length;
 const taught=cls.filter(x=>x.activity_type==='regular'&&new Date(x.ends_at).getTime()<=Date.now()&&(x.status==='completed'||occupied(x)>0||x.confirmed_to_run_at)).length;
 const teacher=taught*1000;
 const dancePaid=drop+priv+passPaid+coursePaid;
 const finance='<div class="statcard"><h3>Dance payments</h3><div class="statgrid">'+metric('Drop-in paid',drop+' THB')+metric('Private paid',priv+' THB')+metric('Pass cards paid',passPaid+' THB')+metric('Full courses paid',coursePaid+' THB')+metric('Single payments outstanding',due+' THB')+metric('Clips used',clips)+metric('Recorded dance revenue',dancePaid+' THB')+metric('Teacher cost (estimated)',teacher+' THB')+'</div><p class="sub">Historical course payments allocated to roster import date; passes by creation date; single payments by session date. Not actual payment dates. Teacher cost counts past non-cancelled regular sessions with bookings, confirmation or completed status. New full course payments require separate registration.</p></div>';
 const rentalHtml='<div class="statcard"><h3>Studio rental</h3><div class="statgrid">'+metric('Booked revenue',rentalTotal+' THB')+metric('Paid',rentalPaid+' THB')+metric('Outstanding',(rentalTotal-rentalPaid)+' THB')+metric('Rental hours',rentalHours)+metric('Rentals',rentals.length)+'</div>'+((select.value==='month'||select.value==='lastmonth')?'<p>Monthly rent covered: '+(rentalTotal/10500*100).toFixed(1)+'% booked · '+(rentalPaid/10500*100).toFixed(1)+'% paid (10,500 THB rent)</p>':'')+'</div>';
 const classesHtml='<div class="statgrid">'+metric('Confirmed bookings',confirmed.length)+metric('Cancelled bookings',cancelled.length)+metric('Class occupancy',seats?Math.round(filled/seats*100)+'%':'—')+metric('Unique dancers',unique.size)+'</div><div class="statcard"><h3>Booking sources</h3><svg viewBox="0 0 200 200" style="display:block;width:min(100%,250px);margin:auto" role="img" aria-label="Confirmed bookings by source"><circle cx="100" cy="100" r="72" fill="none" stroke="#333" stroke-width="30"/>'+rings+'<text x="100" y="99" fill="white" font-size="30" text-anchor="middle">'+confirmed.length+'</text><text x="100" y="118" fill="#aaa" font-size="11" text-anchor="middle">Bookings</text></svg>'+ (legend||'<p>No confirmed bookings in this period.</p>')+'</div><div class="statcard"><h3>Booking growth · last 8 weeks</h3>'+trend+'</div><div class="statcard"><h3>Class occupancy</h3>'+(occupancy||'<p>No classes in this period.</p>')+'<p class="sub">Based on class date, including active course participants. Booking-source statistics count recorded bookings only.</p></div><div class="statcard"><h3>New vs returning dancers</h3>'+bar('New in recorded history',unique.size-returning,unique.size)+bar('Returning from earlier periods',returning,unique.size)+'<p class="sub">Matched by dancer name and email. Cancellations counted by original booking date. Dance revenue not tracked here yet.</p></div>';
 const active=cls.filter(x=>occupied(x)>0);
 const intervals=[...active,...rentals].map(x=>[+new Date(x.starts_at),+new Date(x.ends_at)]).filter(x=>Number.isFinite(x[0])&&x[1]>x[0]).sort((a,b)=>a[0]-b[0]);
 let merged=[];for(const v of intervals){const last=merged[merged.length-1];if(last&&v[0]<=last[1])last[1]=Math.max(last[1],v[1]);else merged.push(v.slice())}
 const bookedHours=merged.reduce((n,v)=>n+(v[1]-v[0])/3600000,0);
 const classHours=active.reduce((n,x)=>n+(+new Date(x.ends_at)-+new Date(x.starts_at))/3600000,0);
 const fmt=n=>Number(n.toFixed(2)).toLocaleString('en-US');
 const overview='<div class="statgrid">'+metric('Studio booked hours',fmt(bookedHours)+' h')+metric('Dance activity hours',fmt(classHours)+' h')+metric('Rental hours',fmt(rentalHours)+' h')+metric('Booked dance sessions',active.length)+metric('Studio rentals',rentals.length)+metric('Rental revenue',fmt(rentalTotal)+' THB')+'</div><p class="sub">Booked hours count occupied dance sessions and reserved rentals, without double-counting overlapping times. Studio utilisation percentage requires defined opening hours.</p>'+((select.value==='month'||select.value==='lastmonth')?'<div class="statcard"><h3>Rent coverage · rental only</h3><p>'+ (rentalTotal/10500*100).toFixed(1)+'% booked · '+(rentalPaid/10500*100).toFixed(1)+'% paid</p></div>':'');
 panel.querySelector('#statsBody').innerHTML=statsTab==='rental'?rentalHtml:statsTab==='classes'?finance+classesHtml:'<div class="statcard"><h3>Recorded revenue</h3><div class="statgrid">'+metric('Dance paid',dancePaid+' THB')+metric('Rental paid',rentalPaid+' THB')+metric('Total recorded paid',(dancePaid+rentalPaid)+' THB')+metric('Teacher cost (estimated)',teacher+' THB')+metric('After teacher cost',(dancePaid+rentalPaid-teacher)+' THB')+'</div><p class="sub">Payment dates unavailable; teacher cost estimated from past booked or confirmed regular sessions.</p></div>'+overview;
 panel.querySelectorAll('[data-stats-tab]').forEach(btn=>{const on=btn.dataset.statsTab===statsTab;btn.setAttribute('aria-pressed',String(on));btn.style.background=on?'#f5f5f5':'#171717';btn.style.color=on?'#111':'#fff';btn.style.borderColor=on?'#f5f5f5':'#777';});
 }
 select.addEventListener('change',draw);draw();
}

function renderManual(sessions,bookings){
 let panel=document.getElementById('manualPanel');
 if(!panel){panel=document.createElement('section');panel.id='manualPanel';document.getElementById('classes').before(panel);}
 panel.innerHTML='<details class="statcard" id="manualDetails"><summary class="hidden">Add booking</summary><form id="manualForm" style="display:grid;gap:10px;margin-top:15px"><label>Class<select name="session" required></select></label><label>Dancer name<input name="dancer" required minlength="2" maxlength="100"></label><label>Age<input name="age" type="number" min="2" max="99" required></label><label>Parent / contact (required for children)<input name="guardian" maxlength="100"></label><label>Email<input name="email" type="email" maxlength="254"></label><label>Phone<input name="phone" type="tel" minlength="6" maxlength="40"></label><small>At least one contact method required.</small><label>Booking source<select name="source" required><option value="">Choose source</option></select></label><label><input name="consent" type="checkbox" style="width:auto"> Customer agreed to marketing emails</label><button type="submit">SAVE BOOKING</button><div role="status" id="manualStatus"></div></form></details>';
 panel.classList.add('hidden');
 const f=panel.querySelector('form'), sel=f.elements.session;
 const toggle=document.getElementById('manualToggle');if(toggle){toggle.setAttribute('aria-expanded','false');toggle.onclick=()=>{const open=panel.classList.contains('hidden');panel.classList.toggle('hidden',!open);panel.querySelector('details').open=open;toggle.setAttribute('aria-expanded',String(open));};}
 for(const x of sessions.filter(x=>x.status==='scheduled'&&new Date(x.starts_at)>new Date())){const n=bookings.filter(b=>b.session_id===x.id&&b.status==='confirmed').length;const o=new Option(x.title+' · '+formatDate(x.starts_at)+' '+formatTime(x.starts_at)+' · '+n+'/'+x.capacity,x.id);o.disabled=n>=x.capacity;sel.add(o);}
 sel.selectedIndex=-1;
 for(const [k,v] of Object.entries({whatsapp:'WhatsApp',phone:'Phone',walk_in:'Walk-in',facebook:'Facebook',instagram:'Instagram',google_maps:'Google Maps',flyer:'Flyer',recommendation:'Recommendation',other:'Other'}))f.elements.source.add(new Option(v,k));
 f.querySelectorAll('input:not([type=checkbox]),select').forEach(x=>{x.style.cssText='display:block;width:100%;box-sizing:border-box;background:#111;color:white;border:1px solid #555;border-radius:5px;padding:10px;margin-top:4px'});
 f.addEventListener('submit',async ev=>{ev.preventDefault();const d=new FormData(f),status=panel.querySelector('#manualStatus'),btn=f.querySelector('button');const email=String(d.get('email')).trim(),phone=String(d.get('phone')).trim(),age=Number(d.get('age')),guardian=String(d.get('guardian')).trim();if(!email&&!phone){status.textContent='Enter email or phone.';return}if(age<18&&guardian.length<2){status.textContent='Enter parent name.';return}if(d.has('consent')&&!email){status.textContent='Email required for mailing list.';return}btn.disabled=true;try{const {error}=await client.rpc('admin_add_booking',{p_session_id:d.get('session'),p_dancer_name:String(d.get('dancer')).trim(),p_dancer_age:age,p_guardian_name:guardian,p_email:email||null,p_phone:phone||null,p_source:d.get('source'),p_consent:d.has('consent')});if(error)throw error;await loadDashboard();alert('Booking saved.');}catch(e){status.textContent=e.message||'Could not save booking.';btn.disabled=false;}});
}

async function openManageClasses(){
 let panel=document.getElementById('managePanel');
 if(panel){panel.remove();return}
 panel=document.createElement('section');panel.id='managePanel';panel.className='statcard';document.querySelector('.top-actions').after(panel);
 panel.textContent='Loading class templates…';
 const {data:templates,error}=await client.from('class_templates').select('id,name,age_group,duration_minutes,default_capacity,default_price_thb,active').order('name');
 if(error){panel.textContent=error.message;return}
 panel.innerHTML=`<h3>Manage Classes</h3><form style="display:grid;gap:10px"><label>Activity type<select name="activity"><option value="regular">Regular dance class</option><option value="extra">Extra class</option><option value="private">Private lesson</option><option value="rental">Studio rental</option><option value="school">School activity</option><option value="other">Other / Block time</option></select></label><label id="customTitle" hidden>Activity name<input name="customTitle" maxlength="100" disabled></label><label style="display:flex;align-items:center;gap:10px"><input type="checkbox" name="online" checked> Available for online booking</label><label id="templateLabel">Class template<select name="template" required>${templates.filter(t=>t.active&&!t.name.startsWith('Poi')).map(t=>`<option value="${esc(t.id)}">${esc(t.name)} · ${esc(t.age_group)}</option>`).join('')}</select></label><label>Date<input name="date" type="date" required></label><label>Start time (Thailand)<input name="time" type="time" required></label><label id="rentalEnd" hidden>End time (Thailand)<input name="endTime" type="time" disabled></label><label id="durationLabel">Duration (minutes)<input name="duration" type="number" min="15" max="240" required></label><label id="priceLabel"><span>Price (THB)</span><input name="price" type="number" min="0" required></label><label id="capacityLabel">Maximum participants<input name="capacity" type="number" min="4" max="50" required></label><label>Repeat<select name="repeat"><option value="once">One-time only</option><option value="weekly">Weekly</option><option value="course">8-week course</option></select></label><label id="repeatWeeks" hidden>Number of classes (including first)<input name="weeks" type="number" min="2" max="16" value="2" disabled></label><button class="primary">SAVE CLASS</button><div role="status"></div></form>`;
 const f=panel.querySelector('form'),e=f.elements;for(const x of panel.querySelectorAll('input,select'))x.style.cssText='display:block;width:100%;background:#111;color:white;border:1px solid #555;border-radius:5px;padding:10px;margin-top:5px';
 e.online.style.cssText="width:18px;height:18px;margin:0;flex:none";
 function defaults(){const t=templates.find(t=>t.id===e.template.value);if(t){e.duration.value=t.duration_minutes;e.price.value=t.default_price_thb;e.capacity.value=t.default_capacity}}
 e.template.onchange=()=>{defaults();if(e.repeat.value==='course')e.price.value=2900};defaults();
 e.activity.onchange=()=>{const custom=!["regular","extra"].includes(e.activity.value);panel.querySelector("#customTitle").hidden=!custom;e.customTitle.disabled=!custom;e.customTitle.required=custom;panel.querySelector("#templateLabel").hidden=custom;e.template.disabled=custom;e.online.checked=!custom;if(custom){e.duration.value=60;e.price.value=0;e.capacity.value=8;e.customTitle.value=e.activity.options[e.activity.selectedIndex].text;}else defaults();const rental=e.activity.value==="rental";panel.querySelector("#rentalEnd").hidden=!rental;e.endTime.disabled=!rental;e.endTime.required=rental;panel.querySelector("#durationLabel").hidden=rental;e.duration.disabled=rental;panel.querySelector("#capacityLabel").hidden=rental;e.capacity.disabled=rental;panel.querySelector("#customTitle").firstChild.textContent=rental?"Customer / Rental name":"Activity name";panel.querySelector("#priceLabel span").textContent=rental?"Total rental price (THB)":"Price (THB)";f.querySelector("button").textContent=rental?"SAVE RENTAL":"SAVE CLASS";if(rental){e.capacity.value=1;e.customTitle.value="";e.repeat.value="once";panel.querySelector("#repeatWeeks").hidden=true;e.weeks.disabled=true;e.weeks.required=false;} }; 
 e.repeat.onchange=()=>{const weekly=e.repeat.value==="weekly",course=e.repeat.value==="course";e.weeks.value=course?8:2;panel.querySelector("#repeatWeeks").hidden=!weekly;e.weeks.disabled=!weekly;e.weeks.required=weekly;panel.querySelector('#priceLabel span').textContent=course?'Total course price (THB)':'Price (THB)';if(course){e.activity.value='regular';e.activity.onchange();e.online.checked=true;e.price.value=2900}else if(e.activity.value!=='rental')defaults();if(e.activity.value==='rental')panel.querySelector('#priceLabel span').textContent='Total rental price (THB)';};
 f.onsubmit=async ev=>{
   ev.preventDefault();
   const status=f.querySelector('[role=status]'),button=f.querySelector('button'),t=templates.find(t=>t.id===e.template.value),custom=!["regular","extra"].includes(e.activity.value);
   if(!custom&&!t)return;if(custom&&!e.customTitle.value.trim())return;
   const start=new Date(e.date.value+'T'+e.time.value+':00+07:00');
   if(!Number.isFinite(+start)||+start<=Date.now()){status.textContent='Choose a future date and time.';return}
   const rental=e.activity.value==="rental";const duration=rental?(+new Date(e.date.value+"T"+e.endTime.value+":00+07:00")-+start)/60000:Number(e.duration.value);if(!Number.isFinite(duration)||duration<=0){status.textContent="End time must be after start time.";return;}
   button.disabled=true;
   try{
     if(e.repeat.value==='course'){
       const {error}=await client.rpc('admin_create_course_v1',{p_template_id:t.id,p_start:start.toISOString(),p_duration_minutes:Number(e.duration.value),p_capacity:Number(e.capacity.value),p_total_price_thb:Number(e.price.value)});
       if(error)throw error;
       status.textContent='8-week course saved with all 8 classes.';
       await loadDashboard();return;
     }
     const rows=Array.from({length:e.repeat.value==="weekly"?Number(e.weeks.value):1},(_,i)=>{const ms=+start+i*604800000;return {calendar_test_enabled:true,activity_type:e.activity.value,online_bookable:e.online.checked,template_id:custom?null:t.id,title:custom?e.customTitle.value.trim():t.name,age_group:custom?null:t.age_group,starts_at:new Date(ms).toISOString(),ends_at:new Date(ms+duration*60000).toISOString(),capacity:rental?1:Number(e.capacity.value),price_thb:Number(e.price.value),status:'scheduled'}});
     const existing=await client.from('class_sessions').select('starts_at,ends_at,status').lt('starts_at',rows.at(-1).ends_at).gt('ends_at',rows[0].starts_at);
     if(existing.error)throw existing.error;
     if(rows.some(r=>existing.data.some(x=>x.status==='scheduled'&&+new Date(x.starts_at)<+new Date(r.ends_at)&&+new Date(x.ends_at)>+new Date(r.starts_at))))throw new Error('A class already overlaps one of these times.');
     const result=await client.from('class_sessions').insert(rows);if(result.error)throw result.error;
     status.textContent=rows.length+(rental?' rental(s) saved.':' class(es) saved.');await loadDashboard();
   }catch(err){status.textContent=err.message}finally{button.disabled=false}
 };
}
document.getElementById('manageToggle')?.addEventListener('click',openManageClasses);

function renderCourseOverview(sessions,bookings,roster){
  let panel=document.getElementById('courseOverview');
  if(!panel){panel=document.createElement('section');panel.id='courseOverview';document.getElementById('classes').after(panel);}
  panel.replaceChildren();
  const heading=document.createElement('h2');heading.textContent='Ongoing 8-week courses';panel.append(heading);
  const groups=new Map();
  for(const s of sessions){if(!s.course_id)continue;if(!groups.has(s.course_id))groups.set(s.course_id,[]);groups.get(s.course_id).push(s);}
  if(!groups.size){const p=document.createElement('p');p.textContent='No linked courses yet.';panel.append(p);return;}
  for(const list of groups.values()){
    list.sort((a,b)=>a.course_week-b.course_week);
    const section=document.createElement('section');
    section.className='statcard';
    section.style.borderLeft='5px solid '+activityColor(list[0]);
    const title=document.createElement('h3');title.textContent=list[0].age_group;section.append(title);
    const n=roster.filter(r=>r.course_id===list[0].course_id&&r.status==='active').length;
    const names=roster.filter(r=>r.course_id===list[0].course_id&&r.status==='active').map(r=>r.dancer_name).join(', ');
    const next=list.find(s=>s.status==='scheduled'&&new Date(s.starts_at)>new Date());
    const remaining=Math.max(0,list[0].capacity-n);
    const summary=document.createElement('p');summary.innerHTML='<strong style="font-size:18px;color:'+occupancyColor(n,list[0].capacity)+'">'+n+'/'+list[0].capacity+' participants · '+(remaining?remaining+' places remaining':'Full')+'</strong><br><span class="sub">Wednesdays '+esc(formatTime(list[0].starts_at))+'–'+esc(formatTime(list[0].ends_at))+' · '+esc(formatDate(list[0].starts_at))+'–'+esc(formatDate(list.at(-1).starts_at))+'</span>';section.append(summary);
    const people=document.createElement('p');people.textContent=names;section.append(people);
    const status=document.createElement('p');status.className='sub';status.textContent='Online booking closed'+(next?' · Next class: week '+next.course_week+', '+formatDate(next.starts_at):'');section.append(status);
    panel.append(section);
  }
}
