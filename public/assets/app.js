const root=document.querySelector('#app');
const dialog=document.querySelector('#dialog');
const icons={check:'<path d="m5 12 4 4L19 6"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',plus:'<path d="M12 5v14M5 12h14"/>',edit:'<path d="m15 5 4 4M4 20l4-1 12-12-4-4L4 15z"/>',trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',exit:'<path d="M10 4H5v16h5m4-12 4 4-4 4m-5-4h9"/>'};
const icon=(name)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const brand=`<div class="brand"><span>${icon('check')}</span>Daylist<span class="period">.</span></div>`;
const esc=(s)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state,selected,filter='All',working=false;
async function api(url,method='GET',data={}){
  const res=await fetch('/api'+url,method==='GET'?{}:{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result=await res.json();
  if(res.status===401&&location.pathname==='/') location.replace('/login');
  if(!res.ok) throw Error(result.error || 'Something went wrong.');
  return result;
}
function error(message,scope=root){scope.querySelector('[role=alert]').textContent=message;}
async function run(fn,scope=root){
  if(working)return;
  working=true;error('',scope);
  scope.setAttribute('aria-busy','true');
  try{await fn();}catch(e){error(e.message,scope);}finally{working=false;scope.removeAttribute('aria-busy');}
}
function auth(){
  const signup=location.pathname==='/signup';
  root.innerHTML=`<main class="auth"><section class="story">${brand}<div class="story-content"><div class="eyebrow">✦ &nbsp; YOUR SPACE TO GET THINGS DONE</div><h1>Make room for<br>what <em>matters.</em></h1><p>A simple place to organize your tasks, clear your head, and make a little progress every day.</p><div class="sample" aria-hidden="true"><div class="sample-top">${icon('list')} <strong>A little progress</strong><span>1 / 3 DONE</span></div><div><b class="tick">✓</b> <s>Write down what’s on my mind</s></div><div><b></b> Pick one thing to start</div><div><b></b> Make time for a break</div></div></div><small>LESS CLUTTER. MORE CLARITY.</small></section><section class="entry"><div class="auth-form"><div class="eyebrow green">YOUR WORKSPACE</div><h2>${signup?'Create an account':'Welcome back'}</h2><p>${signup?'Start making space for what matters.':'Sign in to pick up where you left off.'}</p><form novalidate><label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com"></label><label>Password<input name="password" type="password" autocomplete="${signup?'new-password':'current-password'}" required maxlength="128" placeholder="${signup?'At least 10 characters':'Enter your password'}"></label><p class="error" role="alert"></p><button class="primary wide">${signup?'Create account':'Sign in'} <span>→</span></button></form><p class="switch">${signup?'Already have an account? <a href="/login">Sign in</a>':'New to Daylist? <a href="/signup">Create an account</a>'}</p></div></section></main>`;
  root.querySelector('form').onsubmit=e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));run(async()=>{await api('/auth/'+(signup?'signup':'login'),'POST',data);location.replace('/');});};
}
const openCount=list=>list.items.filter(i=>!i.done).length;
async function load(){state=await api('/lists');if(!state.lists.some(l=>l.id===selected)) selected=state.lists[0]?.id;render();}
const action=(name,label,attr)=>`<button class="icon" type="button" ${attr} aria-label="${label}" title="${label}">${icon(name)}</button>`;
function render(){
  const list=state.lists.find(l=>l.id===selected);
  const open=list?openCount(list):0,total=list?.items.length||0;
  const items=list?.items.filter(i=>filter==='All'||(filter==='Done'?i.done:!i.done)).sort((a,b)=>a.done-b.done)||[];
  root.innerHTML=`<div class="workspace"><aside>${brand}<div class="side-head"><span>MY LISTS</span>${action('plus','New list','data-new')}</div><nav aria-label="My lists">${state.lists.map(l=>`<button data-list="${l.id}" ${l.id===selected?'aria-current="true"':''}>${icon('list')}<span>${esc(l.name)}</span><small>${openCount(l)}</small></button>`).join('')||'<p class="muted">No lists yet</p>'}</nav><div class="account"><div class="avatar">${esc(state.email[0].toUpperCase())}</div><span title="${esc(state.email)}">${esc(state.email)}</span>${action('exit','Sign out','data-logout')}</div></aside><main class="board"><header><span>WORKSPACE <b>/</b> MY LISTS</span><button class="primary" data-new>${icon('plus')} New list</button></header><section class="content"><p class="error" role="alert"></p>${list?`<div class="heading"><div><div class="eyebrow green">✦ &nbsp; YOUR LIST</div><h1>${esc(list.name)}</h1><p>${open} ${open===1?'task':'tasks'} open · ${total-open} completed</p></div><div class="tools">${action('edit','Rename list','data-rename')}${action('trash','Delete list','data-delete')}</div></div><div class="progress" role="progressbar" aria-label="Tasks completed" aria-valuenow="${total-open}" aria-valuemax="${total||1}"><span class="meter p${total?Math.round((total-open)/total*10):0}"></span></div><form id="add"><input name="text" aria-label="New task" maxlength="300" required placeholder="Add a task…"><button class="primary">${icon('plus')} Add task</button></form><div class="tabs" aria-label="Filter tasks">${['All','Open','Done'].map(f=>`<button data-filter="${f}" aria-pressed="${filter===f}">${f}</button>`).join('')}</div><ul class="tasks">${items.map(i=>`<li class="${i.done?'done':''}"><label><input type="checkbox" data-toggle="${i.id}" ${i.done?'checked':''}><span>${esc(i.text)}</span></label>${action('edit','Edit task',`data-edit="${i.id}"`)}${action('trash','Delete task',`data-remove="${i.id}"`)}</li>`).join('')}</ul>${items.length?'':`<div class="empty">${icon('list')}<h3>${total?'No matching tasks':'Nothing on this list yet'}</h3><p>${total?'Try another filter.':'Add your first task to get started.'}</p></div>`}`:`<div class="empty welcome">${icon('list')}<h1>Make a little list.</h1><p>Give your first list a name, then add something you want to get done.</p><button class="primary" data-new>${icon('plus')} Create a list</button></div>`}</section><footer>DAYLIST <span>✦</span> ONE THING AT A TIME.</footer></main></div>`;
  const add=root.querySelector('#add');
  if(add)add.onsubmit=e=>{e.preventDefault();const text=new FormData(add).get('text');run(async()=>{await api(`/lists/${selected}/items`,'POST',{text});filter='All';await load();root.querySelector('#add input').focus();});};
}
function modal({title,label,value='',max=80,note,button,submit}){
  dialog.innerHTML=`<form><h2>${title}</h2>${note?`<p>${note}</p>`:`<label>${label}<input name="value" required maxlength="${max}" value="${esc(value)}" autofocus></label>`}<p class="error" role="alert"></p><div class="dialog-actions"><button type="button" data-cancel>Cancel</button><button class="${note?'danger':'primary'}">${button}</button></div></form>`;
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.querySelector('form').onsubmit=e=>{e.preventDefault();const value=new FormData(e.target).get('value');run(async()=>{await submit(value);dialog.close();},dialog);};
  dialog.showModal();
}
root.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||!state||working)return;
  const d=b.dataset,list=state.lists.find(l=>l.id===selected),url=`/lists/${selected}`;
  if(d.list){selected=d.list;filter='All';render();root.querySelector('[aria-current]').focus();}
  if(d.filter){filter=d.filter;render();root.querySelector('[aria-pressed=true]').focus();}
  if('logout'in d)run(async()=>{await api('/logout','POST');location.replace('/login');});
  if('new'in d)modal({title:'Create a list',label:'List name',button:'Create list',submit:async name=>{selected=(await api('/lists','POST',{name})).id;filter='All';await load();}});
  if('rename'in d)modal({title:'Rename list',label:'List name',value:list.name,button:'Save name',submit:async name=>{await api(url,'PATCH',{name});await load();}});
  if('delete'in d)modal({title:'Delete this list?',note:`“${esc(list.name)}” and all its tasks will be permanently deleted.`,button:'Delete list',submit:async()=>{await api(url,'DELETE');filter='All';await load();}});
  if(d.edit)modal({title:'Edit task',label:'Task text',max:300,value:list.items.find(i=>i.id===d.edit).text,button:'Save task',submit:async text=>{await api(`${url}/items/${d.edit}`,'PATCH',{text});await load();}});
  if(d.remove)run(async()=>{await api(`${url}/items/${d.remove}`,'DELETE');await load();});
});
root.addEventListener('change',e=>{
  const input=e.target,item=input.dataset.toggle;if(!item)return;
  const done=input.checked;input.checked=!done;
  run(async()=>{await api(`/lists/${selected}/items/${item}`,'PATCH',{done});await load();root.querySelector(`[data-toggle="${item}"]`)?.focus();});
});
if(location.pathname==='/'){root.innerHTML='<main class="loading">Loading your workspace… <p class="error" role="alert"></p></main>';run(load);}else auth();
