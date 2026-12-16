// Uji penerima ao-auto-events: replika Postgres + fungsi. Pakai: node --experimental-strip-types run.js <sql_upgrade_37> <index.ts>
const {spawnSync}=require('child_process');const crypto=require('crypto');const path=require('path');
const SQL=path.resolve(process.argv[2]),FN=path.resolve(process.argv[3]);
const PG=['-h','/tmp/pgrep','-p','55432','-U','postgres','-v','ON_ERROR_STOP=1','-q'];
const psql=(db,sql,vars={})=>{const a=[...PG,'-d',db,'-At'];for(const k in vars)a.push('-v',k+'='+vars[k]);return spawnSync('psql',a,{input:sql,encoding:'utf8',maxBuffer:1<<26})};
const run=(db,f)=>spawnSync('psql',[...PG,'-d',db,'-f',f],{encoding:'utf8'});
let pass=0,fail=0;const ok=(n,c,d)=>{c?(pass++,console.log('PASS',n)):(fail++,console.log('FAIL',n,JSON.stringify(d)))};
(async()=>{
 const {handle}=await import(FN);
 psql('postgres','drop database if exists apm_test');psql('postgres','create database apm_test');
 let r=run('apm_test',path.join(__dirname,'stub_replika.sql'));ok('kerangka replika dibuat',r.status===0,r.stderr);
 const OWN='11111111-1111-1111-1111-111111111111';
 psql('apm_test',`insert into projects(owner_id,no,name,life_area) values ('${OWN}','PRJ-0008','Altair Auto','Automotive'),('${OWN}','PRJ-0001','Aero','Work'),('${OWN}','PRJ-0009','Lain','Automotive'),('${OWN}','PRJ-0010','Auto dua','Automotive');`);
 r=run('apm_test',SQL);ok('upgrade 37 dijalankan',r.status===0,r.stderr);
 r=run('apm_test',SQL);ok('upgrade 37 idempoten (dijalankan ulang)',r.status===0,r.stderr);
 psql('apm_test',"insert into auto_allowed_projects(project_code) values ('PRJ-0008'),('PRJ-0001'),('PRJ-0010');");
 const SECRET='uji-rahasia-'+crypto.randomBytes(8).toString('hex'),NEXT='uji-rahasia-baru-'+crypto.randomBytes(8).toString('hex');
 let now=1800000000;let rpcCalls=0;
 const deps=(secrets=[SECRET])=>({secrets,nowSeconds:()=>now,apply:async(payload,hash)=>{rpcCalls++;
   const o=psql('apm_test',"set role service_role;\nselect public.auto_events_apply(:'p'::jsonb, :'h');",{p:JSON.stringify(payload),h:hash});
   if(o.status!==0)throw new Error('rpc');const line=o.stdout.split('\n').filter(x=>x.startsWith('{')).pop();return JSON.parse(line)}});
 const sign=(body,ts=now,secret=SECRET)=>crypto.createHmac('sha256',secret).update(ts+'.'+body).digest('hex');
 const post=async(body,o={})=>{const ts=o.ts??now;const h={'x-timestamp':String(ts),'x-signature':o.sig??sign(body,ts,o.secret),'content-type':'application/json',...(o.headers||{})};
   const res=await handle(new Request('https://x.supabase.co/functions/v1/ao-auto-events'+(o.path??'/events'),{method:o.method??'POST',headers:h,body:o.method==='GET'?undefined:body}),o.deps??deps());
   let j=null;try{j=await res.json()}catch(e){}return {s:res.status,j}};
 const U=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const ev=(id,events,life='Automotive')=>JSON.stringify({schema:'altair-project/1',event_id:id,sent_at:'2026-12-15T10:00:00Z',source:'altair-auto',life_area:life,events});
 const item=(entity,n,data,o={})=>({entity,op:o.op||'upsert',local_ref:{id:U(n),nomor:o.nomor||('X-'+n)},apm_code:o.apm??null,project_code:o.pc||'PRJ-0008',version:o.v||1,updated_at:'2026-12-15T09:00:00Z',data});
 const count=q=>+psql('apm_test',q).stdout.trim();

 // --- tanda tangan dan waktu
 let b=ev(U(900),[item('project',1,{nama:'Altair Auto'})]);
 let x=await post(b);ok('1a tanda tangan benar diterima (200)',x.s===200&&x.j.accepted.length===1,x);
 x=await post(ev(U(901),[item('project',1,{nama:'A'})]),{sig:'0'.repeat(64)});ok('1b tanda tangan salah 401',x.s===401,x);
 x=await post(ev(U(902),[item('project',1,{nama:'A'})]),{sig:'zz'});ok('1c tanda tangan bukan heksadesimal 401',x.s===401,x);
 const b2=ev(U(903),[item('project',1,{nama:'A'})]);
 x=await post(b2,{ts:now-301});ok('1d waktu 301 detik lalu 401',x.s===401,x);
 x=await post(b2,{ts:now+301});ok('1e waktu 301 detik ke depan 401',x.s===401,x);
 x=await post(b2,{ts:now-300});ok('1f waktu tepat -300 detik diterima',x.s===200,x);
 x=await post(ev(U(904),[item('project',1,{nama:'A'})]),{headers:{'x-timestamp':'abc'}});ok('1g timestamp bukan angka 401',x.s===401,x);
 x=await post(ev(U(905),[item('project',1,{nama:'A'})]),{secret:'rahasia-lain'});ok('1h rahasia lain 401',x.s===401,x);
 x=await post(ev(U(906),[item('project',1,{nama:'A'})]),{secret:NEXT,deps:deps([SECRET,NEXT])});ok('1i rahasia kedua (rotasi) diterima',x.s===200,x);
 const before=rpcCalls;await post(ev(U(907),[item('project',1,{nama:'A'})]),{sig:'0'.repeat(64)});ok('1j tanda tangan salah tidak menyentuh database',rpcCalls===before);
 x=await post(b,{path:'/lain'});ok('jalur selain /events 404',x.s===404,x);
 x=await post(b,{method:'GET'});ok('GET ditolak 405',x.s===405,x);
 x=await post(b,{deps:deps([])});ok('tanpa rahasia terpasang 500 tanpa detail',x.s===500&&!JSON.stringify(x.j).includes('secret'),x);

 // --- idempotensi
 const e2=ev(U(910),[item('project',2,{nama:'Auto 2'},{pc:'PRJ-0010'}),item('work_order',10,{judul:'Servis 10rb',status:'open',tanggal_mulai:'2026-12-01'}),item('job_card',20,{work_order_ref:U(10),urutan:1,judul:'Ganti oli',status:'belum',part_number:'OIL-1'})]);
 x=await post(e2);
 ok('2a satu permintaan project+WO+JC dibuat berurutan',x.s===200&&x.j.accepted.length===3&&x.j.rejected.length===0&&x.j.accepted.map(a=>a.status).join()==='created,created,created',x);
 ok('2b kode: PRJ yang ada, WOR-0001, JCD-0001',x.j.accepted[0].apm_code==='PRJ-0010'&&x.j.accepted[1].apm_code==='WOR-0001'&&x.j.accepted[2].apm_code==='JCD-0001',x.j);
 const n1=count("select count(*) from auto_links");
 const x2=await post(e2);ok('2c event_id sama: 409 dengan respons sebelumnya',x2.s===409&&JSON.stringify(x2.j)===JSON.stringify(x.j),x2);
 ok('2d event ulang tidak membuat entitas ganda',count("select count(*) from auto_links")===n1);
 x=await post(ev(U(911),[item('work_order',10,{judul:'Servis 10rb',status:'open',tanggal_mulai:'2026-12-01'})]));
 ok('2e event_id baru, item sama, versi sama: unchanged dengan apm_code sama',x.j.accepted[0].status==='unchanged'&&x.j.accepted[0].apm_code==='WOR-0001',x);
 // --- versi
 x=await post(ev(U(912),[item('work_order',10,{judul:'Servis 10rb',status:'proses',tanggal_mulai:'2026-12-01'},{v:2})]));
 ok('3a versi lebih tinggi memperbarui',x.j.accepted[0].status==='updated'&&x.j.accepted[0].apm_code==='WOR-0001',x);
 ok('3b status dipetakan proses -> in_progress dan nilai asli disimpan',psql('apm_test',"select status||'/'||status_raw from auto_links where apm_code='WOR-0001'").stdout.trim()==='in_progress/proses');
 x=await post(ev(U(913),[item('work_order',10,{judul:'LAMA',status:'open'},{v:1})]));
 ok('3c versi lebih rendah tidak menimpa',x.j.accepted[0].status==='unchanged'&&psql('apm_test',"select data->>'judul' from auto_links where apm_code='WOR-0001'").stdout.trim()==='Servis 10rb',x);
 x=await post(ev(U(914),[item('work_order',10,{judul:'Servis 10rb',status:'tunda'},{v:3})]));
 ok('3d tunda -> on_hold',psql('apm_test',"select status from auto_links where apm_code='WOR-0001'").stdout.trim()==='on_hold',x);
 ok('3e upsert mengganti isi (kolom yang tidak dikirim hilang)',psql('apm_test',"select (data ? 'tanggal_mulai') from auto_links where apm_code='WOR-0001'").stdout.trim()==='f');
 x=await post(ev(U(915),[item('job_card',20,{work_order_ref:U(10),urutan:1,judul:'Ganti oli',status:'belum'},{v:2,apm:'JCD-0001'})]));
 ok('3f apm_code yang sama dari Auto diterima',x.j.accepted[0].apm_code==='JCD-0001',x);
 // --- cancel
 const nb=count("select count(*) from auto_links");
 x=await post(ev(U(920),[item('work_order',10,{},{op:'cancel',v:4})]));
 ok('4a cancel mengubah status menjadi cancelled',x.j.accepted[0].status==='updated'&&psql('apm_test',"select status from auto_links where apm_code='WOR-0001'").stdout.trim()==='cancelled',x);
 ok('4b cancel tidak menghapus baris',count("select count(*) from auto_links")===nb);
 x=await post(ev(U(921),[item('work_order',10,{},{op:'cancel',v:4})]));ok('4c cancel ulang (versi sama): unchanged',x.j.accepted[0].status==='unchanged',x);
 x=await post(ev(U(922),[item('job_card',20,{},{op:'cancel',v:3})]));ok('4d cancel job_card',psql('apm_test',"select status from auto_links where apm_code='JCD-0001'").stdout.trim()==='cancelled',x);
 x=await post(ev(U(923),[item('project',1,{},{op:'cancel',v:5})]));ok('4e cancel untuk project ditolak',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(924),[item('work_order',99,{},{op:'cancel',v:2})]));ok('4f cancel item tak dikenal ditolak',x.j.rejected[0].code==='invalid',x);
 // --- project_code
 x=await post(ev(U(930),[item('project',3,{nama:'X'},{pc:'PRJ-4242'})]));ok('5a project_code tak dikenal: unknown_project',x.j.rejected[0].code==='unknown_project',x);
 x=await post(ev(U(931),[item('project',3,{nama:'X'},{pc:'PRJ-0009'})]));ok('5b project ada tetapi tidak di daftar izin: unknown_project',x.j.rejected[0].code==='unknown_project',x);
 x=await post(ev(U(932),[item('project',3,{nama:'X'},{pc:'PRJ-0010'})]));ok('5c satu project APM tidak boleh ditautkan ke dua project Auto',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(934),[item('work_order',12,{judul:'W'},{pc:'PRJ-0001'})]));ok('5c2 project di daftar izin tetapi area APM Work: forbidden',x.j.rejected[0].code==='forbidden',x);
 psql('apm_test',"update projects set life_area='Work' where no='PRJ-0008'");
 x=await post(ev(U(933),[item('work_order',11,{judul:'W'})]));ok('5d project APM bukan Automotive: forbidden',x.j.rejected[0].code==='forbidden',x);
 psql('apm_test',"update projects set life_area='Automotive' where no='PRJ-0008'");
 // --- batas
 const many=[];for(let i=0;i<51;i++)many.push(item('project',100+i,{nama:'p'}));
 x=await post(ev(U(940),many));ok('6a 51 event ditolak 413',x.s===413,x);
 const many50=[];for(let i=0;i<50;i++)many50.push(item('work_order',200+i,{judul:'w'+i}));
 x=await post(ev(U(941),many50));ok('6b 50 event diterima',x.s===200&&x.j.accepted.length===50,x.s);
 ok('6b2 nomor WOR berurutan tanpa celah',psql('apm_test',"select max(apm_code) from auto_links where entity='work_order'").stdout.trim()==='WOR-0051');
 const big=ev(U(942),[item('work_order',300,{judul:'x',hasil:'y'.repeat(100)})]).replace('"y','"'+'z'.repeat(270000)+'y');
 x=await post(big);ok('6c badan > 256 KB ditolak 413',x.s===413,x.s);
 // --- kunci dan isi
 x=await post(ev(U(950),[item('work_order',301,{judul:'a',rahasia:'1'})]));ok('7a kunci data di luar daftar: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(JSON.stringify({...JSON.parse(ev(U(951),[item('project',1,{nama:'A'})])),tambahan:1}));ok('7b kunci tingkat atas di luar daftar: 400',x.s===400,x);
 x=await post(ev(U(952),[{...item('work_order',302,{judul:'a'}),ekstra:1}]));ok('7c kunci item di luar daftar: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(953),[item('work_order',303,{judul:'a',kendaraan:{merk:'A',warna:'x'}})]));ok('7d kunci kendaraan di luar daftar: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(954),[item('work_order',304,{judul:'a',status:'aneh'})]));ok('7e status di luar kosakata: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(955),[item('work_order',305,{judul:'a',tanggal_mulai:'15-12-2026'})]));ok('7f tanggal bukan YYYY-MM-DD: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(956),[item('work_order',306,{judul:'a',tanggal_mulai:'2026-12-10',tanggal_selesai:'2026-12-01'})]));ok('7g tanggal selesai sebelum mulai: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(957),[item('work_order',307,{judul:'a',tanggal_mulai:'2026-02-31'})]));ok('7h tanggal tidak ada di kalender: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(958),[item('work_order',308,{status:'open'})]));ok('7i work_order tanpa judul: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(959),[item('job_card',309,{judul:'a',work_order_ref:U(7777)})]));ok('7j job_card dengan work_order tak dikenal: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(960),[item('work_order',310,{judul:'a',km_saat_selesai:12345,kendaraan:{merk:'Honda',model:'ADV',tahun:2022,nopol:'B 1 AB'}})]));ok('7k km_saat_selesai dan kendaraan lengkap diterima; km_saat_mulai tidak wajib',x.j.accepted.length===1,x);
 x=await post(ev(U(961),[item('work_order',311,{judul:'a'},{apm:'WOR-9999'})]));ok('7l apm_code untuk item yang belum dikenal: invalid',x.j.rejected[0].code==='invalid',x);
 x=await post(ev(U(962),[item('job_card',312,{judul:'a',work_order_ref:U(10)}),item('work_order',313,{judul:'b'})]));ok('7m urutan salah (job_card sebelum work_order): item kedua invalid',x.j.rejected.length===1&&x.j.rejected[0].local_ref.id===U(313),x);
 x=await post(ev(U(963),[item('work_order',314,{judul:'ok'}),item('work_order',315,{judul:'a',status:'aneh'})]));ok('7n satu item gagal tidak membatalkan yang lain',x.j.accepted.length===1&&x.j.rejected.length===1,x);
 ok('7o item yang ditolak tidak meninggalkan baris atau nomor terbuang',count("select count(*) from auto_links where local_id='"+U(315)+"'")===0&&count("select count(*) from auto_links where local_id='"+U(314)+"'")===1);
 x=await post('{bukan json');ok('7p badan bukan JSON: 400',x.s===400,x);
 // --- life area
 const nl=count("select count(*) from auto_links");
 x=await post(ev(U(970),[item('project',1,{nama:'A'}),item('work_order',320,{judul:'a'})],'Work'));
 ok('8a life_area selain Automotive: 200 semua item forbidden',x.s===200&&x.j.accepted.length===0&&x.j.rejected.length===2&&x.j.rejected.every(r=>r.code==='forbidden'),x);
 ok('8b tidak ada yang tersimpan',count("select count(*) from auto_links")===nl);
 // --- keamanan
 const logs=psql('apm_test',"select count(*) from auto_inbox where response::text ilike '%"+SECRET+"%'").stdout.trim();ok('9a rahasia tidak ada di auto_inbox',logs==='0');
 ok('9b tidak ada baris di antrean integrasi (tabel tidak ada atau kosong)',psql('apm_test',"select to_regclass('public.integration_outbox') is null").stdout.trim()==='t');
 ok('9c service_role dapat memanggil; authenticated tidak',psql('apm_test',"set role authenticated; select public.auto_events_apply('{}'::jsonb,'x')").status!==0&&psql('apm_test',"set role anon; select public.auto_events_apply('{}'::jsonb,'x')").status!==0);
 ok('9d authenticated tidak dapat membaca auto_inbox',psql('apm_test',"set role authenticated; select * from auto_inbox").status!==0);
 ok('9e pengguna hanya melihat link miliknya (RLS)',psql('apm_test',"set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222'; select count(*) from auto_links").stdout.trim()==='0'&&psql('apm_test',"set role authenticated; set request.jwt.claim.sub='"+OWN+"'; select count(*) from auto_links").stdout.trim()!=='0');
 ok('9f pembersihan inbox bekerja',(psql('apm_test',"update auto_inbox set received_at=now()-interval '40 days' where event_id='"+U(900)+"'; set role service_role; select public.auto_inbox_purge(30)").stdout.trim().split('\n').pop())==='1');
 // --- rollback
 r=run('apm_test',path.join(path.dirname(SQL),'altairordo_upgrade_37_rollback.sql'));ok('rollback berhenti bila masih ada data',r.status!==0&&/masih berisi data/.test(r.stderr),r.stderr);
 psql('apm_test','delete from auto_links');r=run('apm_test',path.join(path.dirname(SQL),'altairordo_upgrade_37_rollback.sql'));
 ok('rollback berjalan setelah data dikosongkan',r.status===0&&psql('apm_test',"select to_regclass('public.auto_links') is null").stdout.trim()==='t',r.stderr);
 console.log(`HASIL: ${pass} PASS, ${fail} FAIL`);
})();
