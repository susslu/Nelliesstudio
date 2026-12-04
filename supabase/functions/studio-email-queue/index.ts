import nodemailer from "npm:nodemailer@6.10.1";
const email="nelliesstudiolanta@gmail.com";
const headers={"Access-Control-Allow-Origin":"https://nelliesstudio.com","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const reply=(body:object,status=200)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async req=>{
if(req.method==="OPTIONS")return new Response(null,{headers});
if(req.method!=="POST")return reply({error:"Method not allowed"},405);
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const auth="Bearer "+key;
const token=req.headers.get("x-studio-cron-token");
if(!token)return reply({error:"Unauthorized"},401);
const check=await fetch(Deno.env.get("SUPABASE_URL")+"/rest/v1/rpc/studio_queue_authorize",{method:"POST",headers:{Authorization:auth,apikey:key,"Content-Type":"application/json"},body:JSON.stringify({p_token:token})});
if(!check.ok||await check.json()!==true)return reply({error:"Forbidden"},403);
const pass=(Deno.env.get("Gmail_app_passworr")||Deno.env.get("GMAIL_APP_PASSWORD")||"").replace(/\s/g,"");
if(!pass)return reply({error:"Gmail secret missing"},500);
const transport=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:email,pass},connectionTimeout:12000,greetingTimeout:12000,socketTimeout:15000});
const rpc=async(name:string,body:object={})=>{const res=await fetch(Deno.env.get("SUPABASE_URL")+"/rest/v1/rpc/"+name,{method:"POST",headers:{Authorization:auth,apikey:key,"Content-Type":"application/json"},body:JSON.stringify(body)});if(!res.ok)throw Error("RPC failed");return res.status===204?null:await res.json()};
let claimed:string|null=null;
try{
const warning=await rpc("claim_studio_class_warning");
if(warning){
try{
const when=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",dateStyle:"full",timeStyle:"short"}).format(new Date(warning.starts_at));
const subject="Class needs attention";
const body=String(warning.title)+"\n"+when+" (Thailand time)\n"+warning.occupancy+"/4 minimum participants booked. Please decide whether to run or cancel the class before the 3-hour deadline.\nhttps://nelliesstudio.com/admin.html";
await transport.sendMail({from:{name:"Nellies Studio",address:email},to:email,replyTo:email,subject,text:body});
await rpc("finish_studio_class_warning",{p_session_id:warning.session_id,p_sent:true});
return reply({sent:true,count:1});
}catch(e){await rpc("finish_studio_class_warning",{p_session_id:warning.session_id,p_sent:false});throw e}
}
const b=await rpc("claim_studio_cron_email");if(!b)return reply({sent:true,count:0});claimed=b.queue_id;
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const date=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(b.starts_at));
const time=(v:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(v));
const slot=time(b.starts_at)+"–"+time(b.ends_at);
const courseSessions=Array.isArray(b.course_sessions)?b.course_sessions:[];
const isCourse=courseSessions.length>1;
const isPoi=String(b.title||"").toLowerCase().includes("poi workshop");
const isPrivate=b.activity_type==="private";
const poiSecondStart=isPoi?new Date(new Date(b.starts_at).getTime()+86400000).toISOString():null;
const poiSecondEnd=isPoi?new Date(new Date(b.ends_at).getTime()+86400000).toISOString():null;
const dateOnly=(v:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",weekday:"short",day:"numeric",month:"long",year:"numeric"}).format(new Date(v));
const multiSessions=b.event_type==="booking_confirmed"&&!isCourse&&!isPoi&&Array.isArray(b.pass_sessions)?b.pass_sessions:[];
const isMulti=multiSessions.length>1;
const dateRange=isCourse?date+" – "+dateOnly(courseSessions.at(-1).starts_at):isPoi?date+" & "+dateOnly(poiSecondStart):date;
const maps="https://maps.app.goo.gl/Ez7ZcfXMk7c75VQFA";
const sig='<hr><div style="font-size:13px;line-height:1.6"><strong>Nellies Studio</strong><br>Koh Lanta, Thailand · More Than Just Dance<hr><a href="https://nelliesstudio.com">Book a Class</a> · <a href="'+maps+'">Google Maps</a> · <a href="https://g.page/r/Cd2hlTc8wcoNEBE/review">Leave a Review</a><br><a href="https://www.facebook.com/share/1X2FGXJdEh/">Facebook</a> · <a href="https://www.instagram.com/nellies_studio_lanta/">Instagram</a><br><a href="mailto:'+email+'">'+email+'</a></div>';
const wrap=(body:string)=>'<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;max-width:520px;margin:auto"><div style="background:#111;padding:12px;text-align:center"><img src="https://nelliesstudio.com/nellies-logo.png" alt="Nellies Studio" width="180"></div>'+body+sig+'</div>';
const details='<p><strong>'+esc(b.title)+'</strong><br>'+esc(b.dancer)+'<br>'+(isCourse?'8-week course<br>':isPoi?'Two-day workshop · Saturday and Sunday<br>':isPrivate?esc(b.participant_count)+' dancer'+(Number(b.participant_count)===1?'':'s')+'<br>':'')+(isMulti?multiSessions.map((x:any)=>esc(dateOnly(x.starts_at))+' · '+time(x.starts_at)+'–'+time(x.ends_at)).join('<br>')+' (Thailand time)':dateRange+'<br>'+slot+' (Thailand time)')+'<br>'+esc(isMulti&&!b.pass_total_clips?Number(b.price)*multiSessions.length:b.price)+' THB'+(isCourse||isMulti||isPrivate?' total':'')+(isPrivate?'<br>Payment at the studio':'')+(b.pass_total_clips?'<br>'+esc(b.pass_total_clips)+'-Class Pass · '+esc(b.pass_remaining_clips)+' clips remaining':'')+'<br>Main Road, Klong Dao, Koh Lanta</p>';
const stamp=(v:string)=>new Date(v).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
const calendarSessions=isCourse?courseSessions:isPoi?[{week:1,starts_at:b.starts_at,ends_at:b.ends_at},{week:2,starts_at:poiSecondStart,ends_at:poiSecondEnd}]:isMulti?multiSessions:[{week:null,starts_at:b.starts_at,ends_at:b.ends_at}];
const calendarLinks=calendarSessions.map((s:any)=>{const url="https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:b.title+(isCourse?" – Week "+s.week:isPoi?" – Day "+s.week:""),dates:stamp(s.starts_at)+"/"+stamp(s.ends_at),location:"Nellies Studio, Klong Dao, Koh Lanta"}).toString();return '<a href="'+esc(url)+'">ADD '+(isCourse?"WEEK "+s.week:isMulti?esc(dateOnly(s.starts_at))+" TO GOOGLE CALENDAR":"TO GOOGLE CALENDAR")+'</a>';}).join("<br>");
const cancel="https://nelliesstudio.com/?cancel="+encodeURIComponent(b.token);
const cancelLinks=isMulti?multiSessions.map((x:any)=>'<a href="'+esc("https://nelliesstudio.com/?cancel="+encodeURIComponent(x.token))+'">CANCEL '+esc(dateOnly(x.starts_at))+'</a>').join('<br><br>'):'<a href="'+esc(cancel)+'">CANCEL '+(isCourse?'THE COMPLETE COURSE':'BOOKING')+'</a>';
const customer=wrap('<h2>'+(isCourse?'Course booking confirmed!':isPrivate?'Private lesson confirmed!':'Booking confirmed!')+'</h2><p>Hi '+esc(b.guardian)+',<br>Thank you for booking with Nellies Studio!</p>'+details+(isCourse?'<p><strong>All 8 classes are reserved.</strong></p>':isPoi?'<p><strong>Both Saturday and Sunday are reserved with this booking.</strong></p>':isPrivate?'<p><strong>The complete private lesson is reserved for your group.</strong></p>':'')+'<p><a href="'+maps+'">GET DIRECTIONS</a></p><p><strong>Please bring:</strong> Sneakers, comfortable clothes and a water bottle.</p>'+(isPrivate?'<p><strong>Important:</strong> Payment is made at the studio. You can cancel your private lesson up to 24 hours before it starts.</p>':'<p><strong>Important:</strong> Classes normally require at least 4 participants. If we cancel due to low enrolment, we will notify you by email no later than 3 hours before '+(isCourse?'the first class':'class')+'. Emergency cancellations may occur later. You can cancel '+(isCourse?'the complete course':'your booking')+' up to 4 hours before '+(isCourse?'the first class':'class')+' starts.</p>')+'<p>We look forward to seeing you!</p><p>'+calendarLinks+'</p><p>Can’t make it? Please cancel as soon as possible.</p><p>'+cancelLinks+'</p>');
const studio=wrap('<h2>New booking</h2>'+details+'<p>Contact: '+esc(b.guardian)+'<br>Source: '+esc(b.source)+'</p>'+(isPrivate?'<p style="color:#27844c"><strong>Private slot fully reserved</strong></p>':'<p style="color:'+(b.occupancy<4?'#c43d3d':b.occupancy>=b.capacity?'#27844c':'#3566a3')+'"><strong>'+b.occupancy+'/'+b.capacity+' booked</strong></p><p>'+Math.max(0,4-b.occupancy)+' more participants needed to reach minimum.</p>')+'<p><a href="https://nelliesstudio.com/admin.html">VIEW BOOKINGS</a></p>');
const cancelled=b.event_type!=="booking_confirmed";
const classCancelled=b.event_type==="class_cancelled";
const subject=(classCancelled?"Class cancelled":cancelled?"Booking cancelled":b.audience==="studio"?"New booking":"Booking confirmed")+" – "+b.title;
const html=classCancelled?wrap("<h2>Class cancelled</h2>"+details+"<p>We are sorry that this class will not take place.</p><p><strong>Reason:</strong> "+esc(b.cancellation_reason)+"</p>"+(b.cancellation_reason==="Not enough participants"?"<p>Please contact us if you are interested in a private lesson or small group class.</p>":"")+"<p>We hope to see you soon!</p>"):cancelled?wrap("<h2>Booking cancelled</h2>"+details+"<p>"+(b.audience==="customer"?"Your booking has been cancelled. We hope to see you again soon!":"A booking has been cancelled. "+esc(b.occupancy)+"/"+esc(b.capacity)+" places booked.")+"</p>"):b.audience==="studio"?studio.replace("Source: ","Email: "+esc(b.email)+"<br>Phone: "+esc(b.phone)+"<br>Source: "):customer;
await transport.sendMail({from:{name:"Nellies Studio",address:email},to:b.audience==="customer"?b.email:email,replyTo:email,subject,html,text:subject+" "+date+" "+slot});
await rpc("finish_studio_cron_email",{p_id:claimed,p_sent:true});claimed=null;
return reply({sent:true,count:1});
}catch(e){if(claimed)try{await rpc("finish_studio_cron_email",{p_id:claimed,p_sent:false})}catch{}return reply({error:"Email delivery failed",code:String(e?.code||"UNKNOWN")},502)}finally{transport.close()}
});
