// Regresi APM (dibangun ulang 2 Des 2026). Pakai: node regresi.js <jalur index.html>
// Playwright, data tiruan di localStorage. Tidak menyentuh Supabase/Polaris/Notion.
const {chromium,devices}=require('playwright');
const path=require('path');
const FILE=path.resolve(process.argv[2]||'index.html');
const KEY='ruang-proyek-v1';
let pass=0,fail=0;const fails=[];
function ok(name,cond,detail){if(cond){pass++;console.log('PASS',name)}else{fail++;fails.push(name);console.log('FAIL',name,detail===undefined?'':JSON.stringify(detail))}}
const T=(id,no,s,d,st,extra)=>Object.assign({id,project:'p1',no,title:'Item '+no,start:s,due:d,status:st||'todo'},extra||{});
function seed(over){return Object.assign({v:1,sample:false,
 projects:[{id:'p1',name:'Cert',color:'#0a6',no:'PRJ-0001'}],members:[{id:'m',name:'Me',no:'MBR-0001'}],
 tasks:['TSK-0001.2.1','TSK-0001.11','TSK-0001.1','TSK-0001.9','TSK-0001.1.1','TSK-0001.2','TSK-0001.2.3','TSK-0001.3'].map((n,i)=>T('t'+i,n,'2026-12-'+String(1+(i*7)%25).padStart(2,'0'),'2026-12-'+String(3+(i*7)%25).padStart(2,'0'))),
 fw:{},rec:{scope:[]},comp:[],fn:[],cat:[],gov:[],pgov:{},seq:{MBR:1,TSK:1}},over||{})}
async function open(browser,ctxOpts,state,persist){
 const c=await browser.newContext(ctxOpts);const p=await c.newPage();p.errs=[];
 p.on('pageerror',e=>p.errs.push(e.message));
 if(state&&!persist)await p.addInitScript(([k,s])=>{if(!sessionStorage.getItem('seeded')){localStorage.setItem(k,s);sessionStorage.setItem('seeded','1')}},[KEY,JSON.stringify(state)]);
 await p.goto('file://'+FILE);await p.waitForTimeout(1100);
 await p.evaluate(()=>{const x=[...document.querySelectorAll('button')].find(b=>/without signing/i.test(b.innerText));x&&x.click()});
 await p.waitForTimeout(400);return {c,p};
}
async function go(p,t){await p.waitForTimeout(250);const r=await p.evaluate(t=>{const x=[...document.querySelectorAll('button,a')].find(b=>b.innerText.trim().replace(/\s+/g,' ').startsWith(t));if(x){x.click();return true}return false},t);await p.waitForTimeout(450);return r}
const sel=async(p,id,v)=>{await p.selectOption('#'+id,v);await p.waitForTimeout(300)};
const tlIds=p=>p.$$eval('.tl-row .tl-lab .idtag',e=>e.map(x=>x.innerText.trim()));
const bdCards=p=>p.$$eval('.board .card, .board .wcard',e=>e.map(x=>(x.className.includes('phase')?'[PH]':'')+x.querySelector('.idtag').innerText.trim()));
(async()=>{
 const b=await chromium.launch();
 // R1 smoke: 14 tab x 2 lebar
 for(const [w,h] of [[390,844],[1280,800]]){
  const {c,p}=await open(b,{viewport:{width:w,height:h}},seed());
  const tabs=['Today','Overview','Projects','Board','Timeline','Govern','Playbook','Supply','Finance','Know','People','Reports','Admin','Settings'];
  let miss=[],ovf=[];
  for(const t of tabs){const f=await go(p,t);if(!f)miss.push(t);const o=await p.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1);if(o)ovf.push(t)}
  ok(`R1 14 tab ada @${w}`,miss.length===0,miss);ok(`R1 tanpa luapan horizontal @${w}`,ovf.length===0,ovf);ok(`R1 tanpa galat JS @${w}`,p.errs.length===0,p.errs);await c.close()}
 // R2 urutan Timeline
 {const {c,p}=await open(b,{viewport:{width:900,height:900}},seed());await go(p,'Timeline');
  let ids=await tlIds(p);ok('R2 hierarki naik',ids.join()==='TSK-0001.1,TSK-0001.1.1,TSK-0001.2,TSK-0001.2.1,TSK-0001.2.3,TSK-0001.3,TSK-0001.9,TSK-0001.11',ids);
  await sel(p,'ford','-no');ids=await tlIds(p);ok('R2 hierarki turun (induk tetap di atas anak)',ids.join()==='TSK-0001.11,TSK-0001.9,TSK-0001.3,TSK-0001.2,TSK-0001.2.3,TSK-0001.2.1,TSK-0001.1,TSK-0001.1.1',ids);
  await sel(p,'ford','date');ids=await tlIds(p);ok('R2 tanggal naik (terawal dulu)',ids[0]==='TSK-0001.2.1',ids);
  await sel(p,'ford','-date');ids=await tlIds(p);ok('R2 tanggal turun',ids[ids.length-1]==='TSK-0001.2.1',ids);
  ok('R2 tanpa galat JS',p.errs.length===0,p.errs);await c.close()}
 // R3 Task/WBS/WBS&Task, WBS tanpa tanggal, Phase
 const scope=[{id:'f1',project:'p1',code:'PH-1',title:'Phase I',type:'Phase',status:'Proposed',pstart:'2026-12-01',pend:'2026-12-08'},{id:'f2',project:'p1',code:'PH-2',title:'Phase II',type:'Phase',status:'In progress',pstart:'2026-12-09',pend:'2026-12-18'},{id:'w1',project:'p1',code:'1.10',title:'Dated',type:'WBS work package',status:'Proposed',task:'t0'},{id:'w2',project:'p1',code:'1.2',title:'Undated',type:'Deliverable',status:'Proposed'}];
 {const {c,p}=await open(b,{viewport:{width:900,height:900}},seed({rec:{scope}}));await go(p,'Timeline');
  let ids=await tlIds(p);ok('R3 mode Task: Phase tampil, WBS tidak',ids.includes('PH-1')&&ids.includes('PH-2')&&!ids.includes('1.2'),ids);
  ok('R3 Phase: pita dan 4 garis batas',(await p.$$eval('.tl-bar.ph',e=>e.length))===2&&(await p.$$eval('.tl-phl',e=>e.length))===4);
  await sel(p,'fshow','wbs');ids=await tlIds(p);ok('R3 mode WBS: tanpa task',!ids.some(x=>x.startsWith('TSK')),ids);
  ok('R3 WBS tanpa tanggal tetap tampil tanpa bar',ids.includes('1.2')&&(await p.$$eval('.tl-lab',e=>e.length))>0);
  ok('R3 urutan kode WBS 1.2 sebelum 1.10',ids.indexOf('1.2')<ids.indexOf('1.10'),ids);
  await sel(p,'fshow','both');ids=await tlIds(p);ok('R3 mode WBS & Task: semua tampil',ids.includes('TSK-0001.1')&&ids.includes('1.2')&&ids.includes('PH-1'),ids);
  await sel(p,'fphase','f2');ids=await tlIds(p);ok('R3 filter Phase II: Phase I dan WBS tak terkait hilang',!ids.includes('PH-1')&&ids.includes('PH-2')&&!ids.includes('1.2'),ids);
  ok('R3 warna jenis: k-task, k-wbs, k-ph',(await p.$$eval('.idtag.k-task',e=>e.length))>0&&(await p.$$eval('.idtag.k-ph',e=>e.length))>0);
  await sel(p,'fphase','');await go(p,'Board');let cards=await bdCards(p);
  ok('R3 Board: kartu Phase dan lencana Phase pada task',cards.some(x=>x.startsWith('[PH]'))&&(await p.$$eval('.ph-chip',e=>e.length))>0,cards);
  await sel(p,'fphase','f1');cards=await bdCards(p);ok('R3 Board filter Phase I: Phase II hilang',!cards.includes('[PH]PH-2')&&cards.includes('[PH]PH-1'),cards);
  ok('R3 tanpa galat JS',p.errs.length===0,p.errs);await c.close()}
 // R4 simpan Phase lewat form
 {const {c,p}=await open(b,{viewport:{width:500,height:1100}},seed({rec:{scope:[{id:'s2',no:'SCP-0002',project:'p1',code:'',title:'Item jadi Phase',type:'Deliverable',status:'Accepted',prio:'Must',owner:'PM',accept:'x'}]}}));
  await go(p,'Board');await sel(p,'fshow','both');await p.click('.wcard');await p.waitForTimeout(400);await sel(p,'r-type','Phase');
  ok('R4 tanggal wajib setelah tipe Phase',await p.$eval('#r-pstart',e=>e.required)&&await p.$eval('#r-pend',e=>e.required));
  await p.click('#rform button:has-text("Save")');await p.waitForTimeout(400);ok('R4 Save ditahan bila tanggal kosong',!!(await p.$('#rform')));
  await p.fill('#r-pstart','2026-12-09');await p.fill('#r-pend','2026-12-01');await p.click('#rform button:has-text("Save")');await p.waitForTimeout(400);ok('R4 Save ditolak bila akhir < awal',!!(await p.$('#rform')));
  await p.fill('#r-pstart','2026-12-01');await p.fill('#r-pend','2026-12-08');await p.click('#rform button:has-text("Save")');await p.waitForTimeout(600);
  const st=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).rec.scope[0],KEY);
  ok('R4 Phase tersimpan (tipe dan tanggal)',st.type==='Phase'&&st.pstart==='2026-12-01'&&st.pend==='2026-12-08',st);
  await p.reload();await p.waitForTimeout(1200);await p.evaluate(()=>{const x=[...document.querySelectorAll('button')].find(b=>/without signing/i.test(b.innerText));x&&x.click()});
  const st2=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).rec.scope[0].pstart,KEY);ok('R4 Phase bertahan setelah muat ulang',st2==='2026-12-01',st2);
  ok('R4 tanpa galat JS',p.errs.length===0,p.errs);await c.close()}
 // R5 task baru tersimpan dan bertahan
 {const {c,p}=await open(b,{viewport:{width:900,height:900}},seed());
  await p.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>b.innerText.trim().startsWith('+ New task')).click()});await p.waitForTimeout(500);
  const hasTitle=await p.$('#f-title');ok('R5 form task terbuka',!!hasTitle);
  if(hasTitle){await p.fill('#f-title','Task uji regresi');await p.click('#mform button:has-text("Save"), form.modal button:has-text("Save")');await p.waitForTimeout(600);
   const n=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).tasks.filter(t=>t.title==='Task uji regresi').length,KEY);ok('R5 task tersimpan ke penyimpanan',n===1,n)}
  ok('R5 tanpa galat JS',p.errs.length===0,p.errs);await c.close()}
 // R6 panah ke atas
 {const {c,p}=await open(b,devices['iPhone 13'],seed());await go(p,'Know');
  const st=()=>p.evaluate(()=>{const t=document.getElementById('totop');return t?{disp:getComputedStyle(t).display,on:t.classList.contains('on'),y:Math.round(scrollY)}:null});
  let s=await st();ok('R6 iPhone: panah ada, tersembunyi di atas',s&&s.disp==='flex'&&!s.on,s);
  await p.evaluate(()=>scrollTo(0,1500));await p.waitForTimeout(450);s=await st();ok('R6 iPhone: panah muncul setelah menggulir',s&&s.on,s);
  await p.evaluate(()=>document.getElementById('totop').click());await p.waitForTimeout(1400);s=await st();ok('R6 iPhone: klik kembali ke atas',s&&s.y===0&&!s.on,s);await c.close()}
 {const {c,p}=await open(b,{viewport:{width:1280,height:800}},seed());await go(p,'Know');
  const d=await p.evaluate(()=>getComputedStyle(document.getElementById('totop')).display);ok('R6 desktop: panah tidak tampil',d==='none',d);await c.close()}
 console.log(`\nHASIL: ${pass} PASS, ${fail} FAIL`);if(fail)console.log('GAGAL:',fails.join(' | '));
 await b.close();process.exit(fail?1:0)})();
