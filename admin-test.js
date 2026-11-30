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

document.getElementById('sendLink').addEventListener('click',async event=>{
  event.currentTarget.disabled=true;
  loginStatus.textContent='Sending…';
  const {error}=await client.auth.signInWithOtp({
    email:ADMIN_EMAIL,
    options:{emailRedirectTo:'https://nelliesstudio.com/admin-test.html',shouldCreateUser:true}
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
  location.replace('admin-test.html');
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
  document.getElementById('adminSub').textContent=`Live test data · signed in as ${email}`;
  await loadDashboard();
}

async function loadDashboard(){
  const root=document.getElementById('classes');
  root.innerHTML='<div class="loading">Loading bookings…</div>';
  const now=new Date(Date.now()-24*60*60*1000).toISOString();
  const [sessionsResult,bookingsResult]=await Promise.all([
    client.from('class_sessions').select('id,title,age_group,starts_at,ends_at,capacity,status').gte('starts_at',now).order('starts_at'),
    client.from('bookings').select('id,session_id,dancer_name,dancer_age,guardian_name,email,phone,status,marketing_consent,booking_source,first_source,cancellation_token,created_at').order('created_at')
  ]);
  if(sessionsResult.error||bookingsResult.error){
    root.innerHTML=`<div class="error">${esc(sessionsResult.error?.message||bookingsResult.error?.message||'Could not load bookings.')}</div>`;
    return;
  }
  render(sessionsResult.data,bookingsResult.data);
  renderCustomers(bookingsResult.data);
}

function render(sessions,bookings){
  const root=document.getElementById('classes');
  root.innerHTML='';
  if(!sessions.length){root.innerHTML='<div class="empty">No upcoming classes.</div>';return}
  sessions.forEach((item,index)=>{
    const list=bookings.filter(b=>b.session_id===item.id&&b.status==='confirmed');
    const section=document.createElement('section');
    section.className=`class${index===0?' open':''}`;
    section.innerHTML=`<button class="class-head"><span><span class="time">${esc(formatDate(item.starts_at))} · ${esc(formatTime(item.starts_at))}–${esc(formatTime(item.ends_at))}</span><span class="name">${esc(item.title)}${item.age_group?` · ${esc(item.age_group)}`:''}</span></span><span class="count">${list.length}/${item.capacity}</span></button><div class="people"></div>`;
    section.querySelector('.class-head').addEventListener('click',()=>section.classList.toggle('open'));
    const people=section.querySelector('.people');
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
    list.forEach(person=>{
      const row=document.createElement('div');
      row.className='person';
      row.innerHTML=`<div><div class="dancer">${esc(person.dancer_name)}${person.dancer_age?` · ${person.dancer_age} years`:''}</div><div class="parent">Parent: ${esc(person.guardian_name)}${person.marketing_consent?' · Mailing list':''}<br>Source: ${esc(person.booking_source||'direct')}</div><div class="contact"><a href="mailto:${encodeURIComponent(person.email)}">EMAIL</a><a href="tel:${esc(person.phone)}">CALL</a><a href="https://wa.me/${whatsapp(person.phone)}" target="_blank" rel="noopener">WHATSAPP</a></div></div><button class="cancel-booking" type="button">CANCEL</button>`;
      row.querySelector('.cancel-booking').addEventListener('click',()=>cancelBooking(person,item));
      people.appendChild(row);
    });
    root.appendChild(section);
  });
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

function renderCustomers(bookings){
  let panel=document.getElementById('customerPanel');
  if(!panel){panel=document.createElement('section');panel.id='customerPanel';document.getElementById('classes').after(panel);}
  const groups=new Map();
  for(const b of bookings){
    const email=String(b.email||'').trim().toLowerCase();if(!email)continue;
    const key=JSON.stringify([email,String(b.dancer_name||'').trim().toLowerCase()]);
    if(!groups.has(key))groups.set(key,{email,rows:[]});
    groups.get(key).rows.push(b);
  }
  const customers=[...groups.values()].map(c=>{
    const last=c.rows[c.rows.length-1],first=c.rows[0];
    return {email:c.email,name:last.guardian_name,dancer:last.dancer_name,age:last.dancer_age,phone:last.phone,first:first.first_source||first.booking_source||'unknown',source:last.booking_source||'unknown',count:c.rows.filter(b=>b.status==='confirmed').length,consent:last.marketing_consent===true};
  });
  panel.innerHTML='<h2>Customers</h2><p>Test data · grouped by dancer and email · latest recorded consent</p><label>Source <select id="customerSource"><option value="">All sources</option></select></label> <button type="button" id="exportCustomers">EXPORT CSV</button><div id="customerRows"></div>';
  const select=panel.querySelector('select');
  for(const source of [...new Set(customers.map(c=>c.source))].sort()){const o=document.createElement('option');o.value=source;o.textContent=source;select.append(o);}
  const filtered=()=>customers.filter(c=>!select.value||c.source===select.value);
  function draw(){panel.querySelector('#customerRows').innerHTML=filtered().map(c=>'<div class="person" style="border:1px solid #444;border-radius:7px;padding:14px;margin:12px 0"><strong>'+esc(c.dancer)+' · '+esc(c.age)+' years</strong><div>Parent / contact: '+esc(c.name)+'</div><div>'+esc(c.email)+'</div><div>'+esc(c.phone)+'</div><div>First source: '+esc(c.first)+' · Latest booking source: '+esc(c.source)+'</div><div>Confirmed bookings: '+c.count+' · Mailing list: '+(c.consent?'Yes':'No')+'</div></div>').join('')||'<p>No customers.</p>';}
  select.addEventListener('change',draw);draw();
  panel.querySelector('#exportCustomers').addEventListener('click',()=>{
    const quote=v=>{let t=String(v??'');if(/^[\s]*[=+@-]/.test(t)||/^[\t\r\n]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
    const rows=[['Dancer name','Age','Parent / contact','Email','Phone','First source','Latest booking source','Confirmed bookings','Latest marketing consent'],...filtered().map(c=>[c.dancer,c.age,c.name,c.email,c.phone,c.first,c.source,c.count,c.consent?'Yes':'No'])];
    const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nellies-test-customers.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}
