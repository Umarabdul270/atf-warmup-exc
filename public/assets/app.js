const root=document.querySelector('#app');
const dialog=document.querySelector('#dialog');
const icons={up:'<path d="m6 14 6-6 6 6"/>',down:'<path d="m6 10 6 6 6-6"/>',share:'<path d="M12 16V3m-4 4 4-4 4 4M5 13v8h14v-8"/>',check:'<path d="m5 12 4 4L19 6"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',plus:'<path d="M12 5v14M5 12h14"/>',edit:'<path d="m15 5 4 4M4 20l4-1 12-12-4-4L4 15z"/>',trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',exit:'<path d="M10 4H5v16h5m4-12 4 4-4 4m-5-4h9"/>'};
const icon=(name)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const brand=`<div class="brand"><span>${icon('check')}</span>Daylist<span class="period">.</span></div>`;
const esc=(s)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state,selected,filter='All',working=false,dragged;
const themeToggle=()=>`<button type="button" data-theme aria-pressed="${document.documentElement.dataset.theme==='dark'}">Dark mode</button>`;
try { document.documentElement.dataset.theme=localStorage.getItem('daylist-theme') || (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'); } catch {}
document.addEventListener('click',e=>{
  const toggle=e.target.closest('[data-theme]');if(!toggle)return;
  const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=theme;
  toggle.setAttribute('aria-pressed',String(theme==='dark'));
  try{localStorage.setItem('daylist-theme',theme);}catch{}
});
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const dateLabel=date=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));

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
  root.innerHTML=`<main class="auth"><section class="story">${brand}<div class="story-content"><div class="eyebrow">✦ &nbsp; YOUR SPACE TO GET THINGS DONE</div><h1>Make room for<br>what <em>matters.</em></h1><p>A simple place to organize your tasks, clear your head, and make a little progress every day.</p><div class="sample" aria-hidden="true"><div class="sample-top">${icon('list')} <strong>A little progress</strong><span>1 / 3 DONE</span></div><div><b class="tick">✓</b> <s>Write down what’s on my mind</s></div><div><b></b> Pick one thing to start</div><div><b></b> Make time for a break</div></div></div><small>LESS CLUTTER. MORE CLARITY.</small></section><section class="entry"><div class="auth-form"><div class="eyebrow green">YOUR WORKSPACE</div><h2>${signup?'Create an account':'Welcome back'}</h2><p>${signup?'Start making space for what matters.':'Sign in to pick up where you left off.'}</p><form novalidate>${signup?'<label>Username<input name="username" autocomplete="username" minlength="3" maxlength="24" pattern="[a-zA-Z0-9_]{3,24}" required placeholder="e.g. alex_tasks"><small>3–24 letters, numbers, or underscores</small></label>':''}<label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com"></label><label>Password<input name="password" type="password" autocomplete="${signup?'new-password':'current-password'}" required maxlength="128" placeholder="${signup?'At least 10 characters':'Enter your password'}"></label><p class="error" role="alert"></p><button class="primary wide">${signup?'Create account':'Sign in'} <span>→</span></button></form><div id="social-sign-in"></div><p class="switch">${signup?'Already have an account? <a href="/login">Sign in</a>':'New to Daylist? <a href="/signup">Create an account</a>'}</p>${themeToggle()}</div></section></main>`;
  const oauthError=new URLSearchParams(location.search).get('oauth');
  const messages={failed:'Social sign-in did not finish. Please try again.',unavailable:'This sign-in provider is not configured.',email:'Use a social account with a verified email address.',existing:'A Daylist account already uses that email. Sign in with your existing method.'};
  if(messages[oauthError]&&Object.hasOwn(messages,oauthError)) error(messages[oauthError]);
  api('/auth/options').then(({oauth})=>{
    if(oauth) root.querySelector('#social-sign-in').innerHTML='<p>Or continue with</p><div><a href="/oauth/start/google">Google</a><a href="/oauth/start/github">GitHub</a></div>';
  }).catch(()=>{});
  root.querySelector('form').onsubmit=e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));run(async()=>{await api('/auth/'+(signup?'signup':'login'),'POST',data);location.replace('/');});};
}
const openCount=list=>list.items.filter(i=>!i.done).length;
async function load(){state=await api('/lists');if(!state.lists.some(l=>l.id===selected)) selected=state.lists[0]?.id;render();}
const action=(name,label,attr)=>`<button class="icon" type="button" ${attr} aria-label="${label}" title="${label}">${icon(name)}</button>`;
function render(){
  const list=state.lists.find(l=>l.id===selected);
  const open=list?openCount(list):0,total=list?.items.length||0;
  const items=list?.items.filter(i=>filter==='All'||(filter==='Done'?i.done:!i.done))||[];
  const editable=!!list?.editable, canReorder=editable&&filter==='All'&&total<=200;
  root.innerHTML=`<div class="workspace"><aside>${brand}<div class="side-head"><span>MY LISTS</span>${action('plus','New list','data-new')}</div><nav aria-label="My lists">${state.lists.map(l=>`<button data-list="${l.id}" ${l.id===selected?'aria-current="true"':''}>${icon('list')}<span>${esc(l.name)}${l.editable?'':' · Shared'}</span><small>${openCount(l)}</small></button>`).join('')||'<p class="muted">No lists yet</p>'}</nav><div class="account"><div class="avatar">${esc((state.username||'Member')[0].toUpperCase())}</div><span title="${esc(state.username||'Member')}">${esc(state.username||'Member')}</span>${action('edit','Account settings','data-profile')}${action('exit','Sign out','data-logout')}</div></aside><main class="board"><header><span>WORKSPACE <b>/</b> MY LISTS</span><div class="tools">${themeToggle()}<button class="primary" data-new>${icon('plus')} New list</button></div></header><section class="content"><p class="error" role="alert"></p>${state.username?'':'<section class="onboarding"><h2>Finish setting up your workspace</h2><p>Choose the username you want to see in Daylist.</p><button class="primary" data-profile>Choose a username</button></section>'}${list?`<div class="heading"><div><div class="eyebrow green">✦ &nbsp; YOUR LIST</div><h1 tabindex="-1">${esc(list.name)}</h1><p>${open} ${open===1?'task':'tasks'} open · ${total-open} completed</p></div><div class="tools">${editable?action('share','Share list','data-share')+action('edit','Rename list','data-rename')+action('trash','Delete list','data-delete'):'<span class="muted">Read-only</span>'}</div></div><div class="progress" role="progressbar" aria-label="Tasks completed" aria-valuenow="${total-open}" aria-valuemax="${total||1}"><span class="meter p${total?Math.round((total-open)/total*10):0}"></span></div>${editable?`<form id="add"><input name="text" aria-label="New task" maxlength="300" required placeholder="Add a task…"><label class="due-input">Due date <input type="date" name="due"></label><button class="primary">${icon('plus')} Add task</button></form>`:''}<div class="tabs" aria-label="Filter tasks">${['All','Open','Done'].map(f=>`<button data-filter="${f}" aria-pressed="${filter===f}">${f}</button>`).join('')}${editable&&total>open?'<button data-clear>Clear completed</button>':''}</div><p class="sr-only" role="status" id="task-status"></p><ul class="tasks" aria-label="Tasks">${items.map((i,index)=>{const overdue=i.due&&!i.done&&i.due<today();return `<li data-task="${i.id}" class="${i.done?'done':''} ${overdue?'overdue':''}" ${canReorder?'draggable="true"':''}><label><input type="checkbox" data-toggle="${i.id}" ${i.done?'checked':''} ${editable?'':'disabled'}><span>${esc(i.text)}${i.due?`<small class="due-label">${overdue?'Overdue · ':''}<time datetime="${esc(i.due)}">${esc(dateLabel(i.due))}</time></small>`:''}</span></label><div class="tools task-tools">${canReorder&&index>0?action('up',`Move ${esc(i.text)} up`,`data-move="${i.id}" data-step="-1"`):''}${canReorder&&index<items.length-1?action('down',`Move ${esc(i.text)} down`,`data-move="${i.id}" data-step="1"`):''}${editable?action('edit',`Edit ${esc(i.text)}`,`data-edit="${i.id}"`)+action('trash',`Delete ${esc(i.text)}`,`data-remove="${i.id}"`):''}</div></li>`;}).join('')}</ul>${items.length?'':`<div class="empty">${icon('list')}<h3>${total?'No matching tasks':'Nothing on this list yet'}</h3><p>${total?'Try another filter.':'Add your first task to get started.'}</p></div>`}`:`<div class="empty welcome">${icon('list')}<h1>Make a little list.</h1><p>Give your first list a name, then add something you want to get done.</p><button class="primary" data-new>${icon('plus')} Create a list</button></div>`}</section><footer>DAYLIST <span>✦</span> ONE THING AT A TIME.</footer></main></div>`;
  const add=root.querySelector('#add');
  if(add)add.onsubmit=e=>{e.preventDefault();const {text,due}=Object.fromEntries(new FormData(add));run(async()=>{await api(`/lists/${selected}/items`,'POST',{text,due});filter='All';await load();root.querySelector('#add input').focus();});};
}
function modal({title,label,value='',max=80,note,button,submit,due}){
  dialog.innerHTML=`<form><h2 id="dialog-title">${title}</h2>${note?`<p>${note}</p>`:`<label>${label}<input name="value" required maxlength="${max}" value="${esc(value)}" autofocus></label>${due!==undefined?`<label>Due date<input type="date" name="due" value="${esc(due||'')}"></label>`:''}`}<p class="error" role="alert"></p><div class="dialog-actions"><button type="button" data-cancel>Cancel</button><button class="${note?'danger':'primary'}">${button}</button></div></form>`;
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.querySelector('form').onsubmit=e=>{e.preventDefault();const {value,due}=Object.fromEntries(new FormData(e.target));run(async()=>{await submit(value,due);dialog.close();document.querySelector('.heading h1')?.focus();},dialog);};
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.showModal();
}
root.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||!state||working)return;
  const d=b.dataset,list=state.lists.find(l=>l.id===selected),url=`/lists/${selected}`;
  if(d.list){selected=d.list;filter='All';render();root.querySelector('[aria-current]').focus();}
  if(d.filter){filter=d.filter;render();root.querySelector('[aria-pressed=true]').focus();}
  if('profile'in d) profileDialog();
  if('logout'in d)run(async()=>{await api('/logout','POST');location.replace('/login');});
  if('new'in d)modal({title:'Create a list',label:'List name',button:'Create list',submit:async name=>{selected=(await api('/lists','POST',{name})).id;filter='All';await load();}});
  if('rename'in d)modal({title:'Rename list',label:'List name',value:list.name,button:'Save name',submit:async name=>{await api(url,'PATCH',{name});await load();}});
  if('delete'in d)modal({title:'Delete this list?',note:`“${esc(list.name)}” and all its tasks will be permanently deleted.`,button:'Delete list',submit:async()=>{await api(url,'DELETE');filter='All';await load();}});
  if('share'in d) shareDialog(list.id);
  if('clear'in d) modal({title:'Clear completed tasks?',note:'Completed tasks will be permanently deleted.',button:'Clear completed',submit:async()=>{await api(`${url}/completed`,'DELETE');await load();}});
  if(d.move){const from=list.items.findIndex(i=>i.id===d.move);reorder(d.move,list.items[from+Number(d.step)]?.id);}
  if(d.edit)modal({title:'Edit task',label:'Task text',max:300,value:list.items.find(i=>i.id===d.edit).text,due:list.items.find(i=>i.id===d.edit).due,button:'Save task',submit:async (text,due)=>{await api(`${url}/items/${d.edit}`,'PATCH',{text,due});await load();}});
  if(d.remove)run(async()=>{await api(`${url}/items/${d.remove}`,'DELETE');await load();});
});
function profileDialog(){
  const opener=document.activeElement;
  dialog.innerHTML=`<h2 id="dialog-title">Account settings</h2><form id="username-form"><label>Username<input name="username" autocomplete="username" minlength="3" maxlength="24" pattern="[a-zA-Z0-9_]{3,24}" required value="${esc(state.username||'')}"></label><p>Use 3–24 letters, numbers, or underscores.</p><button class="primary">Save username</button></form><section id="whatsapp-settings"></section><p class="error" role="alert"></p><p role="status"></p><button type="button" data-close>Done</button>`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(opener?.isConnected) opener.focus();else root.querySelector('[data-profile]')?.focus();},{once:true});
  const status=message=>{dialog.querySelector('[role=status]').textContent=message;};
  dialog.querySelector('#username-form').onsubmit=e=>{
    e.preventDefault();const username=new FormData(e.target).get('username');
    run(async()=>{const profile=await api('/profile','PATCH',{username});await load();e.target.elements.username.value=profile.username;status('Username saved.');},dialog);
  };
  dialog.showModal();
  const settings=dialog.querySelector('#whatsapp-settings');
  async function reminders(){
    const {available,phone}=await api('/profile/whatsapp');
    if(!settings.isConnected)return;
    settings.innerHTML=`<h3>WhatsApp reminders</h3>${available?`<p>Get one daily summary of your open tasks due today or earlier (UTC). Only enrolled numbers are supported.</p><form><label>WhatsApp number<input type="tel" autocomplete="tel" name="phone" placeholder="+2348012345678" required value="${esc(phone||'')}"></label><label class="opt-in"><input type="checkbox" name="consent" required> This is my number and I agree to receive reminders.</label><button class="primary">Enable reminders</button></form>`:'<p>WhatsApp reminders aren’t enabled on this deployment.</p>'}${phone?'<button type="button" data-disable>Turn off reminders</button>':''}`;
    const form=settings.querySelector('form');
    if(form) form.onsubmit=e=>{e.preventDefault();const data=new FormData(form);run(async()=>{await api('/profile/whatsapp','PUT',{phone:data.get('phone').trim(),consent:data.has('consent')});await reminders();settings.querySelector('[data-disable]')?.focus();status('WhatsApp reminders enabled.');},dialog);};
    const disable=settings.querySelector('[data-disable]');
    if(disable) disable.onclick=()=>run(async()=>{await api('/profile/whatsapp','DELETE');await reminders();(settings.querySelector('input')||dialog.querySelector('[data-close]')).focus();status('WhatsApp reminders turned off.');},dialog);
  }
  reminders().catch(e=>{if(settings.isConnected&&dialog.open) error(e.message,dialog);});
}
function sharingForm(listId){
  const list=state.lists.find(l=>l.id===listId);
  dialog.innerHTML=`<h2 id="dialog-title">Share list</h2><p>Invite an existing Daylist account to view this list. Only you can make changes.</p><form><label>Account email<input type="email" name="email" required maxlength="254"></label><button class="primary wide">Grant view access</button></form><p class="error" role="alert"></p><ul class="shares">${list.sharedWith.map(email=>`<li><span>${esc(email)}</span><button type="button" data-revoke="${esc(email)}" aria-label="Revoke access for ${esc(email)}">Revoke</button></li>`).join('')}</ul><button data-close type="button">Done</button>`;
  dialog.querySelector('form').onsubmit=e=>{e.preventDefault();const email=new FormData(e.target).get('email');run(async()=>{await api(`/lists/${listId}/shares`,'POST',{email});await load();sharingForm(listId);dialog.querySelector('input').focus();},dialog);};
  for(const button of dialog.querySelectorAll('[data-revoke]')) button.onclick=()=>run(async()=>{await api(`/lists/${listId}/shares`,'DELETE',{email:button.dataset.revoke});await load();sharingForm(listId);dialog.querySelector('input').focus();},dialog);
  dialog.querySelector('[data-close]').onclick=()=>{dialog.close();root.querySelector('[data-share]')?.focus();};
}
function shareDialog(listId){sharingForm(listId);dialog.setAttribute('aria-labelledby','dialog-title');dialog.showModal();}
function reorder(from,to){
  const list=state.lists.find(l=>l.id===selected);
  if(!list?.editable||from===to||!to||filter!=='All')return;
  const ids=list.items.map(i=>i.id), start=ids.indexOf(from), end=ids.indexOf(to);
  if(start<0||end<0)return;
  ids.splice(start,1);ids.splice(end,0,from);
  run(async()=>{await api(`/lists/${list.id}/order`,'PATCH',{ids});await load();const row=root.querySelector(`[data-task="${from}"]`);(row?.querySelector('[data-move]')||row?.querySelector('input'))?.focus();root.querySelector('#task-status').textContent=`Task moved to position ${end+1} of ${ids.length}.`;});
}
root.addEventListener('dragstart',e=>{const row=e.target.closest('li[draggable=true]');if(!row||working){e.preventDefault();return;}dragged=row.dataset.task;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','Daylist task');});
root.addEventListener('dragover',e=>{if(dragged&&e.target.closest('li[draggable=true]')){e.preventDefault();e.dataTransfer.dropEffect='move';}});
root.addEventListener('drop',e=>{const row=e.target.closest('li[draggable=true]');if(!row||!dragged)return;e.preventDefault();reorder(dragged,row.dataset.task);dragged=undefined;});
root.addEventListener('dragend',()=>{dragged=undefined;});
root.addEventListener('change',e=>{
  const input=e.target,item=input.dataset.toggle;if(!item)return;
  const done=input.checked;input.checked=!done;
  run(async()=>{await api(`/lists/${selected}/items/${item}`,'PATCH',{done});await load();root.querySelector(`[data-toggle="${item}"]`)?.focus();});
});
if(location.pathname==='/'){root.innerHTML='<main class="loading">Loading your workspace… <p class="error" role="alert"></p></main>';run(load);}else auth();
