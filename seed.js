// Provision a dedicated, non-privileged judge account through the normal API.
const base=process.env.APP_URL || 'http://localhost:3000';
const email=process.env.DEMO_EMAIL,password=process.env.DEMO_PASSWORD,username=process.env.DEMO_USERNAME || 'daylist_demo';
if (!email || !password) throw Error('Set DEMO_EMAIL and DEMO_PASSWORD first.');
let cookie;
async function post(path,method,body){
  const response=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok) throw Error(result.error);
  if(response.headers.get('set-cookie')) cookie=response.headers.get('set-cookie').split(';')[0];
  return result;
}
(async()=>{
  await post('/auth/signup','POST',{email,password,username});
  const {id}=await post('/lists','POST',{name:'A little progress'});
  for(const text of ['Make a short plan for the week','Pick one thing to start','Take a five-minute break']) await post(`/lists/${id}/items`,'POST',{text});
  const {lists}=await fetch(base+'/api/lists',{headers:{Cookie:cookie}}).then(r=>r.json());
  await post(`/lists/${id}/items/${lists.find(l=>l.id===id).items[0].id}`,'PATCH',{done:true});
  await post('/logout','POST',{});
  console.log('Judge account created and seeded.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
