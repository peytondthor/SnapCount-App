
const UNREC='UNRECOGNIZED';const NOTES='NOTES';
const META={off_self:{side:"offense",pre:"Offense",label:"Self Scout/Data"},off_scout:{side:"offense",pre:"Offense",label:"Scout Opponent's Defense"},def_self:{side:"defense",pre:"Defense",label:"Self Scout/Data"},def_scout:{side:"defense",pre:"Defense",label:"Scout Opponent's Offense"}};
const ORDER={offense:["off_self","off_scout"],defense:["def_self","def_scout"]};
const SCOUT={off_scout:1,def_scout:1};const isScout=k=>!!SCOUT[k];
const SIDE={offense:{color:"#F2B500",tc:"#FFD23F",soft:"rgba(242,181,0,.16)",line:"rgba(242,181,0,.45)",label:"Offense"},defense:{color:"#36B0E0",tc:"#79CDF5",soft:"rgba(54,176,224,.18)",line:"rgba(54,176,224,.5)",label:"Defense"}};
const SEED_VOCAB={off_self:`# OUR offense's names\n2x2 / two by two / deuce -> Deuce ; trips -> Trips ; bunch -> Bunch\nzone / inside zone -> Inside Zone`,off_scout:`# How OUR OFFENSE labels the defense we scout\nover, under, bear (fronts) ; cover 1/2/3/4, quarters (coverages)`,def_self:`# OUR defense's calls\nfronts: Over, Under, Bear ; coverages: 0,1,2,3,4, Quarters`,def_scout:`# How OUR DEFENSE labels the opponent offense\n2x2 / two by two -> Pro Spread ; trips -> Trips ; bunch -> Stack`};

function freshP(){const o={};Object.keys(META).forEach(k=>{o[k]={master:{uploaded:false,columns:[],known:{},numeric:{},obj:{},source:''},vocab:SEED_VOCAB[k],games:[],ag:-1};});return o;}
function newGame(week,name){return{week:+week||1,name:name||'Game',source:'',uploaded:false,plays:[],cursor:0,film:null};}
let coaches={},activeCoach=null;let P,side,active,lastSub,listening=false,parsing=false,uploadTarget='master';
function defaultSettings(){return{defaultMode:'last',handsfree:false,cloudBooster:false,aiAssist:true,confirmExport:false,contrast:false,autoDD:true,carryForward:false,soundAlike:true,datasetOnly:true,lockStructure:true,theme:'chalk',swipeAutoAdvance:true,hudlSync:false};}
function newCoach(name){const id='c'+Date.now().toString(36)+Math.floor(Math.random()*1e4).toString(36);coaches[id]={name:name||'New Coach',P:freshP(),side:'offense',active:'off_self',lastSub:{offense:'off_self',defense:'def_self'},settings:defaultSettings(),tutorialSeen:false};return id;}
function loadCoach(id){if(!coaches[id])return;activeCoach=id;const c=coaches[id];P=c.P;side=c.side;active=c.active;lastSub=c.lastSub;}
function syncCoach(){const c=coaches[activeCoach];if(c){c.side=side;c.active=active;c.lastSub=lastSub;}}
activeCoach=newCoach('Coach 1');loadCoach(activeCoach);
const $=id=>document.getElementById(id),C=()=>P[active],M=()=>C().master,G=()=>{const c=C();return c.ag>=0?c.games[c.ag]:null;};
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
const norm=h=>String(h).toLowerCase().replace(/[^a-z0-9]/g,'');

/* number words <-> digits + rt/lt */
const U={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
const TENS={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
function wordsToDigits(str){let r=str;r=r.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g,(m,a,b)=>String(TENS[a]+U[b]));
  r=r.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/g,m=>String(TENS[m]));
  r=r.replace(/\b(nineteen|eighteen|seventeen|sixteen|fifteen|fourteen|thirteen|twelve|eleven|ten|nine|eight|seven|six|five|four|three|two|one|zero)\b/g,m=>String(U[m]));return r;}
function pipe(str){let r=' '+String(str).toLowerCase().replace(/[^a-z0-9+\-/ ]/g,' ').replace(/\s+/g,' ')+' ';r=r.replace(/\brt\b/g,'right').replace(/\blt\b/g,'left');return wordsToDigits(r);}
function canon(str){return pipe(str).replace(/\s+/g,' ').trim();}
function rx(t){return String(t).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
function colByNorm(cols,fn){return (cols.find(c=>fn(norm(c.name)))||{}).name;}
function parseAliases(vocab){const map=[];(vocab||'').split(/\n/).forEach(line=>{const l=line.trim();if(!l||l[0]==='#'||l.indexOf('->')<0)return;const parts=l.split('->');const val=(parts[1]||'').trim();if(!val)return;parts[0].split(/[\/,;]/).forEach(tok=>{const t=tok.trim();if(t)map.push([t,val]);});});return map;}
const STOP=new Set("and the a an of on in to for with is it was play then we they at by hash yard yards gain loss no ball goal his her our".split(" "));
/* ---- v10: filler words, plural-tolerant + sound-alike matching ---- */
const FILLER=new Set("uh um umm uhh uhm er erm ah eh oh hmm like so okay ok yeah yep yup nah well basically literally actually just kinda sorta gonna wanna lemme gotta its it's that's there's here's you know i mean alright lemme".split(" "));
function stripFiller(w){return (' '+String(w)+' ').split(/\s+/).filter(t=>t&&!FILLER.has(t)).join(' ').trim();}
function singularize(w){if(w.length<=3)return w;if(/ss$/.test(w))return w;if(/ies$/.test(w))return w.slice(0,-3)+'y';if(/(ches|shes|xes|zes|ses)$/.test(w))return w.slice(0,-2);if(/s$/.test(w))return w.slice(0,-1);return w;}
function pluralLoose(word){return rx(singularize(word))+'(?:e?s)?';}
function termPattern(key){return String(key).split(/\s+/).filter(Boolean).map(pluralLoose).join('\\s+');}
function termRegex(key){return new RegExp('\\b'+termPattern(key)+'\\b');}
function phon(s){let w=String(s).toLowerCase().replace(/[^a-z]/g,'');if(!w)return'';w=w.replace(/ph/g,'f').replace(/ck/g,'k').replace(/sch/g,'sk').replace(/sc/g,'sk').replace(/sh/g,'s').replace(/ch/g,'k').replace(/th/g,'t').replace(/wh/g,'w').replace(/qu/g,'kw');const first=w[0];let rest=w.slice(1).replace(/[aeiouhwy]/g,'');const map={b:'p',v:'f',z:'s',c:'k',g:'k',d:'t',m:'n'};rest=rest.split('').map(c=>map[c]||c).join('').replace(/(.)\1+/g,'$1');return (first+rest).slice(0,5);}
function lev(a,b){const m=a.length,n=b.length;if(!m)return n;if(!n)return m;let prev=Array.from({length:n+1},(_,j)=>j),cur=new Array(n+1).fill(0);for(let i=1;i<=m;i++){cur[0]=i;for(let j=1;j<=n;j++){const c=a[i-1]===b[j-1]?0:1;cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+c);}[prev,cur]=[cur,prev];}return prev[n];}
function soundsLike(a,b){if(a===b)return true;const la=a.length,lb=b.length;if(Math.abs(la-lb)>2)return false;const thr=la<=4?1:la<=7?2:3;if(lev(a,b)<=thr)return true;const pa=phon(a),pb=phon(b);return !!pa&&pa===pb;}
function SETT(k){try{return curSettings()[k];}catch(e){return undefined;}}

/* LOCAL parser -> {out, leftover} */
function wordClaimedElsewhere(m,word,exceptCol){const k=canon(word);if(!k)return true;if(STOP.has(k)||FILLER.has(k))return true;if(/^(run|rush|running|rushed|pass|passing|threw|throw|dropback|rpo|complete|completion|caught|catch|incomplete|sack|sacked|scramble|touchdown|td|interception|intercepted|picked|pick|fumble|penalty|flag|tfl|left|right|middle|center|mid|hash|goal|first|second|third|fourth|offense|defense|kick|punt)$/.test(k))return true;for(const c of (m.columns||[])){if(c.name===exceptCol||c.name===UNREC||c.name===NOTES)continue;const arr=m.known[c.name]||[];for(const v of arr){if(canon(v)===k)return true;}}return false;}
function localParse(text,m,game,catVocab){
  const out={},prov={}; let w=pipe(text);
  const eat=re=>{w=w.replace(re,' ');};
  const setObj=(cn,val)=>{const col=m.obj[cn];if(col&&val!=null&&val!==''&&out[col]==null){out[col]=String(val);prov[col]='exact';}};
  const taken=col=>game.plays[game.cursor]&&game.plays[game.cursor][col]&&String(game.plays[game.cursor][col]).trim();
  const NUM='(\\d{1,2})';const O={first:1,'1st':1,second:2,'2nd':2,third:3,'3rd':3,fourth:4,'4th':4};
  let mm=w.match(/\b(first|second|third|fourth|1st|2nd|3rd|4th)\s+(?:and|&|n|-)?\s*(goal|g|\d{1,2})\b/);
  if(mm){setObj('dn',O[mm[1]]);setObj('dist',(mm[2]==='goal'||mm[2]==='g')?'G':mm[2]);eat(new RegExp(rx(mm[0])));}
  mm=w.match(/\b(left|right|middle|center|mid)\s+hash\b/)||w.match(/\bhash\s+(left|right|middle|center|mid)\b/);
  if(mm){const h=mm[1][0];setObj('hash',h==='l'?'L':h==='r'?'R':'M');eat(new RegExp(rx(mm[0])));}
  mm=w.match(/\bown\s*(\d{1,2})\b/); if(mm){setObj('yard','-'+mm[1]);eat(new RegExp(rx(mm[0])));}
  mm=w.match(/\b(?:opp|opponent)\s*(\d{1,2})\b/); if(mm){setObj('yard','+'+mm[1]);eat(new RegExp(rx(mm[0])));}
  mm=w.match(/\b(?:ball on|at the|on the)\s+(\d{1,2})\b/); if(mm){setObj('yard',mm[1]);eat(new RegExp(rx(mm[0])));}
  if(/\bno gain\b/.test(w)){setObj('gain','0');eat(/\bno gain\b/);}
  mm=w.match(new RegExp('\\b(?:gain of|gained|gain|plus|for)\\s*'+NUM+'\\b')); if(mm){setObj('gain',mm[1]);eat(new RegExp(rx(mm[0])));}
  mm=w.match(new RegExp('\\b(?:loss of|lost|loss|minus|sack for)\\s*'+NUM+'\\b')); if(mm){setObj('gain','-'+mm[1]);eat(new RegExp(rx(mm[0])));}
  mm=w.match(new RegExp('\\b'+NUM+'\\s*(?:yard|yd|yds|yards)\\b')); if(mm){setObj('gain',mm[1]);eat(new RegExp(rx(mm[0])));}
  if(/\b(run|rush|running|rushed)\b/.test(w)){setObj('type','Run');eat(/\b(run|rush|running|rushed)\b/);}
  if(/\b(pass|passing|threw|throw|dropback|drop back|rpo)\b/.test(w)){setObj('type','Pass');eat(/\b(pass|passing|threw|throw|dropback|drop back|rpo)\b/);}
  const RES=[[/\bincomplete\b/,'Incomplete'],[/\b(complete|completion|caught|catch)\b/,'Complete'],[/\bsack(ed)?\b/,'Sack'],[/\bscramble\b/,'Scramble'],[/\b(touchdown|td)\b/,'TD'],[/\b(interception|intercepted|picked|pick)\b/,'INT'],[/\bfumble\w*\s+lost\b/,'Fumble Lost'],[/\blost\s+fumble\b/,'Fumble Lost'],[/\bfumble\w*\s+recover\w*\b/,'Fumble Recovered'],[/\brecover\w*\s+fumble\b/,'Fumble Recovered'],[/\bfumble\b/,'Fumble'],[/\b(penalty|flag)\b/,'Penalty'],[/\b(tfl|tackle for loss)\b/,'TFL']];
  for(const pr of RES){if(pr[0].test(w)){setObj('result',pr[1]);eat(pr[0]);break;}}
  if(/\b(offense|offensive)\b/.test(w)){setObj('odk','O');eat(/\b(offense|offensive)\b/);} else if(/\b(defense|defensive)\b/.test(w)){setObj('odk','D');eat(/\b(defense|defensive)\b/);} else if(/\b(kick|punt|field goal|fg|kickoff|special teams)\b/.test(w)){setObj('odk','K');eat(/\b(kick|punt|field goal|fg|kickoff|special teams)\b/);}
  const qcol=colByNorm(m.columns,n=>n==='qtr'||n==='quarter'||n==='q');
  if(qcol&&out[qcol]==null&&!taken(qcol)){let qm=w.match(/\b(first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter\b/)||w.match(/\bq\s*([1-4])\b/);if(qm){out[qcol]=String(O[qm[1]]||qm[1]);prov[qcol]='exact';eat(new RegExp(rx(qm[0])));}else if(/\b(overtime|ot)\b/.test(w)){out[qcol]='OT';prov[qcol]='exact';eat(/\b(overtime|ot)\b/);}}
  const pcol=colByNorm(m.columns,n=>n.indexOf('pers')>=0);
  if(pcol&&out[pcol]==null&&!taken(pcol)){const pm=w.match(/\b([0-2]\d)\s*(?:personnel|pers|p)\b/);if(pm){out[pcol]=pm[1];prov[pcol]='exact';eat(new RegExp(rx(pm[0])));}}
  // strip disfluencies/filler before subjective term matching (objective parse above is untouched)
  w=stripFiller(w);
  // learned values -> column (plural / singular tolerant)
  const valByCanon={},terms=[];
  m.columns.forEach(c=>{if(c.name===UNREC||c.name===NOTES||m.numeric[c.name])return;(m.known[c.name]||[]).forEach(v=>{const key=canon(v);if(key.length>=2){if(!valByCanon[key])valByCanon[key]=[c.name,v];terms.push([key,c.name,v]);}});});
  terms.sort((a,b)=>b[0].length-a[0].length).forEach(t=>{if(out[t[1]]!=null||taken(t[1]))return;const re=termRegex(t[0]);if(re.test(w)){out[t[1]]=t[2];prov[t[1]]='exact';w=w.replace(re,' ');}});
  parseAliases(catVocab).sort((a,b)=>canon(b[0]).length-canon(a[0]).length).forEach(pr=>{const tgt=valByCanon[canon(pr[1])];if(!tgt||out[tgt[0]]!=null||taken(tgt[0]))return;const ca=canon(pr[0]);if(ca){const re=termRegex(ca);if(re.test(w)){out[tgt[0]]=tgt[1];prov[tgt[0]]='exact';w=w.replace(re,' ');}}});
  // "cover" + number(s) [+ one trailing descriptor word like man/robber/match IF it isn't a tag for another column]
  (function(){const cc=m.columns.find(c=>c.name!==UNREC&&c.name!==NOTES&&/cover/i.test(c.name));if(!cc)return;if(out[cc.name]!=null||taken(cc.name))return;const cm=w.match(/\bcover(?:age)?\s+(\d+(?:\s+\d+)*|[a-z]+)\b/);if(!cm)return;let parts=cm[1].replace(/\s+/g,' ').trim();let eaten=cm[0];if(/^\d/.test(parts)){const after=w.slice(w.indexOf(cm[0])+cm[0].length);const tm=after.match(/^\s+([a-z]+)\b/);if(tm&&!wordClaimedElsewhere(m,tm[1],cc.name)){parts+=' '+tm[1];eaten=cm[0]+tm[0];}}const val=parts.split(' ').map(x=>/^\d+$/.test(x)?x:(x.charAt(0).toUpperCase()+x.slice(1))).join(' ');out[cc.name]=val;prov[cc.name]='exact';w=w.replace(new RegExp(rx(eaten)),' ');})();
  // sound-alike fallback: snap leftover tokens to dataset terms they resemble (Sing->Scene, dope->hope, etc.)
  if(SETT('soundAlike')!==false){
    const cands=[];m.columns.forEach(c=>{if(c.name===UNREC||c.name===NOTES||m.numeric[c.name])return;if(out[c.name]!=null||taken(c.name))return;(m.known[c.name]||[]).forEach(v=>{const k=canon(v);if(k.length>=3)cands.push({k,kc:k.replace(/\s+/g,''),wc:k.split(/\s+/).length,col:c.name,val:v});});});
    cands.sort((a,b)=>b.k.length-a.k.length);
    let toks=w.split(/\s+/).filter(Boolean);
    for(const cand of cands){if(out[cand.col]!=null||taken(cand.col))continue;for(let i=0;i+cand.wc<=toks.length;i++){const win=toks.slice(i,i+cand.wc).join('');if(win.length<3||STOP.has(win))continue;if(soundsLike(win,cand.kc)){out[cand.col]=cand.val;prov[cand.col]='fuzzy';toks.splice(i,cand.wc);break;}}}
    w=' '+toks.join(' ')+' ';
  }
  // leftover = whatever's left minus stopwords / filler / lone numbers-as-noise
  const leftover=w.split(/\s+/).filter(t=>t&&!STOP.has(t)&&!FILLER.has(t)).join(' ').trim();
  return {out,leftover,prov};
}

/* objective detection */
const CANON={play:["play","play#","playno","playnumber","no","number","clip","index","seq","odkno","playid","pl"],odk:["odk","odk1","phase","odktype"],dn:["dn","down","dn1"],dist:["dist","distance","togo","dist1","dst"],hash:["hash","hashmark","hsh","hm"],yard:["yardln","yardline","yl","yrdln","spot","los","ballon","fieldpos","yard"],type:["playtype","type","runpass","rp"],result:["result","outcome","playresult","res"],gain:["gnls","gain","gainloss","yards","net","yds","gn"]};
function detectObj(head){const map={},used=new Set();Object.keys(CANON).forEach(cn=>{const al=CANON[cn];let hit=head.find(h=>!used.has(h)&&al.includes(norm(h)))||head.find(h=>!used.has(h)&&al.some(a=>norm(h).startsWith(a)));if(hit){map[cn]=hit;used.add(hit);}});return map;}

/* ---- v15 quick stats: significant tendencies only ---- */
function qsCol(m,rxp){const c=(m.columns||[]).find(c=>c.name!==UNREC&&c.name!==NOTES&&rxp.test(norm(c.name)));return c?c.name:null;}
function qsCounts(plays,col){const map={};plays.forEach(p=>{const v=String(p[col]||'').trim();if(!v)return;const k=v.toUpperCase();map[k]=(map[k]||0)+1;});return Object.entries(map).sort((a,b)=>b[1]-a[1]);}
function qsFrontClass(v){v=' '+String(v).toLowerCase()+' ';if(/3-3|3 3 stack|33 stack|stack/.test(v))return 'Odd stack (3-3)';if(/5-2|52|bear/.test(v))return 'Bear front (5-2)';if(/3-4|34|odd|okie|3 man|three man|tite|mint/.test(v))return 'Odd / 3-man front (3-4)';if(/4-3|43|4-2-5|425|even|over|under|nickel/.test(v))return 'Even front (4-3 / 4-2-5)';return null;}
function qsRestPct(plays,fCol,fm,cc2,val){const other=plays.filter(p=>{const f=String(p[fCol]||'').trim().toUpperCase();return f&&f!==fm&&String(p[cc2]||'').trim();});if(other.length<4)return null;const hit=other.filter(p=>String(p[cc2]||'').trim().toUpperCase()===val).length;return Math.round(hit/other.length*100);}
function qsCard(k,v,sub){return '<div class="ancard"><div class="ack">'+esc(k)+'</div><div class="acv">'+esc(v)+'</div><div class="qssub">'+sub+'</div></div>';}
function qsList(title,rows,tot){if(!rows.length||!tot)return '';return '<div class="qslist"><div class="qslt">'+esc(title)+'</div>'+rows.map(([v,c])=>{const p=Math.round(c/tot*100);return '<div class="qsrow"><span class="qsv">'+esc(v)+'</span><span class="qsbarw"><i style="width:'+p+'%"></i></span><span class="qsn">'+c+' \u00b7 '+p+'%</span></div>';}).join('')+'</div>';}
let qsLens='all';
function qsLensLabel(){return qsLens==='third'?'3rd down':qsLens==='rz'?'Red zone':'All plays';}
function qsLensPlays(list,m){if(qsLens==='third')return list.filter(p=>getDown(m,p)===3);
  if(qsLens==='rz'){const yc=m.obj&&m.obj.yard;if(!yc)return list;return list.filter(p=>{const v=parseFloat(String(p[yc]||'').replace(/[^0-9.\-]/g,''));return isFinite(v)&&v<=20&&v>0;});}
  return list;}
function qsLensBar(){const b=(l,t)=>'<button class="qlens'+(qsLens===l?' on':'')+'" data-l="'+l+'">'+t+'</button>';
  return '<div class="qslensbar">'+b('all','All plays')+b('third','3rd down')+b('rz','Red zone')+'<button class="qsprint" id="qsPrint" title="Print or save as PDF">&#128424; Game report</button></div>';}
function qsBindLens(box){box.querySelectorAll('.qlens').forEach(bt=>bt.onclick=()=>{qsLens=bt.dataset.l;renderQuickStats();});const pr=box.querySelector('#qsPrint');if(pr)pr.onclick=printGameReport;}
function printGameReport(){const g=G();if(!g||!g.plays.length){flash('Nothing to report yet');return;}
  renderQuickStats();const src=$('quickStats');if(!src)return;
  const tmp=document.createElement('div');tmp.innerHTML=src.innerHTML;const lb=tmp.querySelector('.qslensbar');if(lb)lb.remove();
  const me=META[active];const today=new Date().toLocaleDateString();
  $('reportSheet').innerHTML='<div class="rphead"><div class="rptitle">SNAP COUNT \u2014 GAME REPORT</div><div class="rpsub">'+esc(me.side.toUpperCase()+' \u00b7 '+me.label)+' \u00b7 Week '+esc(String(g.week))+' \u2014 '+esc(g.name||'Game')+' \u00b7 '+g.plays.length+' plays \u00b7 Lens: '+qsLensLabel()+' \u00b7 '+today+'</div></div>'+tmp.innerHTML;
  setTimeout(()=>window.print(),60);}
function renderQuickStats(){const box=$('quickStats');if(!box)return;const g=G(),m=M();
  if(!g||!m||!g.plays.length){box.innerHTML='<div class="qsempty">Tendencies appear here as plays get tagged.</div>';return;}
  const plays=qsLensPlays(g.plays,m),n=plays.length;
  if(!n){box.innerHTML=qsLensBar()+'<div class="qsempty">No '+qsLensLabel().toLowerCase()+' plays tagged yet.</div>';qsBindLens(box);return;}
  const tagged=col=>plays.filter(p=>String(p[col]||'').trim());
  const minUse=Math.max(3,Math.ceil(n*0.05));
  const pct=(a,b)=>Math.round(a/b*100);
  const fCol=qsCol(m,/form/),cCol=qsCol(m,/cover/),bCol=qsCol(m,/blitz|pressure|stunt/),frCol=qsCol(m,/front/);
  const runCol=qsCol(m,/run.*(concept|play|scheme|game)|(concept|scheme).*run/)||qsCol(m,/^run$/);
  const passCol=qsCol(m,/(pass|route).*(concept|play|scheme)|(concept|scheme).*(pass|route)|^route/)||qsCol(m,/^pass$/);
  let cards='',lists='',notes=[];
  if(fCol){const cc=qsCounts(plays,fCol);const tot=cc.reduce((s,x)=>s+x[1],0);if(cc.length&&cc[0][1]>=minUse)cards+=qsCard('Top formation',cc[0][0],cc[0][1]+' of '+tot+' \u00b7 '+pct(cc[0][1],tot)+'%');}
  if(frCol){const cls={};tagged(frCol).forEach(p=>{const k=qsFrontClass(p[frCol]);if(k)cls[k]=(cls[k]||0)+1;});const e=Object.entries(cls).sort((a,b)=>b[1]-a[1]);const tot=e.reduce((s,x)=>s+x[1],0);if(e.length&&tot>=3)cards+=qsCard('Primary front',e[0][0],pct(e[0][1],tot)+'% of '+tot+' tagged fronts');}
  if(bCol){const cc=qsCounts(plays,bCol).filter(x=>!/^(no( blitz)?|none|base|n\/a|-)$/i.test(x[0]));const tot=cc.reduce((s,x)=>s+x[1],0);if(cc.length&&cc[0][1]>=2)cards+=qsCard('Primary blitz',cc[0][0],cc[0][1]+' of '+tot+' pressures');}
  const runPlays=plays.filter(p=>playType(m,p)==='run'),passPlays=plays.filter(p=>playType(m,p)==='pass');
  if(runCol){const src=runPlays.length?runPlays:plays;lists+=qsList('Top run plays',qsCounts(src,runCol).slice(0,3),src.filter(p=>String(p[runCol]||'').trim()).length);}
  if(passCol){const src=passPlays.length?passPlays:plays;lists+=qsList('Top pass / route concepts',qsCounts(src,passCol).slice(0,3),src.filter(p=>String(p[passCol]||'').trim()).length);}
  if(cCol)lists+=qsList('Top coverages',qsCounts(plays,cCol).slice(0,3),tagged(cCol).length);
  if(fCol){const forms=qsCounts(plays,fCol).filter(x=>x[1]>=Math.max(4,minUse));
    forms.forEach(fx=>{const fm=fx[0];const sub=plays.filter(p=>String(p[fCol]||'').trim().toUpperCase()===fm);
      [runCol,passCol].filter(Boolean).forEach(cc2=>{const e=qsCounts(sub,cc2);const tot=e.reduce((s,x)=>s+x[1],0);
        if(tot>=4&&e[0]&&e[0][1]/tot>=0.7){const share=pct(e[0][1],tot);const rest=qsRestPct(plays,fCol,fm,cc2,e[0][0]);
          notes.push({w:(e[0][1]/tot-0.5)*tot,t:'<b>'+esc(fm)+'</b>: '+esc(e[0][1]>0?e[0][0]:'')+' <b>'+share+'%</b> of the time ('+e[0][1]+' of '+tot+')'+(rest!=null?' \u2014 only '+rest+'% from anything else':'')});}});
      const rp=sub.map(p=>playType(m,p)).filter(Boolean);const r=rp.filter(x=>x==='run').length;
      if(rp.length>=4){const rs=r/rp.length;
        if(rs>=0.75)notes.push({w:(rs-0.5)*rp.length,t:'<b>'+esc(fm)+'</b>: they run it <b>'+pct(r,rp.length)+'%</b> of the time ('+r+' of '+rp.length+')'});
        else if(rs<=0.25)notes.push({w:(0.5-rs)*rp.length,t:'<b>'+esc(fm)+'</b>: they throw it <b>'+pct(rp.length-r,rp.length)+'%</b> of the time ('+(rp.length-r)+' of '+rp.length+')'});}});}
  {const tl=plays.filter(p=>{const d=getDown(m,p),ds=getDist(m,p);return d===3&&ds&&!ds.goal&&ds.val>=7;});
   const rp=tl.map(p=>playType(m,p)).filter(Boolean);const pas=rp.filter(x=>x==='pass').length;
   if(rp.length>=4&&pas/rp.length>=0.75)notes.push({w:(pas/rp.length-0.5)*rp.length,t:'<b>3rd &amp; long (7+)</b>: they pass <b>'+pct(pas,rp.length)+'%</b> of the time ('+pas+' of '+rp.length+')'});}
  notes.sort((a,b)=>b.w-a.w);notes=notes.slice(0,5);
  let html='';
  if(cards)html+='<div class="ancards qscards">'+cards+'</div>';
  if(lists)html+='<div class="qslists">'+lists+'</div>';
  if(notes.length)html+='<div class="scoutcard qsnotes"><h4>\u26a1 What jumps out</h4><ul class="scoutlist">'+notes.map(x=>'<li>'+x.t+'</li>').join('')+'</ul><div class="qsfoot">Only patterns with a real sample behind them are shown \u2014 one-off looks are ignored on purpose.</div></div>';
  if(!html)html='<div class="qsempty">Not enough tagged plays for reliable tendencies yet \u2014 they\u2019ll build as you tag.</div>';
  box.innerHTML=qsLensBar()+html;qsBindLens(box);}

/* tabs / games */
function applyAccent(o){const s=SIDE[o||side];const r=document.documentElement.style;r.setProperty('--accent',s.color);r.setProperty('--accent-soft',s.soft);r.setProperty('--accent-line',s.line);r.setProperty('--accent-text',s.tc||s.color);}
function renderTabs(){
  const tt=$('toptabs');tt.innerHTML='';["offense","defense"].forEach(s=>{const sm=SIDE[s],on=s===side,ct=ORDER[s].reduce((n,k)=>n+P[k].games.reduce((x,g)=>x+g.plays.length,0),0);
    const b=document.createElement('button');b.className='toptab'+(on?' on':'');b.style.setProperty('--t-color',sm.color);b.style.setProperty('--t-soft',sm.soft);b.innerHTML=`<span class="ic"></span><b>${sm.label}</b><span class="ct">${ct}</span>`;b.onclick=()=>setSide(s);tt.appendChild(b);});
  const st=$('subtabs');st.innerHTML='';ORDER[side].forEach(k=>{const on=k===active,me=META[k];const b=document.createElement('button');b.className='subtab'+(on?' on':'');b.innerHTML=`<span class="pre">${me.pre}:</span> ${me.label}${P[k].master.uploaded?`<span class="dn">&#10003;</span>`:''}`;b.onclick=()=>setProfile(k);st.appendChild(b);});
}
function renderGames(){
  const box=$('games');box.innerHTML='';const lab=document.createElement('span');lab.className='gtitle';lab.textContent=isScout(active)?'Opponent film by week':'Games by week';box.appendChild(lab);
  let curWk=null;
  C().games.map((g,i)=>({g,i})).sort((a,b)=>a.g.week-b.g.week||a.i-b.i).forEach(({g,i})=>{
    if(g.week!==curWk){curWk=g.week;const d=document.createElement('span');d.className='wkdiv';d.textContent='Wk '+g.week;box.appendChild(d);}
    const on=i===C().ag;const b=document.createElement('button');b.className='gchip'+(on?' on':'');
    b.innerHTML=`${esc(g.name)} <span class="pc">${g.uploaded?'('+g.plays.length+')':'\u00b7'}</span>`;b.onclick=()=>{C().ag=i;refreshAll();};
    if(on){const x=document.createElement('button');x.className='gx';x.textContent='\u00d7';x.title='Remove this game';x.setAttribute('aria-label','Remove Wk'+g.week+' '+g.name);x.onclick=ev=>{ev.stopPropagation();if(confirm('Remove Wk'+g.week+' '+g.name+'?')){C().games.splice(i,1);C().ag=C().games.length?Math.min(i,C().games.length-1):-1;refreshAll();}};b.appendChild(x);}box.appendChild(b);});
  const nb=document.createElement('button');nb.className='gnew';nb.textContent=isScout(active)?'+ Add opponent film':'+ Add week';nb.onclick=()=>openNew();box.appendChild(nb);
  const em=document.createElement('button');em.className='editmaster';em.textContent='Re-load season';em.title='Replace this category\u2019s season columns/terms';em.onclick=()=>{if(confirm('Re-load the season master for '+META[active].pre+': '+META[active].label+'? Keeps your games but replaces columns & learned terms.')){uploadTarget='master';$('file').click();}};box.appendChild(em);
}
function openNew(){const sc=isScout(active);const mx=C().games.reduce((m,g)=>Math.max(m,g.week),0);$('ngWeek').value=Math.max(1,mx+(sc?0:1));$('ngNameLbl').textContent=sc?'Opponent / film':'Label';$('ngName').placeholder=sc?'vs Central (Wk5 film)':'Self-scout';$('ngName').value=sc?'':'Self-scout';$('newform').style.display='flex';$('ngName').focus();}
$('ngCancel').onclick=()=>{$('newform').style.display='none';};
$('ngAdd').onclick=()=>{const wk=parseInt($('ngWeek').value)||1;const sc=isScout(active);let nm=$('ngName').value.trim();if(!sc){const idx=C().games.findIndex(g=>g.week===wk);if(idx>=0){C().ag=idx;$('newform').style.display='none';refreshAll();flash('Week '+wk+' already exists \u2014 opened it');return;}nm=nm||'Self-scout';}else{nm=nm||('Film '+(C().games.filter(g=>g.week===wk).length+1));}C().games.push(newGame(wk,nm));C().ag=C().games.length-1;$('newform').style.display='none';refreshAll();};
function setSide(s){side=s;active=lastSub[s];workView='tag';applyAccent();refreshAll();}
function setProfile(k){active=k;side=META[k].side;lastSub[side]=k;workView='tag';odkFilter='all';swOdk={O:true,D:true,K:true};applyAccent();refreshAll();pushNav({nav:'work',cat:k});}

function refreshAll(){syncCoach();scheduleSave();renderCoach();
  if(typeof navScreen!=='undefined'){if(navScreen==='home'){applyAccent('offense');renderHome();return;}if(navScreen==='sub'){applyAccent();renderSub();return;}}
  applyAccent();renderCrumbs();renderStepper();if(typeof maybeShowTour==='function')maybeShowTour();
  const me=META[active],full=`${me.pre}: ${me.label}`;$('kicker').textContent='Film Room · '+full;renderTabs();
  if(!M().uploaded){['games','newform','emptyGames','ggate','work'].forEach(id=>$(id).style.display='none');$('mgate').style.display='block';$('mgateName').textContent=full;$('stepText').style.display='';$('stepper').style.display='';return;}
  $('mgate').style.display='none';clearGateStatus('mgateStatus');$('games').style.display='flex';renderGames();
  const g=G();$('emptyGames').style.display=C().games.length?'none':'block';
  if(!g){$('ggate').style.display='none';$('work').style.display='none';$('stepText').style.display='';$('stepper').style.display='';return;}
  if(!g.uploaded){$('ggate').style.display='block';$('work').style.display='none';$('ggateName').textContent=`${full} — Wk${g.week} ${g.name}`;$('stepText').style.display='';$('stepper').style.display='';return;}
  $('stepText').style.display='none';$('stepper').style.display='none';
  skipCursorScroll=$('work').style.display!=='block';
  $('ggate').style.display='none';clearGateStatus('ggateStatus');$('work').style.display='block';
  $('bannerName').textContent=`${full.toUpperCase()} · WK${g.week} ${g.name.toUpperCase()}`;$('bannerSrc').textContent=g.source?('from '+g.source):'';
  $('vocab').value=C().vocab;renderCols();renderLearned();renderHead();renderBody();renderNav();renderObj();restoreFilm();updateWarn();applyView();
}

/* uploads */
$('mgateUpload').onclick=()=>{uploadTarget='master';$('file').click();};
$('ggateUpload').onclick=()=>{uploadTarget='game';$('file').click();};
$('reupload').onclick=()=>{const g=G();if(g&&confirm('Re-upload Wk'+g.week+' '+g.name+'? Clears its plays.')){Object.assign(g,{uploaded:false,plays:[],cursor:0,source:''});refreshAll();}};
$('file').onchange=async e=>{const f=e.target.files[0];if(!f)return;setStatus('Reading '+f.name+'\u2026');
  try{let head,rows;if(/\.(xlsx|xls)$/i.test(f.name))({head,rows}=await readXlsx(f));else({head,rows}=await readDelimited(f));
    const _clean=(head||[]).filter(x=>x&&String(x).trim()&&!/[\x00-\x08\x0E-\x1F]/.test(String(x)));
    if(!head||_clean.length<2){setStatus('That file doesn\u2019t look like a spreadsheet export \u2014 no column headers found. Export the file from Hudl as CSV or Excel and try again.',true);e.target.value='';return;}
    if(uploadTarget==='master'){loadMaster(M(),head,rows,f.name);refreshAll();flash('Season loaded: '+(M().columns.length)+' columns');
      const _d=dupTerms(M());if(_d.length)setTimeout(()=>openDupReview(true),400);
      if(rows.length<40)setStatus('Loaded, but that looks small for a full season \u2014 vocabulary may be incomplete. You can re-load a bigger export anytime.',true);
      else setStatus('Season columns and terms are set. Add a game to start tagging.');}
    else{const g=G();if(!g)return;loadGame(g,M(),head,rows,f.name);refreshAll();flash('Loaded '+g.plays.length+' plays from '+f.name);setStatus('Objective columns auto-filled. Play 1 is up \u2014 speak the scheme details.');}
  }catch(err){if(err&&err.message==='no-xlsx')setStatus('Could not load the Excel reader (no network). Re-export as <b>CSV</b> and upload that.',true);else setStatus('Could not read that file. A Hudl CSV export works best.',true);}
  e.target.value='';};
function readDelimited(f){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>{try{const text=r.result;const first=text.split(/\r?\n/)[0]||'';const delim=(first.split('\t').length>first.split(',').length)?'\t':',';const grid=parseDelim(text,delim).filter(row=>row.some(c=>String(c).trim()!==''));if(!grid.length)return rej(new Error('empty'));res({head:grid[0].map(h=>String(h).trim()),rows:grid.slice(1)});}catch(e){rej(e);}};r.onerror=()=>rej(new Error('read'));r.readAsText(f);});}
function parseDelim(text,delim){const rows=[];let row=[],c='',q=false;for(let i=0;i<text.length;i++){const ch=text[i];if(q){if(ch==='"'){if(text[i+1]==='"'){c+='"';i++;}else q=false;}else c+=ch;}else{if(ch==='"')q=true;else if(ch===delim){row.push(c);c='';}else if(ch==='\n'){row.push(c);rows.push(row);row=[];c='';}else if(ch==='\r'){}else c+=ch;}}if(c!==''||row.length){row.push(c);rows.push(row);}return rows;}
function loadXlsxLib(){return new Promise((res,rej)=>{if(window.XLSX)return res();const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';s.onload=()=>res();s.onerror=()=>rej(new Error('no-xlsx'));document.head.appendChild(s);});}
function readXlsx(f){return new Promise((res,rej)=>{loadXlsxLib().then(()=>{const r=new FileReader();r.onload=()=>{try{const wb=XLSX.read(new Uint8Array(r.result),{type:'array'});const ws=wb.Sheets[wb.SheetNames[0]];const arr=XLSX.utils.sheet_to_json(ws,{header:1,blankrows:false,defval:''});if(!arr.length)return rej(new Error('empty'));res({head:arr[0].map(h=>String(h).trim()),rows:arr.slice(1)});}catch(e){rej(e);}};r.onerror=()=>rej(new Error('read'));r.readAsArrayBuffer(f);}).catch(rej);});}
function loadMaster(m,head,rows,name){
  m.known={};m.numeric={};m.source=name;
  head.forEach((h,idx)=>{const counts=new Map();rows.forEach(r=>{const v=String(r[idx]??'').trim();if(v)counts.set(v,(counts.get(v)||0)+1);});const vals=[...counts.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]);const nums=vals.filter(v=>/^-?\d+(\.\d+)?$/.test(v)).length;m.numeric[h]=vals.length>0&&nums/vals.length>0.7;m.known[h]=vals.slice(0,80);});
  m.obj=detectObj(head);let cols=head.map(h=>({name:h||'COL',hint:''}));if(!m.obj.play){cols=[{name:'PLAY #',hint:'clip order'},...cols];m.obj.play='PLAY #';}
  if(!cols.some(c=>c.name===NOTES))cols.push({name:NOTES,hint:'free notes (say "notes ...")'});
  if(!cols.some(c=>c.name===UNREC))cols.push({name:UNREC,hint:'tags it could not sort'});
  m.columns=cols;m.uploaded=true;if(!m.hidden||typeof m.hidden!=='object')m.hidden={};forceBackup=true;}
/* ---- v10: duplicate terms across columns + column visibility ---- */
function dupTerms(m){const byKey={};(m.columns||[]).forEach(c=>{if(c.name===UNREC||c.name===NOTES||m.numeric[c.name])return;(m.known[c.name]||[]).forEach(v=>{const k=canon(v);if(k.length<2)return;(byKey[k]=byKey[k]||{label:v,items:[]});if(!byKey[k].items.some(it=>it.col===c.name))byKey[k].items.push({col:c.name,val:v});});});
  return Object.values(byKey).filter(o=>o.items.length>1);}
function isHidden(m,name){return !!(m.hidden&&m.hidden[name]);}
function visibleCols(m){return m.columns.filter(c=>!isHidden(m,c.name));}
/* ---- v11: auto-tag confidence / QC ---- */
function lowConf(p){return (p&&p._prov)?Object.keys(p._prov).filter(k=>p._prov[k]==='fuzzy'||p._prov[k]==='cloud'):[];}
function rowHasData(p,m){return m.columns.some(c=>c.name!==UNREC&&c.name!==NOTES&&c.name!==m.obj.play&&String(p[c.name]||'').trim());}
function typeMissing(p,m){return !!(m.obj.type&&rowHasData(p,m)&&!String(p[m.obj.type]||'').trim());}
function needsAttention(p,m){if(!p)return false;return !!p._flag||lowConf(p).length>0||typeMissing(p,m);}
function confirmRow(p){if(p&&p._prov)Object.keys(p._prov).forEach(k=>{if(p._prov[k]==='fuzzy'||p._prov[k]==='cloud')p._prov[k]='manual';});}
function provClass(p,col){if(!p||!p._prov)return'';const s=p._prov[col];return s==='fuzzy'?'conf-fuzzy':s==='cloud'?'conf-cloud':'';}
let _dupState=null;
function openDupReview(auto){const m=M();const dups=dupTerms(m);if(!dups.length){if(!auto)flash('No duplicate terms \u2014 every tag lives in one column');return;}
  _dupState=dups.map(d=>({key:canon(d.label),label:d.label,cols:d.items.map(it=>it.col),choice:d.items[0].col}));
  let prev=document.getElementById('dupModal');if(prev)prev.remove();
  const wrap=document.createElement('div');wrap.id='dupModal';wrap.className='modalwrap';
  wrap.innerHTML='<div class="modalcard"><h3>Review duplicate tags</h3><div class="msub">These tags were learned into more than one column when you uploaded your template \u2014 usually because the same word was used in two places in Hudl. For each tag, just pick the one column it should go into. It\u2019ll stay in the column you choose and be removed from the others, so when you say it, voice tagging files the play in the right place.</div><div id="dupList"></div><div class="modalbtns"><button id="dupCancel">Cancel</button><button class="go" id="dupApply">Apply changes</button></div></div>';
  document.body.appendChild(wrap);renderDupList();
  $('dupCancel').onclick=()=>{wrap.remove();_dupState=null;};
  $('dupApply').onclick=()=>{applyDupReview();wrap.remove();_dupState=null;};
  wrap.addEventListener('click',e=>{if(e.target===wrap){wrap.remove();_dupState=null;}});}
function renderDupList(){const box=$('dupList');if(!box||!_dupState)return;box.innerHTML=_dupState.map((d,di)=>{
  const cols=d.cols.map((c)=>{const sel=c===d.choice;return `<button class="dupcol${sel?' sel':''}" data-d="${di}" data-c="${esc(c)}">${esc(c)}${sel?' <span class="st">\u2713 goes here</span>':''}</button>`;}).join('');
  return `<div class="dupitem"><div class="dupterm">${esc(d.label)}</div><div class="dupcols">${cols}</div><div class="duphint">Choose the column &ldquo;${esc(d.label)}&rdquo; should go into \u2014 it\u2019ll be removed from the others.</div></div>`;}).join('');
  box.querySelectorAll('.dupcol').forEach(b=>b.onclick=()=>{const d=+b.dataset.d;_dupState[d].choice=b.dataset.c;renderDupList();});}
function applyDupReview(){const m=M();let removed=0;_dupState.forEach(d=>{d.cols.forEach(col=>{if(col===d.choice)return;const arr=m.known[col]||[];const before=arr.length;m.known[col]=arr.filter(v=>canon(v)!==d.key);removed+=before-m.known[col].length;});});
  forceBackup=true;refreshAll();flash(removed?('Filed '+removed+' duplicate tag'+(removed===1?'':'s')+' to one column'):'No changes');}
let _colFilterOpen=false;
function toggleColFilter(){_colFilterOpen=!_colFilterOpen;renderColFilter();}
function renderColFilter(){const bar=$('colFilterBar');if(!bar)return;const m=M();const up=m&&m.uploaded;
  if(!up){bar.style.display='none';return;}bar.style.display='';
  const hidCount=m.columns.filter(c=>isHidden(m,c.name)).length;
  let html=`<button class="colfbtn${hidCount?' act':''}" id="colFilterToggle">\u25a4 Columns${hidCount?' \u00b7 '+hidCount+' hidden':''}</button>`;
  if(_colFilterOpen){
    const objSet=new Set(Object.values(m.obj));
    const mk=c=>{const hid=isHidden(m,c.name);const lock=(c.name===UNREC||c.name===NOTES||c.name===m.obj.play);return `<button class="cfchip${hid?'':' on'}" data-col="${esc(c.name)}"${lock?' disabled style="opacity:.4;cursor:not-allowed"':''}>${esc(c.name)} <span class="cfx">${hid?'\u2715 hidden':'\u2713 shown'}</span></button>`;};
    const objCols=m.columns.filter(c=>objSet.has(c.name)&&c.name!==m.obj.play);
    const other=m.columns.filter(c=>!objSet.has(c.name)&&c.name!==UNREC&&c.name!==NOTES);
    html+='<div class="colfpanel" id="colFilterPanel">'
      +'<div class="cfh">Prefilled (objective) columns</div><div class="colfgrid">'+(objCols.length?objCols.map(mk).join(''):'<span class="colfnote">none detected</span>')+'</div>'
      +'<div class="cfh" style="margin-top:13px">Your tag columns</div><div class="colfgrid">'+(other.length?other.map(mk).join(''):'<span class="colfnote">none</span>')+'</div>'
      +'<div class="colfnote">Hidden columns disappear from the grid, swipe cards and the play strip so you can focus on just what you\u2019re recording (e.g. offense-only). Their data is kept and still exports to Hudl.</div>'
      +'<div class="colfbtns"><button id="colShowAll">Show all</button></div></div>';
  }
  bar.innerHTML=html;
  const tg=$('colFilterToggle');if(tg)tg.onclick=toggleColFilter;
  bar.querySelectorAll('.cfchip[data-col]').forEach(b=>{if(b.disabled)return;b.onclick=()=>{const m2=M();const col=b.dataset.col;m2.hidden=m2.hidden||{};if(m2.hidden[col])delete m2.hidden[col];else m2.hidden[col]=true;renderColFilter();renderHead();renderBody();renderObj();if(typeof swipeOn!=='undefined'&&swipeOn)renderSwipe();scheduleSave();};});
  const sa=$('colShowAll');if(sa)sa.onclick=()=>{const m2=M();m2.hidden={};renderColFilter();renderHead();renderBody();renderObj();if(typeof swipeOn!=='undefined'&&swipeOn)renderSwipe();scheduleSave();};}
function loadGame(g,m,head,rows,name){
  g.source=name;const idxOf={};m.columns.forEach(c=>{idxOf[c.name]=head.findIndex(h=>h===c.name);});
  g.plays=rows.map((r,i)=>{const o={};m.columns.forEach(c=>{const j=idxOf[c.name];o[c.name]=(j>=0)?String(r[j]??'').trim():'';});if(m.obj.play==='PLAY #'&&!o['PLAY #'])o['PLAY #']=String(i+1);return o;});
  g.cols=m.columns.filter(c=>idxOf[c.name]>=0&&c.name!==UNREC).map(c=>c.name);g.cursor=0;g.uploaded=true;forceBackup=true;}

/* workbench renders */
function flaggedCount(){return G().plays.filter(p=>p._flag).length;}
function renderNav(){const g=G(),n=g.plays.length;$('posNow').textContent=n?g.cursor+1:0;$('posTot').textContent=n;$('prev').disabled=odkStep(g,M(),g.cursor,-1)<0;$('next').disabled=odkStep(g,M(),g.cursor,1)<0;const fc=flaggedCount();$('flagCount').textContent=fc?('\u00b7 '+fc+' flagged \u26a0'):'';const pe=$('prog');if(pe){const done=g.plays.filter(p=>isPlayTagged(M(),p)).length;pe.textContent=n?('\u00b7 '+Math.round(100*done/n)+'% tagged'):'';}const nf=$('nextFlag');if(nf)nf.style.display=fc?'':'none';}
function objVal(cn){const g=G(),col=M().obj[cn],p=g.plays[g.cursor];return col&&p?(p[col]??''):'';}
function renderObj(){const order=[["play","#"],["odk","O/D/K"],["dndist","DN & DIST"],["hash","HASH"],["yard","YARD LN"],["type","PLAY TYPE"],["result","RESULT"],["gain","GN/LS"]];
  const box=$('objcard');box.innerHTML='';const _m=M();order.forEach(([key,lab])=>{if(key==='dndist'){if(isHidden(_m,_m.obj.dn)&&isHidden(_m,_m.obj.dist))return;}else{const _oc=_m.obj[key];if(_oc&&isHidden(_m,_oc))return;}let v;if(key==="dndist"){const d=objVal("dn"),di=objVal("dist");v=(d||di)?((d||'?')+' & '+(di||'?')):'';}else v=objVal(key);const el=document.createElement('div');el.className='obj'+(v?'':' miss');el.innerHTML=`<div class="k">${lab}</div><div class="v">${v?esc(v):'\u2014'}</div>`;box.appendChild(el);});if(typeof renderQuickChips==='function'&&workView!=='analytics'){if(typeof swipeOn!=='undefined'&&swipeOn){renderSwipe();}else{renderQuickChips();renderLiveTend();}}}
$('prev').onclick=()=>{noteActivity();const g=G();const i=odkStep(g,M(),g.cursor,-1);if(i>=0){g.cursor=i;renderNav();renderObj();renderBody();updateWarn();}};
$('next').onclick=()=>{noteActivity();const g=G();const i=odkStep(g,M(),g.cursor,1);if(i>=0){g.cursor=i;applyCarry(g.cursor);renderNav();renderObj();renderBody();updateWarn();}};
function structureLocked(){return SETT('lockStructure')!==false;}
function renderLockRow(){const el=$('lockRow');if(!el)return;const locked=structureLocked();const dn=dupTerms(M()).length;
  el.innerHTML='<span class="lk">'+(locked?'\u{1F512} Columns are protected so you don\u2019t delete one by accident \u2014 you can still add tags anytime.':'\u{1F513} Editing on \u2014 you can delete columns now. Turn protection back on when you\u2019re done.')+'</span>'
    +'<button id="lockToggle">'+(locked?'Allow editing columns':'Protect columns')+'</button>'
    +'<button id="dupBtn">Review duplicate tags'+(dn?(' \u00b7 '+dn):'')+'</button>';
  $('lockToggle').onclick=()=>{const s=curSettings();s.lockStructure=!structureLocked();scheduleSave();renderLockRow();renderCols();renderLearned();flash(structureLocked()?'Structure locked':'Structure unlocked \u2014 edits enabled');};
  $('dupBtn').onclick=()=>openDupReview(false);}
function addKnownTag(col,raw){const m=M();let t=String(raw||'').replace(/[^a-zA-Z0-9+\-/ ]/g,' ').replace(/\s+/g,' ').trim();if(!t)return null;const val=t.split(' ').map(x=>/^[0-9]/.test(x)?x:(x.charAt(0).toUpperCase()+x.slice(1))).join(' ');m.known[col]=m.known[col]||[];if(m.known[col].some(v=>canon(v)===canon(val)))return val;if(m.numeric[col]&&/[a-z]/i.test(val))m.numeric[col]=false;m.known[col].unshift(val);forceBackup=true;return val;}
function addColumn(){const m=M();const ui=m.columns.findIndex(c=>c.name===UNREC);m.columns.splice(ui<0?m.columns.length:ui,0,{name:'NEW COLUMN',hint:''});renderCols();renderHead();renderBody();flash('Added a column \u2014 give it tags below');}
function addTagToColumn(col,p){const v=prompt('New tag for \u201c'+col+'\u201d:');if(v==null)return;const val=addKnownTag(col,v);if(!val)return;if(p){pushUndo();p[col]=val;if(p._prov)p._prov[col]='manual';p._flag=hasUnrec(p);}if(typeof renderCols==='function')renderCols();renderObj();renderBody();if(typeof updateWarn==='function')updateWarn();scheduleSave();flash('Added \u201c'+val+'\u201d to '+col);}
function renderCols(){const m=M(),box=$('cols');if(!box)return;const locked=structureLocked();renderLockRow();
  const cards=m.columns.map((c,i)=>{if(c.name===UNREC||c.name===NOTES||c.name===m.obj.play)return '';const vals=m.known[c.name]||[];const cap=50;const shown=vals.slice(0,cap);
    const chips=shown.map((v,vi)=>'<span class="tagchip">'+esc(v)+'<button class="x" data-col="'+esc(c.name)+'" data-vi="'+vi+'" title="Remove" aria-label="Remove tag '+esc(v)+'">\u00d7</button></span>').join('')||'<span class="tagnone">No tags yet \u2014 add one below</span>';
    const more=vals.length>cap?'<div class="tagmore">+'+(vals.length-cap)+' more</div>':'';
    const del=locked?'':'<button class="delcol" data-delcol="'+i+'" title="Delete this column" aria-label="Delete column '+esc(c.name)+'">\u00d7</button>';
    return '<div class="tagcard"><div class="tagcard-h"><span class="tagcard-name">'+esc(c.name)+'</span><span class="tagcard-ct">'+vals.length+' tag'+(vals.length===1?'':'s')+'</span>'+del+'</div><div class="tagchips">'+chips+'</div>'+more+'<div class="tagadd"><input class="tagaddinput" data-col="'+esc(c.name)+'" placeholder="Add a tag\u2026"/><button class="tagaddbtn" data-col="'+esc(c.name)+'">Add</button></div></div>';}).join('');
  box.innerHTML=cards+'<div class="tagcard addcard"><button id="addColBtn">+ Add a new column</button></div>';
  const ab=$('addColBtn');if(ab)ab.onclick=addColumn;
  const doAdd=(col,inp)=>{const val=addKnownTag(col,inp?inp.value:'');if(val){renderCols();renderHead();renderBody();if(typeof swipeOn!=='undefined'&&swipeOn)renderObj();scheduleSave();flash('Added \u201c'+val+'\u201d to '+col);const ni=[].slice.call(box.querySelectorAll('.tagaddinput')).filter(function(x){return x.dataset.col===col;})[0];if(ni)ni.focus();}};
  box.querySelectorAll('.tagaddbtn').forEach(b=>b.onclick=()=>{const card=b.closest('.tagcard');doAdd(b.dataset.col,card?card.querySelector('.tagaddinput'):null);});
  box.querySelectorAll('.tagaddinput').forEach(inp=>inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();doAdd(inp.dataset.col,inp);}});
  box.querySelectorAll('.tagchip .x').forEach(b=>b.onclick=()=>{const col=b.dataset.col,vi=+b.dataset.vi;if(m.known[col]){m.known[col].splice(vi,1);forceBackup=true;renderCols();renderHead();renderBody();if(typeof swipeOn!=='undefined'&&swipeOn)renderObj();scheduleSave();flash('Removed tag');}});
  box.querySelectorAll('[data-delcol]').forEach(b=>b.onclick=()=>{if(structureLocked()){flash('Turn on \u201cAllow editing columns\u201d first');return;}const i=+b.dataset.delcol;const nm=m.columns[i].name;if(nm===UNREC||nm===NOTES){flash('Keep that column');return;}if(!confirm('Delete the \u201c'+nm+'\u201d column? It is removed from this category\u2019s grid and cards.'))return;m.columns.splice(i,1);renderCols();renderHead();renderBody();});}

$('vocab').oninput=e=>{C().vocab=e.target.value;scheduleSave();};
function renderLearned(){}
function renderHead(){const m=M();$('head').innerHTML='<th class="num">#</th>'+visibleCols(m).map(c=>`<th class="${c.name===UNREC?'unrec':(c.name===NOTES?'notes':'')}">${esc(c.name)}</th>`).join('')+'<th></th>';}
let needsOnly=false;
let skipCursorScroll=false;
let odkFilter='all';
function odkColName(m){return (m&&m.obj&&m.obj.odk)||'';}
function odkOf(m,p){const c=odkColName(m);if(!c)return '';const v=String((p&&p[c])||'').trim().toUpperCase();if(!v)return '';if(v[0]==='O')return 'O';if(v[0]==='D')return 'D';if(v[0]==='K'||v[0]==='P'||v[0]==='S')return 'K';return '';}
function odkMatch(m,p){if(odkFilter==='all')return true;return odkOf(m,p)===odkFilter;}
function odkStep(g,m,from,dir){const n=g.plays.length;for(let i=from+dir;i>=0&&i<n;i+=dir){if(odkMatch(m,g.plays[i]))return i;}return -1;}
function odkFirst(g,m){const n=g.plays.length;for(let i=0;i<n;i++){if(odkMatch(m,g.plays[i]))return i;}return -1;}
function renderGridTools(){const el=$('odkBar');if(!el)return;const g=G(),m=M();if(!g||!g.plays.length){el.innerHTML='';return;}
  const c=odkColName(m);if(!c){el.innerHTML='';return;}
  const counts={O:0,D:0,K:0};let any=false;g.plays.forEach(p=>{const k=odkOf(m,p);if(k){counts[k]++;any=true;}});
  if(!any){el.innerHTML='';return;}
  const btn=(key,lab,n)=>`<button class="gtbtn${odkFilter===key?' act':''}" data-odk="${key}"${(key!=='all'&&!n)?' disabled':''}>${lab}${key!=='all'?' \u00b7 '+n:''}</button>`;
  el.innerHTML='<span class="gtlegend" style="margin-right:8px">Chart only:</span>'+btn('all','All',g.plays.length)+btn('O','Offense',counts.O)+btn('D','Defense',counts.D)+btn('K','Kick',counts.K);
  el.querySelectorAll('[data-odk]').forEach(b=>b.onclick=()=>{odkFilter=b.dataset.odk;const g2=G(),m2=M();if(odkFilter!=='all'&&g2.plays[g2.cursor]&&!odkMatch(m2,g2.plays[g2.cursor])){const i=odkFirst(g2,m2);if(i>=0)g2.cursor=i;}renderGridTools();renderNav();renderObj();renderBody();updateWarn();});}
function cssId(s){return 'dl-'+String(s).replace(/[^a-zA-Z0-9_-]/g,'_');}
function renderBody(){const g=G(),m=M(),b=$('body'),cols=visibleCols(m);renderGridTools();const data=g.plays.map((row,ri)=>({row,ri})).filter(o=>odkMatch(m,o.row));b.innerHTML='';
  if(needsOnly&&!data.length){b.innerHTML='<tr><td class="num"></td><td colspan="'+(cols.length+1)+'" style="padding:14px;color:var(--muted)">Nothing needs review \u2014 every play is confirmed. \u2713</td></tr>';return;}
  data.forEach(({row,ri})=>{const tr=document.createElement('tr');const na=needsAttention(row,m);tr.className=(ri===g.cursor?'cursor ':'')+(row._flag?'flag ':'')+(na?'attn':'');let html=`<td class="num">${row._flag?'\u26a0':(na?'\u25cf':'')}${ri+1}</td>`;
    cols.forEach(c=>{const pc=provClass(row,c.name);const tip=pc==='conf-fuzzy'?' title="Sound-alike guess \u2014 click to confirm or fix"':pc==='conf-cloud'?' title="AI guess \u2014 click to confirm or fix"':'';const _lst=(isSubjCol(m,c.name)&&(m.known[c.name]||[]).length)?' list="'+cssId(c.name)+'"':'';html+=`<td class="${c.name===UNREC?'unrec':''} ${pc}"><input value="${esc(row[c.name]??'')}" data-ri="${ri}" data-c="${esc(c.name)}"${tip}${_lst}/></td>`;});
    html+=`<td class="rowact">${na?`<button class="ok2" data-ok="${ri}" title="Mark this play reviewed">\u2713</button>`:''}<button class="del" data-del="${ri}" title="Delete this play" aria-label="Delete play ${ri+1}">\u00d7</button></td>`;tr.innerHTML=html;b.appendChild(tr);});
  let _dls='';cols.forEach(c=>{if(isSubjCol(m,c.name)&&(m.known[c.name]||[]).length){_dls+='<datalist id="'+cssId(c.name)+'">'+(m.known[c.name]||[]).slice(0,200).map(v=>'<option value="'+esc(v)+'"></option>').join('')+'</datalist>';}});let _dlb=$('gridDL');if(!_dlb){_dlb=document.createElement('div');_dlb.id='gridDL';_dlb.style.display='none';($('gridTag')||b).appendChild(_dlb);}_dlb.innerHTML=_dls;
  b.querySelectorAll('input').forEach(inp=>{inp.oninput=e=>{const ri=+e.target.dataset.ri,col=e.target.dataset.c;const p=g.plays[ri];p[col]=e.target.value;if(p._prov&&p._prov[col])p._prov[col]='manual';const td=e.target.closest('td');if(td)td.classList.remove('conf-fuzzy','conf-cloud');if(ri===g.cursor)renderObj();scheduleSave();};inp.onfocus=e=>{const ri=+e.target.dataset.ri;if(ri!==g.cursor){g.cursor=ri;renderNav();renderObj();updateWarn();renderBody();}};});
  b.querySelectorAll('[data-ok]').forEach(btn=>btn.onclick=()=>{const i=+btn.dataset.ok;pushUndo();const p=g.plays[i];confirmRow(p);if(p._flag&&!(String(p[UNREC]||'').trim()))p._flag=false;renderBody();renderGridTools();updateWarn();scheduleSave();});
  b.querySelectorAll('.del').forEach(btn=>btn.onclick=()=>{const i=+btn.dataset.del;pushUndo();g.plays.splice(i,1);if(g.cursor>=g.plays.length)g.cursor=Math.max(0,g.plays.length-1);renderBody();renderNav();renderObj();renderTabs();renderGames();updateWarn();});
  const cr=b.querySelector('tr.cursor');if(cr){if(skipCursorScroll)skipCursorScroll=false;else cr.scrollIntoView({block:'nearest'});}updateDriveBars();}
function updateDriveBars(){const el=$('driveFieldMain');if(!el)return;const g=G(),m=M();const lab=$('driveLabelMain');
  const n=(g&&g.plays.length)||0;const done=n?g.plays.filter(p=>isPlayTagged(m,p)).length:0;const pct=n?Math.round(100*done/n):0;
  const f=el.querySelector('.df-fill'),ball=el.querySelector('.df-ball');
  if(f)f.style.width=pct+'%';if(ball)ball.style.left=pct+'%';
  if(lab)lab.textContent=n?(pct===100?('Drive complete — all '+n+' plays tagged'):(done+' of '+n+' plays tagged')):'';}

/* warning */
function updateWarn(){const g=G(),p=g&&g.plays[g.cursor];const u=p&&p[UNREC]&&String(p[UNREC]).trim();
  if(u){$('warnMsg').innerHTML='<b>Some tags weren\u2019t sorted</b> on this play and were put in UNRECOGNIZED: \u201c'+esc(u)+'\u201d. Fix them or continue.';$('warn').style.display='flex';}
  else $('warn').style.display='none';const _qsw=$('statsWrap');if(_qsw&&_qsw.open)renderQuickStats();}
$('warnOk').onclick=()=>{const g=G();const i=odkStep(g,M(),g.cursor,1);if(i>=0){g.cursor=i;renderNav();renderObj();renderBody();}updateWarn();$('utter').focus();};

/* AI assist: key + headers (key stays on this device; never synced) */
const AIKEY_LS='snapcount_ai_v1';
function aiKey(){try{return (localStorage.getItem(AIKEY_LS)||'').trim();}catch(e){return '';}}
function setAiKey(v){try{v&&v.trim()?localStorage.setItem(AIKEY_LS,v.trim()):localStorage.removeItem(AIKEY_LS);}catch(e){}}
function aiHeaders(){const h={"Content-Type":"application/json"};const k=aiKey();if(k){h["x-api-key"]=k;h["anthropic-version"]="2023-06-01";h["anthropic-dangerous-direct-browser-access"]="true";}return h;}

/* AI booster */
async function parsePlay(text,signal){const g=G(),m=M(),me=META[active],play=g.plays[g.cursor]||{};
  const empties=m.columns.filter(c=>c.name!==UNREC&&c.name!==NOTES&&!(play[c.name]&&String(play[c.name]).trim()));const schema=empties.map(c=>`- "${c.name}": ${c.hint||'free text'}`).join('\n');
  const ks=m.columns.map(c=>{if(c.name===UNREC)return'';const v=m.known[c.name];if(!v||!v.length||m.numeric[c.name]||v.length>80)return'';return `- ${c.name}: ${v.slice(0,25).join(', ')}`;}).filter(Boolean).join('\n');
  const system=`Convert a coach's spoken scheme into JSON for ONE play. JSON only. Mode "${me.pre}: ${me.label}". Fill ONLY these empty columns (keys EXACT):\n${schema||'(none)'}\nRules: hash left->L middle->M right->R; rt=right lt=left; number words=digits; map formation/front/coverage/concept to this category's stored value. Treat the input as a loose list of independent tags, NOT a sentence or narrative. For any subjective column, ONLY output a value that appears in this category's Known values list below; if nothing matches, leave it blank. Never invent values.\nTerms:\n${C().vocab}\n${ks?'Known values:\n'+ks:''}`;
  const res=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",signal,headers:aiHeaders(),body:JSON.stringify({model:"claude-sonnet-4-6",max_tokens:1000,system,messages:[{role:"user",content:`Spoken: "${text}"\nJSON for empty columns.`}]})});
  if(!res.ok)throw new Error("API");const data=await res.json();let out=(data.content||[]).map(x=>x.type==="text"?x.text:"").join("").trim().replace(/```json|```/g,"").trim();const mt=out.match(/\{[\s\S]*\}/);return JSON.parse(mt?mt[0]:out);}

/* AI assistant: one call decides tag vs command, fills columns, maps commands */
async function aiRoute(text,signal){const g=G(),m=M(),me=META[active],play=g.plays[g.cursor]||{};
  const empties=m.columns.filter(c=>c.name!==UNREC&&c.name!==NOTES&&!(play[c.name]&&String(play[c.name]).trim()));
  const schema=empties.map(c=>'- "'+c.name+'": '+(c.hint||'free text')).join('\n');
  const ks=m.columns.map(c=>{if(c.name===UNREC)return'';const v=m.known[c.name];if(!v||!v.length||m.numeric[c.name]||v.length>80)return'';return '- '+c.name+': '+v.slice(0,25).join(', ');}).filter(Boolean).join('\n');
  const cols=m.columns.filter(c=>c.name!==UNREC).map(c=>c.name).join(', ');
  const system='You are the brain of a football film-tagging app. A coach just said ONE utterance. Reply ONLY JSON, no prose:\n{"intent":"tag"|"command","fills":{},"command":{"action":"","column":"","value":"","term":"","n":0}}\nINTENT "tag" (the default): the utterance describes the play being tagged. Put values in "fills" using ONLY these empty columns (keys EXACT):\n'+(schema||'(none)')+'\nRules: hash left->L middle->M right->R; rt=right lt=left; number words=digits; ignore filler words (uh, um, like, about). CORRECTIONS: coaches fix themselves mid-sentence. In patterns like \'not X, Y\', \'X \u2014 no wait, Y\', \'X, I mean Y\', \'actually Y\', \'make that Y\': X is WRONG and Y replaces it. Use only Y; NEVER put X (or the words not/actually/I mean) into fills. Input is a loose list of tags, not a sentence. For subjective columns output ONLY a value from Known values below; otherwise leave it blank. Never invent values.\nINTENT "command": the coach is telling the APP to do something. Actions: add_term (term,column) e.g. "add cover six to coverages"; set_value (column,value) e.g. "change the coverage to cover 2"; clear_value (column); goto_play (n); next_play; prev_play; next_flagged; delete_play (n, or 0 for the current play); undo. Column names available: '+cols+'. Map spoken column words to the closest real column name. If genuinely unsure, choose intent "tag".\nTerms:\n'+C().vocab+'\n'+(ks?'Known values:\n'+ks:'');
  const res=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",signal,headers:aiHeaders(),body:JSON.stringify({model:"claude-sonnet-4-6",max_tokens:1000,system,messages:[{role:"user",content:'Utterance: "'+text+'"'}]})});
  if(!res.ok)throw new Error("API");const data=await res.json();let out=(data.content||[]).map(x=>x.type==="text"?x.text:"").join("").trim().replace(/```json|```/g,"").trim();const mt2=out.match(/\{[\s\S]*\}/);const j=JSON.parse(mt2?mt2[0]:out);
  return {intent:j.intent==='command'?'command':'tag',fills:j.fills||{},command:j.command||null};}

/* one-button assistant: instant offline commands + executor */
let _lastDeleted=null;
function localCommand(txt){const t=String(txt).trim();let mm;
  if(/^(scratch that|clear play|undo( that)?|delete that)$/i.test(t))return {action:'undo'};
  if((mm=t.match(/^\s*(?:add|new|learn|teach)\s+(.+?)\s+(?:to|into)\s+(.+?)\s*$/i)))return {action:'add_term',term:mm[1],column:mm[2]};
  if((mm=t.match(/^\s*(?:go to|goto|jump to)\s+(?:play\s+)?(\d+)\s*$/i)))return {action:'goto_play',n:mm[1]};
  if(/^\s*next\s+play\s*$/i.test(t))return {action:'next_play'};
  if(/^\s*(?:previous|prev|back)(?:\s+play)?\s*$/i.test(t))return {action:'prev_play'};
  if(/^\s*next\s+flag(?:ged)?(?:\s+play)?\s*$/i.test(t))return {action:'next_flagged'};
  if((mm=t.match(/^\s*delete\s+play\s+(\d+)\s*$/i)))return {action:'delete_play',n:mm[1]};
  if(/^\s*delete\s+(?:this\s+)?play\s*$/i.test(t))return {action:'delete_play',n:0};
  if((mm=t.match(/^\s*(?:change|set)\s+(?:the\s+)?(.+?)\s+to\s+(.+?)\s*$/i)))return {action:'set_value',column:mm[1],value:mm[2]};
  if((mm=t.match(/^\s*clear\s+(?:the\s+)?(.+?)\s*$/i))&&!/\bplay\b/i.test(mm[1]))return {action:'clear_value',column:mm[1]};
  return null;}
function runAppCommand(cmd){const g=G(),m=M();if(!cmd||!cmd.action||!g)return false;const a=String(cmd.action);
  const go=i=>{if(i<0||i>=g.plays.length)return;g.cursor=i;renderNav();renderObj();renderBody();updateWarn();};
  if(a==='undo'){if(_lastDeleted){g.plays.splice(Math.min(_lastDeleted.i,g.plays.length),0,_lastDeleted.play);g.cursor=Math.min(_lastDeleted.i,g.plays.length-1);_lastDeleted=null;renderNav();renderObj();renderBody();updateWarn();scheduleSave();flash('Play restored');setStatus('Brought the deleted play back.');}else doUndo();return true;}
  if(a==='next_play'){$('next').click();return true;}
  if(a==='prev_play'){$('prev').click();return true;}
  if(a==='next_flagged'){$('nextFlag').click();return true;}
  if(a==='goto_play'){const n=parseInt(cmd.n,10);if(n>=1&&n<=g.plays.length){go(n-1);flash('Play '+n);setStatus('Jumped to play '+n+'.');}else setStatus('No play '+esc(String(cmd.n))+' \u2014 this game has '+g.plays.length+' plays.',true);return true;}
  if(a==='add_term'){addVocabTerm(cmd.term||cmd.value||'',cmd.column||'');return true;}
  if(a==='set_value'||a==='clear_value'){const col=resolveCol(m,cmd.column||'');if(!col){setStatus('Couldn\u2019t find a column called \u201c'+esc(cmd.column||'')+'\u201d \u2014 say the exact column name.',true);return true;}pushUndo();const p=g.plays[g.cursor];p[col]=a==='set_value'?String(cmd.value||''):'';if(!p._prov)p._prov={};if(a==='set_value')p._prov[col]='exact';renderBody();renderObj();scheduleSave();flash((a==='set_value'?'Set ':'Cleared ')+col);setStatus(a==='set_value'?('Set \u201c'+esc(col)+'\u201d to \u201c'+esc(String(cmd.value||''))+'\u201d on this play.'):('Cleared \u201c'+esc(col)+'\u201d on this play.'));return true;}
  if(a==='delete_play'){if(!g.plays.length)return true;const n=parseInt(cmd.n,10);const i=(n>=1&&n<=g.plays.length)?n-1:g.cursor;_lastDeleted={i:i,play:g.plays[i]};g.plays.splice(i,1);g.cursor=Math.min(g.cursor,Math.max(0,g.plays.length-1));renderNav();renderObj();renderBody();updateWarn();scheduleSave();flash('Play deleted');setStatus('Deleted play '+(i+1)+'. Say \u201cundo\u201d to bring it back.');return true;}
  return false;}

function resolveCol(m,spec){const s=canon(spec);if(!s)return '';const cols=(m.columns||[]).filter(c=>c.name!==UNREC);let c=cols.find(c=>canon(c.name)===s);if(c)return c.name;c=cols.find(c=>{const cn=canon(c.name);return cn.indexOf(s)>=0||s.indexOf(cn)>=0;});if(c)return c.name;const w0=s.split(' ')[0];c=cols.find(c=>canon(c.name).split(' ').indexOf(w0)>=0);if(c)return c.name;c=cols.find(c=>soundsLike(canon(c.name).replace(/\s+/g,''),s.replace(/\s+/g,'')));if(c)return c.name;return '';}
function addVocabTerm(term,colSpec){const m=M();if(!m||!m.uploaded){flash('Upload a season template first');return;}term=String(term).replace(/[^a-zA-Z0-9+\-/ ]/g,' ').replace(/\s+/g,' ').trim();const col=resolveCol(m,colSpec);if(!col){flash('No column matches that');setStatus('Couldn\u2019t find a column called \u201c'+esc(colSpec)+'\u201d \u2014 say the exact column name (e.g., coverage, formation, play type).',true);return;}if(!term){flash('Say: add [tag] to '+col);return;}const val=term.split(' ').map(x=>/^[0-9]/.test(x)?x:(x.charAt(0).toUpperCase()+x.slice(1))).join(' ');m.known[col]=m.known[col]||[];if(m.known[col].some(v=>canon(v)===canon(val))){flash('\u201c'+val+'\u201d already in '+col);return;}if(m.numeric[col]&&/[a-z]/i.test(val))m.numeric[col]=false;m.known[col].unshift(val);forceBackup=true;if(typeof renderLearned==='function')renderLearned();if(typeof renderObj==='function')renderObj();if(typeof renderBody==='function')renderBody();scheduleSave();flash('Added \u201c'+val+'\u201d to '+col);setStatus('Learned \u201c'+esc(val)+'\u201d in \u201c'+esc(col)+'\u201d \u2014 it\u2019s saved to your season template and voice will recognize it now.');}
function stripCorrections(txt,play,m){const negated=[];
  let t=' '+txt+' ';
  t=t.replace(/\b(uh+|um+|er+|hmm+)\b/gi,' ');
  const MARK=/\b(?:not|no wait|no no|i mean|actually|scratch that|correction|make (?:that|it)|change (?:that|it) to)\b/i;
  const segs=t.split(/,|;| and then /i).map(s=>s.trim()).filter(Boolean);
  const GLUE=/^(?:it\s+|it's\s+|its\s+|is\s+|was\s+|actually\s+|really\s+|the\s+|that\s+|this\s+)+/i;
  let work=segs,rounds=0;
  while(rounds++<3){const out2=[];let changed=false;
    for(let i=0;i<work.length;i++){let s=work[i];const mm=s.match(/^(.*?)\s*\b(not|no wait|no no|no|i mean|actually|scratch that|correction|make that|make it|change that to|change it to)\b\s*(.*)$/i);
      if(!mm){out2.push(s);continue;}
      changed=true;const before=mm[1].trim();let after=mm[3].trim().replace(GLUE,'').trim();const mk=mm[2].toLowerCase();
      if(mk==='not'){ /* "not X" => X is wrong; keep what came before */
        if(after)negated.push(after);
        if(before)out2.push(before);
      }else if(before){ /* "X, i mean Y" => X wrong, Y right */
        negated.push(before);if(after)out2.push(after);
      }else if(after){ /* segment starts with marker: correcting the previous thing */
        if(out2.length)negated.push(out2.pop()); /* prior kept value was wrong */
        out2.push(after); /* even if it re-states a negated value: clear + retag = correct final state */
      }else{ /* bare "no wait"/"scratch that": cancel the pending correction */
        if(negated.length)negated.pop();else if(out2.length)out2.pop();
      }}
    work=out2;if(!changed)break;}
  const out=work;
  if(negated.length&&play&&m){for(const nv of negated){const cn=canon(nv);if(!cn)continue;let hit=null;
    for(const c of m.columns){if(c.name===UNREC)continue;const cur=play[c.name];if(!cur)continue;if(canon(String(cur))===cn){hit=c.name;break;}}
    if(!hit)for(const c of m.columns){if(c.name===UNREC)continue;const cur=play[c.name];if(!cur)continue;const cc=canon(String(cur));
      if(cn.length>=3&&cc.length>=3&&(cc.includes(cn)||cn.includes(cc))){hit=c.name;break;}}
    if(!hit&&typeof soundsLike==='function')for(const c of m.columns){if(c.name===UNREC)continue;const cur=play[c.name];if(!cur)continue;const cc=canon(String(cur));
      if(cn.length>=4&&cc.length>=4&&soundsLike(cc,cn)){hit=c.name;break;}}
    if(hit){play[hit]='';if(play._prov)delete play._prov[hit];}}}
  return {text:out.join(', ').replace(/\s{2,}/g,' ').trim(),negated};}
async function logCurrent(){const g=G();const _u=activeUtterEl();let txt=_u.value.trim();if(!txt||parsing||!g||!g.plays.length)return;const _lc=localCommand(txt);if(_lc){_u.value='';if($('swUtter'))$('swUtter').value='';clearVoiceUI();runAppCommand(_lc);return;}
  parsing=true;$('logbtn').disabled=true;$('logbtn').textContent='\u2026';setStatus('Reading play '+(g.cursor+1)+'\u2026');const m=M(),play=g.plays[g.cursor];pushUndo();
  const _corr=stripCorrections(txt,play,m);txt=_corr.text;if(!txt){parsing=false;$('logbtn').disabled=false;$('logbtn').textContent='\u23CE';_u.value='';if($('swUtter'))$('swUtter').value='';clearVoiceUI();renderBody();renderObj();scheduleSave();setStatus(_corr.negated.length?('Corrected \u2014 removed '+_corr.negated.map(x=>'\u201c'+esc(x)+'\u201d').join(', ')+'.'):'Okay \u2014 left it as it was.');return;}
  let noteText='';const _ns=txt.match(/\b(note that|notes|note)\b[:\s]*/i);if(_ns){noteText=txt.slice(_ns.index+_ns[0].length).trim();txt=txt.slice(0,_ns.index).trim();}
  if(noteText)play[NOTES]=(play[NOTES]?play[NOTES]+'; ':'')+noteText;
  const fill=(obj,prov)=>{let n=0;if(!play._prov)play._prov={};m.columns.forEach(c=>{if(c.name===UNREC||c.name===NOTES)return;const has=play[c.name]&&String(play[c.name]).trim();if(!has&&obj&&obj[c.name]!=null&&obj[c.name]!==''){play[c.name]=String(obj[c.name]);play._prov[c.name]=(prov&&prov[c.name])||'exact';n++;}});return n;};
  const lp=localParse(txt,m,g,C().vocab);let filled=fill(lp.out,lp.prov);let leftover=lp.leftover;
  renderBody();renderObj();
  try{if(curSettings().cloudBooster!==false&&curSettings().datasetOnly!==true&&m.columns.some(c=>c.name!==UNREC&&!(play[c.name]&&String(play[c.name]).trim()))){const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),7000);const routed=await aiRoute(txt,ctl.signal);clearTimeout(to);
    if(routed.intent==='command'&&routed.command&&curSettings().aiAssist!==false){doUndo();$('utter').value='';if($('swUtter'))$('swUtter').value='';clearVoiceUI();parsing=false;$('logbtn').disabled=false;$('logbtn').textContent='⏎';runAppCommand(routed.command);scheduleSave();return;}
    const parsed=routed.fills||{};
    if(!play._prov)play._prov={};m.columns.forEach(c=>{if(c.name===UNREC)return;const has=play[c.name]&&String(play[c.name]).trim();if(!has&&parsed[c.name]){play[c.name]=String(parsed[c.name]);play._prov[c.name]='cloud';filled++;const cv=canon(parsed[c.name]);if(cv)leftover=(' '+leftover+' ').split(/\s+/).filter(t=>t&&cv.indexOf(t)<0).join(' ').trim();}});}}catch(e){}
  $('utter').value='';if($('swUtter'))$('swUtter').value='';clearVoiceUI();
  leftover=leftover.trim();
  if(leftover){play[UNREC]=(play[UNREC]?play[UNREC]+'; ':'')+leftover;play._flag=true;
    setStatus('');renderBody();renderNav();renderObj();updateWarn();}
  else{play._flag=false;
    if(filled>0){const swHold=(typeof swipeOn!=='undefined'&&swipeOn)&&curSettings().swipeAutoAdvance===false;
      if(swHold){setStatus('Got '+filled+(filled===1?' value':' values')+' \u2014 tap Next when you\u2019re ready.');}
      else{const _ni=curStep(g,M(),g.cursor,1);if(_ni>=0){autoNextDD(g.cursor);g.cursor=_ni;applyCarry(g.cursor);setStatus('Got '+filled+(filled===1?' value':' values')+' \u2014 on to play '+(g.cursor+1)+'.');}else {setStatus('Filled the last play. Review and export.');forceBackup=true;}}}
    else setStatus('Didn\u2019t catch a column value \u2014 try down &amp; distance, hash, formation, result, or gain.');
    renderBody();renderNav();renderObj();updateWarn();}
  parsing=false;$('logbtn').disabled=false;$('logbtn').textContent='⏎';if(filled>0){_bkCount++;if(_bkCount%15===0)forceBackup=true;}activeUtterEl().focus();scheduleSave();
  if(listening&&$('handsfree').checked&&!leftover)startMic();}
function ancestorsVisible(el){let n=el.parentElement;while(n&&n!==document.body){if(n.style&&n.style.display==='none')return false;n=n.parentElement;}return true;}
function clearGateStatus(id){const s=$(id);if(s){s.innerHTML='';s.style.display='none';s.className='hint statusmsg';}}
function setStatus(msg,err){document.querySelectorAll('.statusmsg').forEach(s=>{const hasDefault=s.hasAttribute('data-default');
  if(!msg){if(hasDefault){const d=s.getAttribute('data-default')||'';s.innerHTML=d;s.className='hint statusmsg';s.style.display=d?'':'none';}
    else{s.innerHTML='<b>Tip:</b> anything it can\u2019t match drops into the <b>UNRECOGNIZED</b> column and flags the play with a <b>!</b> so you can fix it before moving on.';s.className='hint statusmsg';}
    return;}
  if(!ancestorsVisible(s))return;
  s.innerHTML=msg;s.className='hint statusmsg'+(err?' err':'');s.style.display='';});}

/* film */
function restoreFilm(){}

/* speech */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let recog=null;
/* ===== auto-pause recording when nothing is happening =====================
   If a coach steps away or the film sits idle, recording would otherwise run
   the whole time and capture dead air. After IDLE_PAUSE_MS with no play
   movement, recording stops on its own; the next play movement starts it
   again. Change the threshold here — it is not repeated anywhere else. */
const IDLE_PAUSE_MS=12000;
/* "Activity" is a coach moving through plays, from any source: the Hudl
   remote, the on-screen next/prev/log buttons, or the app's own keyboard
   equivalents. Talking is deliberately NOT activity — but see SPEECH_GRACE_MS,
   which stops a pause landing in the middle of a sentence. Reconnect and
   status traffic never reaches here, so waking up idle can't fake activity. */
const SPEECH_GRACE_MS=2000;
let _idleTimer=null,_idlePaused=false,_lastVoiceAt=0;
function idlePaused(){return _idlePaused;}
function clearIdleTimer(){if(_idleTimer){clearTimeout(_idleTimer);_idleTimer=null;}}
function armIdleTimer(ms){clearIdleTimer();if(!listening)return;_idleTimer=setTimeout(idlePauseNow,ms==null?IDLE_PAUSE_MS:ms);}
function idlePauseNow(){_idleTimer=null;if(!listening)return;
  /* Never cut someone off mid-sentence: if words are still arriving, wait
     for the thought to finish rather than committing half a call. */
  if(Date.now()-_lastVoiceAt<SPEECH_GRACE_MS){armIdleTimer(SPEECH_GRACE_MS);return;}
  /* Stop through the normal path so anything already said is committed
     exactly as if the coach had pressed next — starting the mic clears the
     buffer, so pausing any other way would throw their words away. */
  stopMic();_idlePaused=true;updateHudlBadge();}
/* Call on any real play movement. resumeIfPaused=false when the caller starts
   the mic itself (the remote and the Space toggle already do), so we never
   start it twice. */
function noteActivity(resumeIfPaused){
  const wasPaused=_idlePaused;_idlePaused=false;
  if(wasPaused&&resumeIfPaused!==false&&!listening){
    try{const g=G();if(navScreen==='work'&&micAvailable()&&g&&g.uploaded&&g.plays.length)startMic();}catch(e){}
  }
  armIdleTimer();
  if(wasPaused)updateHudlBadge();}
let voiceBuf='';function activeLiveEl(){return (swipeOn&&$('swLive'))?$('swLive'):$('talkLive');}function clearVoiceUI(){voiceBuf='';const a=$('talkLive');if(a)a.textContent='';const b=$('swLive');if(b)b.textContent='';}
const CapSR=(window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.SpeechRecognition)||null;
function micAvailable(){return !!(SR||CapSR);}
let finishTimer=null;
function finishVoice(){if(parsing){setTimeout(finishVoice,500);return;}const t=voiceBuf.trim();if(!t)return;voiceBuf='';const _lv=activeLiveEl();if(_lv)_lv.textContent='';activeUtterEl().value=t;logCurrent();}
if(SR){recog=new SR();recog.lang='en-US';recog.interimResults=true;recog.continuous=false;recog.onresult=e=>{let t='';for(let i=0;i<e.results.length;i++)t+=e.results[i][0].transcript;voiceBuf=t.trim();_lastVoiceAt=Date.now();const _lv=activeLiveEl();if(_lv)_lv.textContent=voiceBuf;};
  recog.onstart=()=>{clearMicWait();setMic(true);};
  recog.onend=()=>{clearMicWait();setMic(false);if(finishTimer){clearTimeout(finishTimer);finishTimer=null;}finishVoice();};
  recog.onerror=ev=>{clearMicWait();setMic(false);
    if(ev.error==='not-allowed'||ev.error==='service-not-allowed')
      setStatus('Snap Count needs your microphone. Click the microphone icon in your browser\u2019s address bar and choose <b>Allow</b>, then try again.',true);};}
function setMic(on){listening=on;
  /* The idle countdown lives exactly as long as the mic does. */
  if(on){_idlePaused=false;armIdleTimer();}else{clearIdleTimer();}
  $('talk').classList.toggle('live',on);$('talk').classList.toggle('novoice',!on&&!micAvailable());$('talktext').textContent=on?'Listening\u2026 tap to stop':(micAvailable()?'Start talking':'Tap here to type instead');const sr=$('swRec');if(sr){sr.classList.toggle('live',on);sr.classList.toggle('novoice',!on&&!micAvailable());const l=sr.querySelector('.swreclbl');if(l)l.textContent=on?'Listening\u2026':(micAvailable()?'Talk':'Type instead');}}
if(!micAvailable())setMic(false);
/* Chrome does not hand over the microphone the instant it is asked for: on the
   first use it shows a permission prompt and waits for the coach. Until this
   was added, the app flipped straight to "Listening..." while that prompt was
   still sitting there unanswered — so a coach would call a whole play into a
   microphone that was never running, and (once auto-pause existed) watch it
   "pause" a recording that had never started. Nothing is claimed now until the
   browser confirms the microphone is actually live. */
let micStarting=false,_micWaitTimer=null;
function micActive(){return listening||micStarting;}
function setMicLabel(main,swipe){
  const t=$('talktext');if(t)t.textContent=main;
  const sr=$('swRec');if(sr){const l=sr.querySelector('.swreclbl');if(l)l.textContent=swipe;}}
function clearMicWait(){micStarting=false;if(_micWaitTimer){clearTimeout(_micWaitTimer);_micWaitTimer=null;}}

function _capBegin(){try{CapSR.removeAllListeners&&CapSR.removeAllListeners();}catch(e){}
  try{CapSR.addListener('partialResults',d=>{const t=(d&&d.matches&&d.matches[0])||'';if(t){voiceBuf=t;_lastVoiceAt=Date.now();const _lv=activeLiveEl();if(_lv)_lv.textContent=t;}});}catch(e){}
  CapSR.start({language:'en-US',maxResults:1,partialResults:true,popup:false}).then(r=>{const t=(r&&r.matches&&r.matches[0])||'';if(t)voiceBuf=t;if(listening)setMic(false);if(finishTimer){clearTimeout(finishTimer);finishTimer=null;}finishVoice();}).catch(()=>{setMic(false);});}
function startMic(){
  if(CapSR){clearVoiceUI();activeUtterEl().value='';setMic(true);
    if(CapSR.requestPermissions)CapSR.requestPermissions().then(_capBegin).catch(()=>{setMic(false);setStatus('Snap Count needs microphone &amp; speech permission \u2014 allow it in Settings.',true);});
    else _capBegin();
    return;}
  if(!recog){setStatus('No on-page mic here. Use OS dictation: click the box, then <b>Win + H</b> / <b>double-tap Fn</b>.',true);activeUtterEl().focus();return;}
  if(micActive())return; /* already running, or already waiting on the prompt */
  try{clearVoiceUI();activeUtterEl().value='';
    micStarting=true;setMicLabel('Getting the microphone\u2026','Getting mic\u2026');
    /* If the browser is still waiting on the coach, say what to click. */
    if(_micWaitTimer)clearTimeout(_micWaitTimer);
    _micWaitTimer=setTimeout(()=>{if(micStarting)setMicLabel('Click \u201cAllow\u201d at the top of your browser','Allow the mic');},1200);
    recog.start();
  }catch(e){clearMicWait();setMic(false);}}
function stopMic(){clearMicWait();if(CapSR){setMic(false);try{CapSR.stop();}catch(e){}if(finishTimer)clearTimeout(finishTimer);finishTimer=setTimeout(()=>{finishTimer=null;finishVoice();},450);return;}if(recog){try{recog.stop();}catch(e){}}setMic(false);if(finishTimer)clearTimeout(finishTimer);finishTimer=setTimeout(()=>{finishTimer=null;finishVoice();},450);}
$('talk').onclick=()=>{noteActivity(false);micActive()?stopMic():startMic();};
$('logbtn').onclick=()=>{noteActivity();logCurrent();};$('hudlHelpOpen').onclick=e=>{e.preventDefault();$('hudlHelp').style.display='block';};$('hudlHelpClose').onclick=()=>{$('hudlHelp').style.display='none';};const _swp=$('statsWrap');if(_swp)_swp.addEventListener('toggle',()=>{if(_swp.open)renderQuickStats();});
$('utter').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();noteActivity();logCurrent();}});
document.addEventListener('keydown',e=>{const a=document.activeElement;if(!G()||!G().uploaded)return;const typing=a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA');if(e.code==='Space'&&!typing){e.preventDefault();noteActivity(false);micActive()?stopMic():startMic();}else if(e.key==='ArrowDown'&&!typing){e.preventDefault();noteActivity();$('next').click();}else if(e.key==='ArrowUp'&&!typing){e.preventDefault();noteActivity();$('prev').click();}});
function matrix(){const g=G(),m=M();const cols=m.columns.filter(c=>c.name!==UNREC);return{head:cols.map(c=>c.name),body:g.plays.map(r=>cols.map(c=>r[c.name]??''))};}
function safe(s){return String(s).replace(/[^a-z0-9]+/gi,'_').toLowerCase();}
$('csv').onclick=async()=>{const g=G();if(!g||!g.plays.length){flash('Nothing to export');return;}if(curSettings().confirmExport&&!confirm('Export Wk'+g.week+' '+g.name+' to CSV?'))return;const {head,body}=matrix();const q=v=>/[",\n]/.test(v)?'"'+String(v).replace(/"/g,'""')+'"':v;const csv=[head.map(q).join(','),...body.map(r=>r.map(q).join(','))].join('\n');const fname=`hudl_${active}_wk${g.week}_${safe(g.name)}.csv`;if(DESKTOP&&window.snapcount.exportCsv){const pth=await window.snapcount.exportCsv(fname,csv);if(pth)flash('Saved CSV to disk');return;}const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download=fname;a.click();URL.revokeObjectURL(url);flash('CSV downloaded');};
$('tsv').onclick=async()=>{const g=G();if(!g||!g.plays.length){flash('Nothing to copy');return;}const {head,body}=matrix();const tsv=[head.join('\t'),...body.map(r=>r.join('\t'))].join('\n');try{await navigator.clipboard.writeText(tsv);flash('Copied \u2014 paste into Excel or Hudl');}catch(e){flash('Copy blocked \u2014 use Download CSV');}};
function flash(msg){const t=$('toast');if(!t)return;t.textContent=msg;setTimeout(()=>{if(t.textContent===msg)t.textContent='';},2600);}

/* ---- persistence: desktop disk (Electron) or browser (localStorage + file) ---- */
const DESKTOP=!!(window.snapcount&&window.snapcount.save);
const LSKEY='snapcount_v1';let saveTimer=null,fsHandle=null;
/* ---- v11: IndexedDB durable store (browser) with localStorage fallback ---- */
const IDB_DB='snapcount',IDB_STORE='kv';let _idbP=null;
function idbReady(){if(_idbP)return _idbP;if(typeof indexedDB==='undefined'){_idbP=Promise.resolve(null);return _idbP;}_idbP=new Promise(res=>{try{const rq=indexedDB.open(IDB_DB,1);rq.onupgradeneeded=()=>{try{rq.result.createObjectStore(IDB_STORE);}catch(e){}};rq.onsuccess=()=>res(rq.result);rq.onerror=()=>res(null);rq.onblocked=()=>res(null);}catch(e){res(null);}});return _idbP;}
function idbGet(k){return idbReady().then(db=>{if(!db)return null;return new Promise(res=>{try{const rq=db.transaction(IDB_STORE,'readonly').objectStore(IDB_STORE).get(k);rq.onsuccess=()=>res(rq.result==null?null:rq.result);rq.onerror=()=>res(null);}catch(e){res(null);}});});}
function idbSet(k,v){return idbReady().then(db=>{if(!db)return false;return new Promise(res=>{try{const tx=db.transaction(IDB_STORE,'readwrite');tx.objectStore(IDB_STORE).put(v,k);tx.oncomplete=()=>res(true);tx.onerror=()=>res(false);tx.onabort=()=>res(false);}catch(e){res(false);}});});}
function setSaveStatus(t){const el=$('saveStatus');if(el)el.textContent=t;}
function serialize(){syncCoach();const cc=JSON.parse(JSON.stringify(coaches));Object.keys(cc).forEach(id=>{const PP=cc[id].P||{};Object.keys(PP).forEach(cat=>{(PP[cat].games||[]).forEach(g=>{if(g.film&&g.film.type==='local')g.film=null;});});});return JSON.stringify({v:2,activeCoach,coaches:cc});}
function applyState(o){if(!o)return;if(o.coaches&&Object.keys(o.coaches).length){coaches=o.coaches;Object.keys(coaches).forEach(id=>{const c=coaches[id];if(!c.P)c.P=freshP();if(!c.side)c.side='offense';if(!c.active)c.active='off_self';if(!c.lastSub)c.lastSub={offense:'off_self',defense:'def_self'};if(!c.name)c.name='Coach';if(typeof c.tutorialSeen==='undefined')c.tutorialSeen=false;if(!c.settings)c.settings=defaultSettings();else{const d=defaultSettings();for(const k in d)if(typeof c.settings[k]==='undefined')c.settings[k]=d[k];}});activeCoach=(o.activeCoach&&coaches[o.activeCoach])?o.activeCoach:Object.keys(coaches)[0];loadCoach(activeCoach);}else if(o.P){const id=newCoach('Coach 1');const c=coaches[id];c.P=o.P;c.side=o.side||'offense';c.active=o.active||'off_self';c.lastSub=o.lastSub||{offense:'off_self',defense:'def_self'};coaches={};coaches[id]=c;activeCoach=id;loadCoach(id);}}
async function doSave(){const data=serialize();
  if(acctOn()&&acctSignedIn()){
    /* Always keep a local copy too, so a server problem can never mean the
       coach loses the session they just tagged. */
    try{await idbSet(LSKEY,data);}catch(e){}
    const r=await acctSave(data);
    setSaveStatus(r.ok?'Saved \u2713':r.message);
    if(r.ok&&typeof syncOnSave==='function')syncOnSave();
    return;
  }
  try{if(DESKTOP)await window.snapcount.save(data);else{await idbSet(LSKEY,data);try{localStorage.setItem(LSKEY,data);}catch(e){}if(fsHandle){try{const wr=await fsHandle.createWritable();await wr.write(data);await wr.close();}catch(e){}}}setSaveStatus(DESKTOP?'Saved to disk \u2713':'Saved \u2713');if(typeof syncOnSave==='function')syncOnSave();if(changedSinceBackup&&(forceBackup||Date.now()-lastBackupAt>BACKUP_INTERVAL)){changedSinceBackup=false;forceBackup=false;makeBackup();}}catch(e){setSaveStatus('Save error');}}
function scheduleSave(){changedSinceBackup=true;setSaveStatus('Saving\u2026');clearTimeout(saveTimer);saveTimer=setTimeout(doSave,600);}
let lastBackupAt=0,changedSinceBackup=false,forceBackup=false;const BACKUP_INTERVAL=5*60*1000,RINGN=12,RINGKEY='snapcount_backups_v1';
async function makeBackup(){const data=serialize();try{
  if(DESKTOP){await window.snapcount.backup(data);}
  else{let ring=await idbGet(RINGKEY);if(!Array.isArray(ring)){try{ring=JSON.parse(localStorage.getItem(RINGKEY)||'[]');}catch(e){ring=[];}}if(!Array.isArray(ring))ring=[];ring.push({t:Date.now(),data});while(ring.length>RINGN)ring.shift();await idbSet(RINGKEY,ring);try{localStorage.setItem(RINGKEY,JSON.stringify(ring.slice(-3)));}catch(e){}}
  lastBackupAt=Date.now();const bs=$('backupStatus');if(bs)bs.textContent='\u00b7 backup '+new Date(lastBackupAt).toLocaleTimeString();
}catch(e){}}
async function listBackups(){if(DESKTOP){try{return await window.snapcount.listBackups();}catch(e){return [];}}let ring=await idbGet(RINGKEY);if(!Array.isArray(ring)){try{ring=JSON.parse(localStorage.getItem(RINGKEY)||'[]');}catch(e){ring=[];}}if(!Array.isArray(ring))ring=[];return ring.map((b,i)=>({name:String(i),time:b.t})).reverse();}
async function readBackup(id){if(DESKTOP){return await window.snapcount.readBackup(id);}let ring=await idbGet(RINGKEY);if(!Array.isArray(ring)){try{ring=JSON.parse(localStorage.getItem(RINGKEY)||'[]');}catch(e){ring=[];}}const b=ring[+id];return b?b.data:null;}
async function showBackups(){const panel=$('backupPanel');if(panel.style.display==='block'){panel.style.display='none';return;}
  const list=await listBackups();panel.innerHTML='';
  if(!list.length){panel.innerHTML='<div class="empty">No backups yet \u2014 they\u2019re made automatically as you tag, or click \u201cBack up now\u201d.</div>';}
  else list.slice(0,15).forEach(b=>{const row=document.createElement('div');row.className='brow';const lab=document.createElement('span');lab.textContent=new Date(b.time).toLocaleString();
    const btn=document.createElement('button');btn.textContent='Restore';
    btn.onclick=async()=>{if(!confirm('Restore this backup? Current data will be replaced (a fresh backup is taken first).'))return;await makeBackup();const raw=await readBackup(b.name);if(raw){applyState(JSON.parse(raw));refreshAll();panel.style.display='none';flash('Backup restored');}else flash('Could not read backup');};
    row.appendChild(lab);row.appendChild(btn);panel.appendChild(row);});
  panel.style.display='block';}

/* ===== accounts (hosted service only) =====================================
   Everything here stays completely dormant unless the app has been given a
   server to talk to. With no configuration — a downloaded copy, the browser
   extension, the desktop app — none of this runs and the app behaves exactly
   as it always has, saving locally. That is deliberate: adding accounts must
   not change anything for someone who is just using the tool.

   There is no SDK. The app is one file that also has to run as a browser
   extension page, where loading an outside script is forbidden, so this talks
   to the service over plain fetch — the same approach already used for team
   sync. */
const ACCT=(function(){try{const c=window.SNAPCOUNT_CONFIG;
  return (c&&c.url&&c.anonKey)?{url:String(c.url).replace(/\/+$/,''),key:c.anonKey}:null;}catch(e){return null;}})();
const SESSKEY='snapcount_session_v1';
let acctSession=null,acctOrg=null,acctBusy=false;
function acctOn(){return !!ACCT;}
function acctSignedIn(){return !!(acctSession&&acctSession.access_token);}
function acctCanWrite(){return !acctOn()||!!(acctOrg&&acctOrg.canWrite);}
function loadStoredSession(){try{const raw=localStorage.getItem(SESSKEY);acctSession=raw?JSON.parse(raw):null;}catch(e){acctSession=null;}}
function storeSession(s){acctSession=s;try{if(s)localStorage.setItem(SESSKEY,JSON.stringify(s));else localStorage.removeItem(SESSKEY);}catch(e){}}

/* Turns whatever went wrong into something a coach can act on. Server wording
   ("invalid_grant", "JWT expired") is never shown. */
function acctMessage(status,body){
  const raw=String((body&&(body.msg||body.message||body.error_description||body.error))||'');
  if(status===0)return 'Can’t reach Snap Count right now. Check your internet and try again.';
  if(/already registered/i.test(raw))return 'There’s already an account with that email. Try signing in instead.';
  if(/invalid login|invalid_grant/i.test(raw))return 'That email and password don’t match. Check them and try again.';
  if(/at least/i.test(raw))return 'Please choose a password with at least 8 characters.';
  if(/not allowed for this subscription|row-level security/i.test(raw))return 'Your subscription needs attention, so new changes aren’t being saved. Your existing work is safe.';
  if(status===401||/jwt|token/i.test(raw))return 'You’ve been signed out. Please sign in again.';
  return 'Something went wrong. Please try again.';
}

async function acctFetch(path,opts){
  const o=opts||{};const headers={'Content-Type':'application/json',apikey:ACCT.key};
  if(o.auth!==false&&acctSession&&acctSession.access_token)headers.Authorization='Bearer '+acctSession.access_token;
  let res;
  try{res=await fetch(ACCT.url+path,{method:o.method||'POST',headers,body:o.body?JSON.stringify(o.body):undefined});}
  catch(e){return {ok:false,status:0,body:null};}
  let body=null;try{body=await res.json();}catch(e){}
  return {ok:res.ok,status:res.status,body};
}

/* One retry after refreshing the session, so a coach mid-session is never
   dumped back to the sign-in screen just because a token aged out. */
async function acctRpc(fn,args){
  let r=await acctFetch('/rest/v1/rpc/'+fn,{body:args||{}});
  if(r.status===401&&acctSession&&acctSession.refresh_token){
    const ref=await acctFetch('/auth/v1/token?grant_type=refresh_token',{auth:false,body:{refresh_token:acctSession.refresh_token}});
    if(ref.ok&&ref.body&&ref.body.access_token){storeSession(ref.body);r=await acctFetch('/rest/v1/rpc/'+fn,{body:args||{}});}
  }
  return r;
}

async function acctSignUp(email,password,teamName,kind){
  const r=await acctFetch('/auth/v1/signup',{auth:false,body:{email,password}});
  if(!r.ok)return {ok:false,message:acctMessage(r.status,r.body)};
  storeSession(r.body);
  const org=await acctRpc('create_org_for_current_user',{p_name:teamName||'My Team',p_kind:kind||'solo'});
  if(!org.ok){storeSession(null);return {ok:false,message:acctMessage(org.status,org.body)};}
  return {ok:true};
}
async function acctSignIn(email,password){
  const r=await acctFetch('/auth/v1/token?grant_type=password',{auth:false,body:{email,password}});
  if(!r.ok)return {ok:false,message:acctMessage(r.status,r.body)};
  storeSession(r.body);return {ok:true};
}
async function acctSignOut(){
  try{await acctFetch('/auth/v1/logout',{});}catch(e){}
  storeSession(null);acctOrg=null;
  try{localStorage.removeItem(LSKEY);}catch(e){}
  location.reload();
}
async function acctResetPassword(email){
  await acctFetch('/auth/v1/recover',{auth:false,body:{email}});
  /* Always the same answer, so this can't be used to discover who has an
     account. */
  return {ok:true,message:'If there’s an account for that email, a reset link is on its way.'};
}

async function acctLoad(){
  const r=await acctRpc('sc_load');
  if(!r.ok)return {ok:false,message:acctMessage(r.status,r.body),status:r.status};
  const v=r.body||{};acctOrg=v.org||null;
  return {ok:true,data:v.data||null};
}
async function acctSave(data){
  const r=await acctRpc('sc_save',{p_data:JSON.parse(data)});
  if(!r.ok)return {ok:false,message:acctMessage(r.status,r.body)};
  return {ok:true};
}

let freshStart=false;async function bootLoad(){
  if(acctOn()&&acctSignedIn()){
    const r=await acctLoad();
    if(r.ok){if(r.data)applyState(typeof r.data==='string'?JSON.parse(r.data):r.data);else freshStart=true;return;}
    if(r.status===401){storeSession(null);return;}
    /* Reachable but unhappy: fall through to the local copy rather than
       showing an empty app, and say so instead of pretending. */
    setSaveStatus(r.message);
  }
  try{let raw=null;if(DESKTOP)raw=await window.snapcount.load();else{raw=await idbGet(LSKEY);if(!raw){try{raw=localStorage.getItem(LSKEY);}catch(e){}if(raw)idbSet(LSKEY,raw);}}if(raw)applyState(JSON.parse(raw));else freshStart=true;}catch(e){}}
async function saveToFile(){const data=serialize();if(window.showSaveFilePicker){try{fsHandle=await window.showSaveFilePicker({suggestedName:'snapcount-season.json',types:[{description:'SnapCount',accept:{'application/json':['.json']}}]});const wr=await fsHandle.createWritable();await wr.write(data);await wr.close();flash('Saved to file');setSaveStatus('Saved to file \u2713');return;}catch(e){if(e&&e.name==='AbortError')return;}}const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='snapcount-season.json';a.click();URL.revokeObjectURL(url);flash('Downloaded project file');}
async function loadFromFile(){if(window.showOpenFilePicker){try{const h=(await window.showOpenFilePicker({types:[{description:'SnapCount',accept:{'application/json':['.json']}}]}))[0];const f=await h.getFile();applyState(JSON.parse(await f.text()));fsHandle=h;refreshAll();flash('Project loaded');return;}catch(e){if(e&&e.name==='AbortError')return;}}$('projFile').click();}
$('projFile').onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{applyState(JSON.parse(r.result));refreshAll();flash('Project loaded');}catch(err){flash('Could not read project file');}};r.readAsText(f);e.target.value='';};
$('btnBackup').onclick=async()=>{await makeBackup();flash('Backup saved');};$('btnRestore').onclick=showBackups;$('btnSaveFile').onclick=saveToFile;$('btnLoadFile').onclick=loadFromFile;$('btnFolder').onclick=()=>{if(window.snapcount&&window.snapcount.reveal)window.snapcount.reveal();};
{const tq=$('themeQuick');if(tq)tq.onclick=toggleTheme;}
if(DESKTOP){$('btnFolder').style.display='';$('btnSaveFile').textContent='Download season backup';}
/* ---- per-coach export / import ---- */
function exportCoach(){syncCoach();const c=coaches[activeCoach];const cc=JSON.parse(JSON.stringify(c));Object.keys(cc.P||{}).forEach(cat=>{(cc.P[cat].games||[]).forEach(g=>{if(g.film&&g.film.type==='local')g.film=null;});});const data=JSON.stringify({v:2,coach:cc});const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='coach-'+String(c.name||'coach').replace(/[^a-z0-9]+/gi,'_').toLowerCase()+'.json';a.click();URL.revokeObjectURL(url);flash('Coach exported');}
function importCoachFile(){$('coachFile').click();}
const _cf=$('coachFile');if(_cf)_cf.onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const o=JSON.parse(r.result);const cc=o.coach||o;const id=newCoach(cc.name||'Imported Coach');const c=coaches[id];c.P=cc.P||freshP();c.side=cc.side||'offense';c.active=cc.active||'off_self';c.lastSub=cc.lastSub||{offense:'off_self',defense:'def_self'};if(cc.settings){const d=defaultSettings();c.settings=Object.assign(d,cc.settings);}c.tutorialSeen=true;loadCoach(id);applySettings();applyAccent();refreshAll();flash('Coach imported');}catch(err){flash('Could not read coach file');}};r.readAsText(f);e.target.value='';};
/* ---- coach switcher ---- */
function renderCoach(){const cn=$('coachName');if(cn&&coaches[activeCoach])cn.textContent=coaches[activeCoach].name;}
function buildCoachMenu(){const menu=$('coachMenu');if(!menu)return;menu.innerHTML='';
  Object.keys(coaches).forEach(id=>{const c=coaches[id];const row=document.createElement('div');row.className='crow'+(id===activeCoach?' on':'');
    const nm=document.createElement('span');nm.className='nm';nm.textContent=c.name;row.appendChild(nm);
    const ren=document.createElement('button');ren.className='mini';ren.textContent='rename';ren.onclick=ev=>{ev.stopPropagation();const nn=prompt('Rename coach',c.name);if(nn&&nn.trim()){c.name=nn.trim();renderCoach();buildCoachMenu();scheduleSave();}};row.appendChild(ren);
    const del=document.createElement('button');del.className='mini del';del.textContent='remove';del.onclick=ev=>{ev.stopPropagation();if(Object.keys(coaches).length<=1){alert('Keep at least one coach.');return;}if(confirm('Remove coach \u201c'+c.name+'\u201d and all of their data?')){delete coaches[id];if(activeCoach===id){activeCoach=Object.keys(coaches)[0];loadCoach(activeCoach);applyDefaultMode();}applySettings();applyAccent();buildCoachMenu();refreshAll();}};row.appendChild(del);
    row.onclick=()=>{loadCoach(id);applyDefaultMode();applySettings();applyAccent();$('coachMenu').style.display='none';refreshAll();};menu.appendChild(row);});
  const tools=document.createElement('div');tools.className='addrow';
  const exb=document.createElement('button');exb.textContent='Export coach';exb.onclick=()=>{$('coachMenu').style.display='none';exportCoach();};
  const imb=document.createElement('button');imb.textContent='Import';imb.style.background='transparent';imb.style.border='1px solid var(--line2)';imb.style.color='var(--muted)';imb.onclick=()=>{$('coachMenu').style.display='none';importCoachFile();};
  tools.appendChild(exb);tools.appendChild(imb);menu.appendChild(tools);
  const add=document.createElement('div');add.className='addrow';const inp=document.createElement('input');inp.placeholder='New coach name';const ab=document.createElement('button');ab.textContent='Add';
  ab.onclick=()=>{const v=(inp.value||'').trim()||('Coach '+(Object.keys(coaches).length+1));const id=newCoach(v);loadCoach(id);applySettings();applyAccent();$('coachMenu').style.display='none';refreshAll();};
  inp.addEventListener('keydown',e=>{if(e.key==='Enter')ab.click();});add.appendChild(inp);add.appendChild(ab);menu.appendChild(add);}
const _cb=$('coachBtn');if(_cb)_cb.onclick=()=>{const m=$('coachMenu');if(m.style.display==='block'){m.style.display='none';return;}buildCoachMenu();m.style.display='block';};
document.addEventListener('click',e=>{const box=$('coachMenu');if(box&&box.style.display==='block'&&!e.target.closest('.coachbox'))box.style.display='none';});
function renderStepper(){const el=$('stepper');if(!el)return;const up=M().uploaded;const g=G();const gd=g&&g.uploaded;
  el.innerHTML='<div class="stp '+(up?'done':'active')+'"><span class="dot">'+(up?'\u2713':'1')+'</span> Template <small>'+(up?'set':'upload season')+'</small></div><div class="stpline"></div><div class="stp '+(!up?'todo':(gd?'done':'active'))+'"><span class="dot">'+(gd?'\u2713':'2')+'</span> Game <small>'+(gd?'tagging':'upload game')+'</small></div>';}
function showWelcome(){const w=$('welcome');if(w)w.style.display='flex';}

/* ---- per-coach settings ---- */
function curSettings(){const c=coaches[activeCoach];if(!c)return defaultSettings();if(!c.settings)c.settings=defaultSettings();return c.settings;}
/* When Snap Count is opened from inside the browser extension, the remote is
   the whole reason it's being used there — so switch it on instead of hiding
   it behind a settings toggle a coach has no reason to know exists. Without
   this, everything can be installed correctly and pressing the remote still
   does nothing at all. An explicit turn-off is remembered and respected. */
function autoEnableRemote(){
  try{
    if(location.protocol!=='chrome-extension:')return false;
    const c=coaches[activeCoach];if(!c)return false;
    if(!c.settings)c.settings=defaultSettings();
    const s=c.settings;
    if(s.hudlSyncTouched===true||s.hudlSync===true)return false;
    s.hudlSync=true;return true;
  }catch(e){return false;}}
function applySettings(){if(autoEnableRemote()&&typeof scheduleSave==='function')scheduleSave();
  const s=curSettings();document.body.classList.toggle('contrast',!!s.contrast);document.body.classList.toggle('theme-day',s.theme==='day');const hf=$('handsfree');if(hf)hf.checked=!!s.handsfree;const tb=$('themeQuick');if(tb)tb.textContent=s.theme==='day'?'\u263e Night':'\u2600 Day';updateHudlBadge();}

/* ---- Hudl key-sync bridge: desktop app / browser extension post a message here ---- */
function hudlSyncEnabled(){try{return !!curSettings().hudlSync;}catch(e){return false;}}
let _hudlLastSignalAt=0,_hudlConnectedAt=0;
function updateHudlBadge(){const b=$('hudlSyncBadge');if(!b)return;
  if(!hudlSyncEnabled()){b.style.display='none';return;}
  const live=_hudlConnectedAt&&(Date.now()-_hudlConnectedAt<4000);
  b.style.display='inline-flex';b.className='hsyncbadge '+(live?'live':'waiting');
  if(_idlePaused){b.className='hsyncbadge waiting';b.innerHTML='<span class="hd"></span>Paused \u2014 no activity';return;}
  b.innerHTML='<span class="hd"></span>'+(live?'Remote connected':'Remote ready \u2014 press next play to start');}
setInterval(()=>{if(hudlSyncEnabled())updateHudlBadge();},2000);
function handleHudlNavSignal(){if(!hudlSyncEnabled())return;
  noteActivity(false);
  const now=Date.now();if(now-_hudlLastSignalAt<400)return;_hudlLastSignalAt=now;_hudlConnectedAt=now;updateHudlBadge();
  if(navScreen!=='work')return;
  const g=G();if(!g||!g.uploaded||!g.plays.length)return;
  if(!micAvailable())return;
  if(micActive()){stopMic();setTimeout(()=>{if(hudlSyncEnabled()&&!micActive())startMic();},700);}
  else{startMic();}}
window.addEventListener('message',e=>{const d=e&&e.data;if(d&&d.source==='snapcount-hudl-bridge'&&d.type==='navkey')handleHudlNavSignal(d.key);});
/* ---- outgoing status: answer "what is Snap Count doing right now?" so the
   browser extension can show a live status tag on the Hudl page itself —
   readable even when Hudl is fullscreen and nothing on this page is visible.
   Deliberately request/response with no timers and no cached copy: the answer
   is read off the live values at the moment it's asked, so a throttled
   background tab can never hand back a stale "still recording". ---- */
function snapcountStatusSnapshot(){
  let ready=false;try{const g=G();ready=!!(navScreen==='work'&&g&&g.uploaded&&g.plays.length);}catch(e){}
  let sync=false;try{sync=hudlSyncEnabled();}catch(e){}
  let mic=false;try{mic=micAvailable();}catch(e){}
  return {recording:(typeof listening!=='undefined'&&!!listening),paused:!!_idlePaused,syncEnabled:sync,ready:ready,micOk:mic};}
window.addEventListener('message',e=>{const d=e&&e.data;
  if(!d||d.source!=='snapcount-bridge'||d.type!=='state-request')return;
  try{window.postMessage({source:'snapcount-page',type:'state',reqId:d.reqId,state:snapcountStatusSnapshot()},'*');}catch(err){}});
function toggleTheme(){const s=curSettings();s.theme=(s.theme==='day')?'chalk':'day';applySettings();scheduleSave();}
function applyDefaultMode(){const s=curSettings();if(s.defaultMode==='off'){side='offense';active=lastSub.offense||'off_self';}else if(s.defaultMode==='def'){side='defense';active=lastSub.defense||'def_self';}}
function buildSettingsMenu(){const menu=$('settingsMenu');if(!menu||!coaches[activeCoach])return;const s=curSettings();
  menu.innerHTML=`<h4>Settings \u00b7 ${esc(coaches[activeCoach].name)}</h4>`+
   `<div class="setrow"><span class="lab">Open in mode<small>Which side loads first</small></span><select id="setMode"><option value="last">Last used</option><option value="off">Offense</option><option value="def">Defense</option></select></div>`+
   `<div class="setrow"><span class="lab">Hands-free mic<small>Auto-listen after each play</small></span><label class="switch"><input type="checkbox" id="setHF"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Auto next down &amp; distance<small>Set next play from the gain</small></span><label class="switch"><input type="checkbox" id="setDD"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Carry formation forward<small>Repeat last formation/personnel</small></span><label class="switch"><input type="checkbox" id="setCF"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Match dataset terms only<small>Listen for your tags, not full sentences</small></span><label class="switch"><input type="checkbox" id="setDO"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Sound-alike matching<small>Snap close words to your tags (Sing\u2192Scene)</small></span><label class="switch"><input type="checkbox" id="setSA"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Lock season structure<small>Protect columns &amp; learned tags from deletes</small></span><label class="switch"><input type="checkbox" id="setLK"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Start recording from my remote<small>Pressing next or previous play on your Hudl remote starts and stops recording for you</small></span><label class="switch"><input type="checkbox" id="setHS"><span class="sl"></span></label></div>`+
   `<details class="advset"><summary>Advanced (most coaches can skip this)</summary><div class="advnote">Voice tagging already works fully offline, right out of the box. These extra options are only for coaches who want to experiment with AI-assisted parsing.</div><div class="setrow"><span class="lab">Cloud parse booster<small>Off = fully offline parsing (default &amp; recommended)</small></span><label class="switch"><input type="checkbox" id="setCB"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">AI assistant<small>Understands commands: \u201cjump to play 12\u201d, \u201cchange\u2026 to\u2026\u201d</small></span><label class="switch"><input type="checkbox" id="setAI"><span class="sl"></span></label></div>`+
   `<div class="setrow" style="flex-direction:column;align-items:stretch"><span class="lab">Personal AI key (optional)<small>Only needed if you want to run the AI booster on your own account. Stays on this device \u2014 never synced or exported. Leave blank and everything still works.</small></span><input type="password" id="setKey" placeholder="sk-ant-\u2026" style="margin-top:7px;background:var(--ink);border:1px solid var(--line2);border-radius:7px;color:var(--chalk);font-family:var(--mono);font-size:12px;padding:8px;outline:none"></div></details>`+
   `<div class="setrow"><span class="lab">Confirm before export<small>Ask before downloading CSV</small></span><label class="switch"><input type="checkbox" id="setCE"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Daylight mode<small>Light theme for bright sun / projectors</small></span><label class="switch"><input type="checkbox" id="setTH"><span class="sl"></span></label></div>`+
   `<div class="setrow"><span class="lab">Sideline high-contrast<small>Brighter text for glare</small></span><label class="switch"><input type="checkbox" id="setHC"><span class="sl"></span></label></div>`+
   `<button class="replay" id="setReplay">\u21bb Replay tutorial</button>`;
  $('setMode').value=s.defaultMode||'last';$('setHF').checked=!!s.handsfree;$('setDD').checked=s.autoDD!==false;$('setCF').checked=!!s.carryForward;$('setCB').checked=s.cloudBooster!==false;if($('setAI'))$('setAI').checked=s.aiAssist!==false;$('setCE').checked=!!s.confirmExport;$('setHC').checked=!!s.contrast;$('setTH').checked=s.theme==='day';
  $('setDO').checked=s.datasetOnly!==false;$('setSA').checked=s.soundAlike!==false;$('setLK').checked=s.lockStructure!==false;$('setHS').checked=!!s.hudlSync;
  $('setHS').onchange=e=>{s.hudlSync=e.target.checked;s.hudlSyncTouched=true;applySettings();scheduleSave();};
  $('setMode').onchange=e=>{s.defaultMode=e.target.value;scheduleSave();};
  $('setDO').onchange=e=>{s.datasetOnly=e.target.checked;scheduleSave();};
  $('setSA').onchange=e=>{s.soundAlike=e.target.checked;scheduleSave();};
  $('setLK').onchange=e=>{s.lockStructure=e.target.checked;scheduleSave();if($('lockRow'))renderLockRow();if($('cols'))renderCols();if($('learned'))renderLearned();};
  $('setHF').onchange=e=>{s.handsfree=e.target.checked;applySettings();scheduleSave();};
  $('setDD').onchange=e=>{s.autoDD=e.target.checked;scheduleSave();};
  $('setCF').onchange=e=>{s.carryForward=e.target.checked;scheduleSave();};
  $('setCB').onchange=e=>{s.cloudBooster=e.target.checked;scheduleSave();};
  $('setAI').checked=s.aiAssist!==false;$('setAI').onchange=e=>{s.aiAssist=e.target.checked;scheduleSave();};
  $('setKey').value=aiKey();$('setKey').onchange=e=>{setAiKey(e.target.value);flash(e.target.value.trim()?'API key saved on this device':'API key removed');};
  $('setCE').onchange=e=>{s.confirmExport=e.target.checked;scheduleSave();};
  $('setHC').onchange=e=>{s.contrast=e.target.checked;applySettings();scheduleSave();};
  $('setTH').onchange=e=>{s.theme=e.target.checked?'day':'chalk';applySettings();scheduleSave();};
  $('setReplay').onclick=()=>{$('settingsMenu').style.display='none';startTour();};}
const _gb=$('gearBtn');if(_gb)_gb.onclick=()=>{const m=$('settingsMenu');const cm=$('coachMenu');if(cm)cm.style.display='none';if(m.style.display==='block'){m.style.display='none';return;}buildSettingsMenu();m.style.display='block';};
document.addEventListener('click',e=>{const box=$('settingsMenu');if(box&&box.style.display==='block'&&!e.target.closest('.coachbox'))box.style.display='none';});

/* ---- guided tour ---- */
const TOUR=[
  {sel:'#stepper',title:'Two-step flow',body:'Step 1: set the season template once. Step 2: add a game and tag it. This tracker shows where you are.'},
  {sel:'#mgate',title:'Step 1 \u2014 Template',body:'Upload one full-season Hudl export here. It builds your columns and learns every term for this bucket. You only do this once per bucket \u2014 games reuse it.'},
  {sel:'#games',title:'Step 2 \u2014 Games by week',body:'After the template is set, add games by week here. Each game inherits the template columns and learned terms \u2014 you just upload that week\u2019s export.'},
  {sel:'#viewswitch',title:'Three ways to see your plays',body:'Once a game is loaded: Swipe tags one play at a time (built for talking), Grid shows every play in a table, and Stats shows your tendencies at a glance.'},
  {sel:'.talkzone',title:'Tag by voice or text',body:'Tap the gold button and talk, or type the play the way you call it \u2014 \u201ctrips rt, inside zone, cover 3, gain of 6\u201d, in any order. Objective data is already filled from the export; you only add the scheme. Anything it can\u2019t match drops into UNRECOGNIZED and flags the play so you can fix it.'},
  {sel:'#csv',title:'Export back to Hudl',body:'When the game is tagged, download a CSV or copy for Excel, then re-import it into Hudl. That\u2019s the whole loop.'},
  {sel:'#coachBtn',title:'Coaches (optional)',body:'Coach profiles are optional. If you just want one profile for the whole team, you can do exactly that and never touch this. Or give each coach their own season, games, terms and settings \u2014 then switch, rename, add, or export them here.'},
  {sel:'#gearBtn',title:'Settings & replay',body:'Each profile has its own settings: default side, hands-free mic, cloud booster on/off, confirm-before-export, and a high-contrast mode for sideline glare. Replay this tour from here anytime.'}
];
let tourIdx=0,tourActive=false;
function isVisibleEl(el){if(!el)return false;if(el.offsetParent===null)return false;const r=el.getBoundingClientRect();return r.width>2&&r.height>2;}
function startTour(){const _gw2=$('gridWrap');if(_gw2)_gw2.open=true;tourIdx=0;tourActive=true;$('tourOverlay').style.display='block';showTourStep();window.addEventListener('resize',positionTour);window.addEventListener('scroll',positionTour,true);}
function endTour(done){tourActive=false;$('tourOverlay').style.display='none';window.removeEventListener('resize',positionTour);window.removeEventListener('scroll',positionTour,true);const _tc=coaches[activeCoach];if(_tc&&!_tc.tutorialSeen){_tc.tutorialSeen=true;scheduleSave();}}
function showTourStep(){const step=TOUR[tourIdx];$('tourTitle').textContent=step.title;$('tourBody').textContent=step.body;$('tourCount').textContent=(tourIdx+1)+' / '+TOUR.length;$('tourBack').style.visibility=tourIdx===0?'hidden':'visible';$('tourNext').textContent=tourIdx===TOUR.length-1?'Done':'Next';
  const el=document.querySelector(step.sel);if(isVisibleEl(el)){el.scrollIntoView({block:'center',behavior:'smooth'});setTimeout(positionTour,200);}else positionTour();}
function positionTour(){if(!tourActive)return;const step=TOUR[tourIdx];const el=document.querySelector(step.sel);const ring=$('tourRing'),bub=$('tourBubble'),ov=$('tourOverlay');
  if(isVisibleEl(el)){ov.classList.remove('tourdim');const r=el.getBoundingClientRect(),pad=8;ring.style.display='block';ring.style.left=(r.left-pad)+'px';ring.style.top=(r.top-pad)+'px';ring.style.width=(r.width+pad*2)+'px';ring.style.height=(r.height+pad*2)+'px';
    const bw=Math.min(340,window.innerWidth-24);bub.style.width=bw+'px';let left=Math.min(Math.max(12,r.left),window.innerWidth-bw-12);bub.style.left=left+'px';bub.style.top=(r.bottom+14)+'px';
    requestAnimationFrame(()=>{const bh=bub.offsetHeight;if(r.bottom+14+bh>window.innerHeight-12){let t2=r.top-14-bh;if(t2<12)t2=12;bub.style.top=t2+'px';}});}
  else{ring.style.display='none';ov.classList.add('tourdim');const bw=Math.min(380,window.innerWidth-24);bub.style.width=bw+'px';bub.style.left=((window.innerWidth-bw)/2)+'px';requestAnimationFrame(()=>{bub.style.top=Math.max(12,(window.innerHeight-bub.offsetHeight)/2)+'px';});}}
$('tourNext').onclick=()=>{if(tourIdx>=TOUR.length-1)endTour(true);else{tourIdx++;showTourStep();}};
$('tourBack').onclick=()=>{if(tourIdx>0){tourIdx--;showTourStep();}};
$('tourSkip').onclick=()=>endTour(true);
$('tourOverlay').onclick=e=>{if(e.target&&e.target.id==='tourOverlay')endTour(true);};
let _tourAutoTried=false;
function maybeShowTour(){if(_tourAutoTried||tourActive)return;const c=coaches[activeCoach];if(c&&!c.tutorialSeen&&typeof navScreen!=='undefined'&&navScreen==='work'){_tourAutoTried=true;setTimeout(()=>{if(navScreen==='work'&&!tourActive)startTour();},450);}}

const _ws=$('wStart');if(_ws)_ws.onclick=()=>{$('welcome').style.display='none';};
const _bg=$('btnGuide');if(_bg)_bg.onclick=()=>goHome();
/* ===== v5: quick-fill chips, flow helpers, analytics ===== */
let workView='tag',anScope='season',anBreakCol='',undoStack=[],_bkCount=0;
function objCols(m){return Object.values(m.obj);}
function isSubjCol(m,name){return name!==UNREC&&name!==NOTES&&!m.numeric[name]&&objCols(m).indexOf(name)<0;}
function isPlayTagged(m,p){for(const c of m.columns){if(!isSubjCol(m,c.name))continue;if(!(m.known[c.name]&&m.known[c.name].length))continue;if(!String(p[c.name]||'').trim())return false;}return !(p[UNREC]&&String(p[UNREC]).trim());}
function hasUnrec(p){return !!(p[UNREC]&&String(p[UNREC]).trim());}
function pInt(v){if(v==null)return null;const n=parseInt(String(v).replace(/[^0-9-]/g,''),10);return isNaN(n)?null:n;}
function getDown(m,r){return m.obj.dn?pInt(r[m.obj.dn]):null;}
function getDist(m,r){if(!m.obj.dist)return null;const raw=String(r[m.obj.dist]||'').trim();if(!raw)return null;if(/^g/i.test(raw))return{goal:true,val:null};const n=pInt(raw);return n==null?null:{goal:false,val:n};}
function getGain(m,r){return m.obj.gain?pInt(r[m.obj.gain]):null;}
function playType(m,r){if(!m.obj.type)return null;const v=String(r[m.obj.type]||'').toLowerCase();if(/pass|throw|rpo pass/.test(v))return'pass';if(/run|rush|scramble/.test(v))return'run';if(v==='p')return'pass';if(v==='r')return'run';return null;}
function isConvert(m,r){const res=String(m.obj.result?(r[m.obj.result]||''):'').toLowerCase();if(/td|touchdown/.test(res))return true;const d=getDist(m,r),g=getGain(m,r);if(d==null||g==null)return null;if(d.goal)return/td|touchdown/.test(res);return g>=d.val;}

/* undo */
function pushUndo(){const g=G();if(!g||!g.plays[g.cursor])return;undoStack.push({ag:C().ag,cursor:g.cursor,data:JSON.stringify(g.plays[g.cursor])});if(undoStack.length>50)undoStack.shift();}
function doUndo(){if(!undoStack.length){flash('Nothing to undo');return;}const u=undoStack.pop();const cat=C();if(u.ag!=null&&cat.games[u.ag])cat.ag=u.ag;const g=G();if(!g||!g.plays[u.cursor]){flash('Nothing to undo');return;}g.plays[u.cursor]=JSON.parse(u.data);g.cursor=u.cursor;refreshAll();flash('Undid last change');}

/* auto down & distance + carry */
function autoNextDD(idx){const s=curSettings();if(s.autoDD===false)return;const g=G(),m=M();if(!m.obj.dn||!m.obj.dist)return;const cur=g.plays[idx],nxt=g.plays[idx+1];if(!nxt)return;if(String(nxt[m.obj.dn]||'').trim()||String(nxt[m.obj.dist]||'').trim())return;const dn=getDown(m,cur),dist=getDist(m,cur),gain=getGain(m,cur);if(dn==null||dist==null||gain==null)return;const conv=dist.goal?/td/i.test(String(m.obj.result?(cur[m.obj.result]||''):'')):(gain>=dist.val);if(conv){nxt[m.obj.dn]='1';nxt[m.obj.dist]=dist.goal?'G':'10';}else if(dn>=4){}else{nxt[m.obj.dn]=String(dn+1);if(dist.goal)nxt[m.obj.dist]='G';else{let nd=dist.val-gain;if(nd<1)nd=1;nxt[m.obj.dist]=String(nd);}}}
function carryCols(m){return m.columns.filter(c=>isSubjCol(m,c.name)&&/form|pers|back|motion|strength|person|backfield/i.test(c.name)).map(c=>c.name);}
function applyCarry(idx){const s=curSettings();if(!s.carryForward)return;const g=G(),m=M();if(idx<=0||!g.plays[idx])return;carryCols(m).forEach(cn=>{if(!String(g.plays[idx][cn]||'').trim()){const pv=String(g.plays[idx-1][cn]||'').trim();if(pv)g.plays[idx][cn]=pv;}});}

/* view switch */
function applyView(){const tv=$('tagview');if(tv)tv.style.display='block';renderTagMode();if(!(typeof swipeOn!=='undefined'&&swipeOn)){renderQuickChips();applyPageView();}}
let pageView='grid';
function applyPageView(){const gw=$('gridWrap'),sw=$('statsWrap');if(!gw||!sw)return;
  gw.classList.add('as-panel');sw.classList.add('as-panel');
  document.querySelectorAll('#viewswitch .vsw[data-view]').forEach(b=>b.classList.toggle('on',b.dataset.view===pageView));
  if(pageView==='stats'){gw.style.display='none';sw.style.display='';sw.open=true;renderQuickStats();}
  else{sw.style.display='none';gw.style.display='';gw.open=true;}}
(function(){const vs=$('vswSwipe');if(vs)vs.onclick=()=>openSwipe();
  const vg=$('vswGrid');if(vg)vg.onclick=()=>{pageView='grid';applyPageView();};
  const vt=$('vswStats');if(vt)vt.onclick=()=>{pageView='stats';applyPageView();};})();


/* quick chips */
function renderQuickChips(){const box=$('quickchips');if(!box)return;const g=G(),m=M();if(!g||!g.plays.length){box.innerHTML='';return;}const play=g.plays[g.cursor];const chip=(txt,col,val,on)=>`<button class="qchip${on?' on':''}" data-col="${esc(col)}" data-val="${esc(val)}">${esc(txt)}</button>`;const row=(lab,chips)=>chips.length?`<div class="qcrow"><span class="qlab">${esc(lab)}</span><div class="qchips">${chips.join('')}</div></div>`:'';let html='';
  const quick=[['type','Play type',[['Run','Run'],['Pass','Pass']]],['hash','Hash',[['Left','L'],['Mid','M'],['Right','R']]],['result','Result',[['Complete','Complete'],['Incomplete','Incomplete'],['TD','TD'],['Sack','Sack'],['INT','INT'],['Fum Lost','Fumble Lost'],['Fum Rec','Fumble Recovered'],['Penalty','Penalty']]]];
  quick.forEach(([k,lab,opts])=>{const col=m.obj[k];if(!col||isHidden(m,col))return;const cur=String(play[col]||'').trim();html+=row(lab,opts.map(([txt,val])=>chip(txt,col,val,canon(cur)===canon(val))));});
  m.columns.forEach(c=>{if(!isSubjCol(m,c.name)||c.name===m.obj.play||isHidden(m,c.name))return;const vals=(m.known[c.name]||[]).slice(0,8);if(!vals.length)return;const cur=String(play[c.name]||'').trim();let chips=vals.map(v=>chip(v,c.name,v,canon(cur)===canon(v)));if(g.cursor>0){const pv=String(g.plays[g.cursor-1][c.name]||'').trim();if(pv&&!vals.some(v=>canon(v)===canon(pv)))chips=[chip('\u21bb '+pv,c.name,pv,canon(cur)===canon(pv))].concat(chips);}html+=row(c.name,chips);});
  box.innerHTML=html;
  box.querySelectorAll('button[data-col]').forEach(b=>b.onclick=()=>{const g2=G(),p=g2.plays[g2.cursor];pushUndo();const col=b.dataset.col,val=b.dataset.val;p[col]=(canon(String(p[col]||''))===canon(val))?'':val;p._flag=hasUnrec(p);renderBody();renderObj();renderNav();scheduleSave();});}

/* stats */
/* ---- v10 analytics helpers ---- */
function resStr(m,r){return m.obj.result?String(r[m.obj.result]||'').toLowerCase():'';}
function isTD(m,r){return /\btd\b|touchdown/.test(resStr(m,r));}
function isTurnover(m,r){const rs=resStr(m,r);return /\bint\b|intercept|\bpicked\b|\bpick\b/.test(rs)||/fumble.*lost|lost.*fumble|fum.*lost/.test(rs);}
function isExplosive(m,r){const t=playType(m,r),g=getGain(m,r);if(g==null)return false;return (t==='run'&&g>=12)||(t==='pass'&&g>=15);}
function defCol(name){return /cover|coverage|\bfront\b|def.?front|d.?line|blitz|stunt|pressure/i.test(name);}
function findSubjColBy(m,re){const c=m.columns.find(c=>isSubjCol(m,c.name)&&m.known[c.name]&&m.known[c.name].length&&re.test(c.name));return c?c.name:'';}
function findFormCol(m){return findSubjColBy(m,/form|align|set\b/i);}
function findMotionCol(m){return findSubjColBy(m,/motion|shift|jet|orbit/i);}
function findPlayCol(m){const c=m.columns.find(c=>isSubjCol(m,c.name)&&m.known[c.name]&&m.known[c.name].length&&/play|concept|call|scheme/i.test(c.name)&&!/type/i.test(c.name)&&c.name!==m.obj.play);return c?c.name:'';}
function motionTagged(v){const s=String(v||'').trim().toLowerCase();return !!s&&!/^(no|none|n\/a|na|0|\-|nm|no motion)$/.test(s);}
function computeStats(rows,m){const mk=()=>({att:0,run:0,pass:0,gainSum:0,gainN:0,conv:0,convN:0});const o={scrimmage:0,run:0,pass:0,gainSum:0,gainN:0,explosive:0,td:0,intc:0,fumLost:0,fumRec:0,turnovers:0,byDown:{},d3:{att:0,run:0,pass:0,conv:0,buckets:{short:mk(),med:mk(),long:mk()}},d4:{att:0,run:0,pass:0,conv:0}};
  for(const r of rows){const rs=m.obj.result?String(r[m.obj.result]||'').toLowerCase():'';
    if(/\bint\b|intercept|\bpicked\b|\bpick\b/.test(rs)){o.intc++;o.turnovers++;}
    if(/fumble.*lost|lost.*fumble|fum.*lost/.test(rs)||(/fumble/.test(rs)&&/recover\w*\s+by\s+(?:the\s+)?def/.test(rs))){o.fumLost++;o.turnovers++;}
    else if(/fumble.*recover|recover.*fumble/.test(rs)&&!/lost/.test(rs)){o.fumRec++;}
    const t=playType(m,r);if(t!=='run'&&t!=='pass')continue;o.scrimmage++;o[t]++;if(/\btd\b|touchdown/.test(rs))o.td++;const g=getGain(m,r);if(g!=null){o.gainSum+=g;o.gainN++;if((t==='run'&&g>=12)||(t==='pass'&&g>=15))o.explosive++;}const dn=getDown(m,r);if(dn){const bd=o.byDown[dn]||(o.byDown[dn]=mk());bd.att++;bd[t]++;if(g!=null){bd.gainSum+=g;bd.gainN++;}const cv=isConvert(m,r);if(cv!=null){bd.convN++;if(cv)bd.conv++;}}if(dn===3){o.d3.att++;o.d3[t]++;const cv=isConvert(m,r);if(cv)o.d3.conv++;const d=getDist(m,r);const b=(d&&!d.goal)?(d.val<=3?'short':d.val<=6?'med':'long'):'short';const bk=o.d3.buckets[b];bk.att++;bk[t]++;if(cv)bk.conv++;}if(dn===4){o.d4.att++;o.d4[t]++;const cv=isConvert(m,r);if(cv)o.d4.conv++;}}
  o.avgGain=o.gainN?o.gainSum/o.gainN:null;return o;}
function pct(n,d){return d?Math.round(100*n/d)+'%':'\u2014';}
function splitBar(lab,run,pass){const tot=run+pass||1,rp=Math.round(100*run/tot),pp=100-rp;return `<div class="sbwrap"><div class="sblab">${esc(lab)}</div><div class="sbbar">${run?`<div class="sbrun" style="width:${rp}%">${rp}%</div>`:''}${pass?`<div class="sbpass" style="width:${pp}%">${pp}%</div>`:''}</div><div class="sbleg"><span><i class="dotrun"></i>Run ${run}</span><span><i class="dotpass"></i>Pass ${pass}</span></div></div>`;}
function miniSplit(run,pass){const tot=run+pass||1,rp=Math.round(100*run/tot);return `<span class="msbar"><span class="msrun" style="width:${rp}%"></span></span>`;}
function ltStat(lab,val,tip){return `<div class="ltstat"><div class="ltk">${esc(lab)}${tip?infoIcon(tip):''}</div><div class="ltv">${esc(String(val))}</div></div>`;}
function renderLiveTend(){const box=$('livetendBody');if(!box)return;const m=M(),g=G();const rows=g?g.plays:[];const a=computeStats(rows,m);if(!a.scrimmage){box.innerHTML='<div class="ltempty">Tag a few plays (with Play Type set) to see live tendencies for this game.</div>';return;}box.innerHTML=splitBar('Run / Pass (this game)',a.run,a.pass)+`<div class="ltgrid">${ltStat('Plays',a.scrimmage,'plays')}${ltStat('Avg gain',a.avgGain!=null?a.avgGain.toFixed(1):'\u2014','avg')}${ltStat('Explosive',pct(a.explosive,a.scrimmage),'explosive')}${ltStat('TDs',a.td,'td')}${ltStat('3rd-dn',a.d3.att,'d3')}${ltStat('3rd conv',a.d3.att?pct(a.d3.conv,a.d3.att):'\u2014','conv')}${ltStat('4th-dn',a.d4.att,'d4')}${ltStat('Turnovers',a.turnovers,'to')}</div>`;}

/* analytics view */
function scopePlays(){const cat=C();if(anScope==='game')return G()?G().plays:[];let rows=[];cat.games.forEach(g=>{if(g.uploaded)rows=rows.concat(g.plays);});return rows;}
function breakdownBy(rows,m,col){const map={};for(const r of rows){const t=playType(m,r);if(t!=='run'&&t!=='pass')continue;const v=String(r[col]||'').trim()||'(blank)';const e=map[v]||(map[v]={att:0,run:0,pass:0,gainSum:0,gainN:0,runStop:0,passStop:0,td:0,expl:0,to:0});e.att++;e[t]++;const g=getGain(m,r);if(g!=null){e.gainSum+=g;e.gainN++;if(t==='run'){if(g<3)e.runStop++;if(g>=12)e.expl++;}if(t==='pass'){if(g<5)e.passStop++;if(g>=15)e.expl++;}}if(isTD(m,r))e.td++;if(isTurnover(m,r))e.to++;}return Object.entries(map).sort((a,b)=>b[1].att-a[1].att);}
function motionStats(rows,m,mc){const o={att:0,run:0,pass:0,gainSum:0,gainN:0,td:0,expl:0,to:0,total:0};for(const r of rows){o.total++;if(!motionTagged(r[mc]))continue;const t=playType(m,r);if(t!=='run'&&t!=='pass')continue;o.att++;o[t]++;const g=getGain(m,r);if(g!=null){o.gainSum+=g;o.gainN++;if(isExplosive(m,r))o.expl++;}if(isTD(m,r))o.td++;if(isTurnover(m,r))o.to++;}o.avg=o.gainN?o.gainSum/o.gainN:null;return o;}
function offPlayStats(rows,m,playCol,formCol){const map={};for(const r of rows){const t=playType(m,r);if(t!=='run'&&t!=='pass')continue;const v=String(r[playCol]||'').trim()||'(blank)';const e=map[v]||(map[v]={att:0,run:0,pass:0,gainSum:0,gainN:0,td:0,expl:0,to:0,eff:0,forms:{}});e.att++;e[t]++;const g=getGain(m,r);if(g!=null){e.gainSum+=g;e.gainN++;if((t==='run'&&g>=12)||(t==='pass'&&g>=15))e.expl++;if((t==='run'&&g>=3)||(t==='pass'&&g>=5))e.eff++;}if(isTD(m,r))e.td++;if(isTurnover(m,r))e.to++;if(formCol){const fv=String(r[formCol]||'').trim();if(fv)e.forms[fv]=(e.forms[fv]||0)+1;}}return Object.entries(map).sort((a,b)=>b[1].att-a[1].att);}
function topForms(forms,att){const arr=Object.entries(forms).sort((a,b)=>b[1]-a[1]).slice(0,3);if(!arr.length)return '<span class="anmuted">\u2014</span>';return '<div class="topforms">'+arr.map(([f,n])=>`<div class="topform"><span>${esc(f)}</span><span class="tfp">${Math.round(100*n/att)}%</span></div>`).join('')+'</div>';}
/* ---- v11: auto scouting callouts ---- */
function scoutingCallouts(rows,m,a){const out=[];const P=(n,d)=>d?Math.round(100*n/d):0;
  try{if(a.scrimmage){const rp=P(a.run,a.scrimmage);out.push(`Overall the offense is <b>${rp>=55?'run-leaning':rp<=45?'pass-leaning':'balanced'}</b> \u2014 <b>${rp}% run / ${100-rp}% pass</b> over ${a.scrimmage} plays.`);}}catch(e){}
  try{const lng=a.d3&&a.d3.buckets&&a.d3.buckets.long;if(lng&&lng.att>=3){out.push(`On <b>3rd &amp; long (7+)</b> they pass <b>${P(lng.pass,lng.att)}%</b> of the time (${lng.att} snaps, ${P(lng.conv,lng.att)}% converted).`);}}catch(e){}
  try{const sht=a.d3&&a.d3.buckets&&a.d3.buckets.short;if(sht&&sht.att>=3){out.push(`On <b>3rd &amp; short (1\u20133)</b> they run <b>${P(sht.run,sht.att)}%</b> (${sht.att} snaps, ${P(sht.conv,sht.att)}% converted).`);}}catch(e){}
  try{const fc=findFormCol(m);if(fc){const bd=breakdownBy(rows,m,fc).filter(([v])=>v!=='(blank)');if(bd.length){const[mv,me]=bd[0];out.push(`Most-used formation is <b>${esc(mv)}</b> (${me.att} snaps, ${P(me.run,me.att)}% run).`);const ex=bd.filter(([,e])=>e.att>=3).sort((x,y)=>P(y[1].expl,y[1].att)-P(x[1].expl,x[1].att))[0];if(ex&&ex[1].expl){out.push(`Most explosive formation: <b>${esc(ex[0])}</b> at <b>${P(ex[1].expl,ex[1].att)}%</b> explosive (${ex[1].att} snaps).`);}}}}catch(e){}
  try{const pc=findPlayCol(m),fc=findFormCol(m);if(pc){const op=offPlayStats(rows,m,pc,fc).filter(([v,e])=>v!=='(blank)'&&e.att>=3);if(op.length){const best=op.slice().sort((x,y)=>(y[1].eff/y[1].att)-(x[1].eff/x[1].att))[0];out.push(`Best play by efficiency: <b>${esc(best[0])}</b> \u2014 <b>${P(best[1].eff,best[1].att)}%</b> efficient on ${best[1].att} calls.`);}}}catch(e){}
  try{const dc=m.columns.find(c=>isSubjCol(m,c.name)&&m.known[c.name]&&m.known[c.name].length&&defCol(c.name));if(dc){const bd=breakdownBy(rows,m,dc.name).filter(([v,e])=>v!=='(blank)'&&e.att>=3);if(bd.length){const eff=bd.map(([v,e])=>{const rp=e.run,pp=e.pass,stop=(e.runStop+e.passStop),den=rp+pp;return[v,den?Math.round(100*stop/den):0,e.att];});eff.sort((x,y)=>y[1]-x[1]);out.push(`Most effective ${esc(dc.name)}: <b>${esc(eff[0][0])}</b> stops <b>${eff[0][1]}%</b> of plays under the success line.`);if(eff.length>1){const w=eff[eff.length-1];out.push(`Most vulnerable ${esc(dc.name)}: <b>${esc(w[0])}</b> \u2014 only <b>${w[1]}%</b> stopped (${w[2]} snaps).`);}}}}catch(e){}
  try{const mc=findMotionCol(m);if(mc){const mo=motionStats(rows,m,mc);if(mo.att>=3){out.push(`With <b>motion</b> (${P(mo.att,mo.total)}% of snaps) they run <b>${P(mo.run,mo.att)}%</b> and average <b>${mo.avg!=null?mo.avg.toFixed(1):'\u2014'}</b> yards.`);}}}catch(e){}
  return out;}
/* ---- v11: cross-tab ---- */
let anXRow='',anXCol='__down';
function xtabDims(m){const dims=[['__down','Down'],['__dist','3rd-down distance'],['__hash','Hash']];m.columns.forEach(c=>{if(isSubjCol(m,c.name)&&m.known[c.name]&&m.known[c.name].length&&c.name!==m.obj.play)dims.push([c.name,c.name]);});return dims;}
function dimKey(m,r,dim){if(dim==='__down'){const d=getDown(m,r);return d?'Dn '+d:'';}if(dim==='__hash'){return String(r[m.obj.hash]||'').trim();}if(dim==='__dist'){const d=getDown(m,r);if(d!==3)return'';const ds=getDist(m,r);return ds?(ds.goal?'Goal':ds.val<=3?'Short':ds.val<=6?'Med':'Long'):'';}return String(r[dim]||'').trim();}
function crossTab(rows,m,rowDim,colDim){const map={},colTot={},rowTot={};for(const r of rows){const t=playType(m,r);if(t!=='run'&&t!=='pass')continue;const rk=dimKey(m,r,rowDim),ck=dimKey(m,r,colDim);if(!rk||!ck)continue;(map[rk]=map[rk]||{});(map[rk][ck]=map[rk][ck]||{run:0,pass:0,att:0});map[rk][ck][t]++;map[rk][ck].att++;rowTot[rk]=(rowTot[rk]||0)+1;colTot[ck]=(colTot[ck]||0)+1;}
  return{map,rowKeys:Object.keys(rowTot).sort((a,b)=>rowTot[b]-rowTot[a]),colKeys:Object.keys(colTot).sort((a,b)=>colTot[b]-colTot[a])};}
function renderCrossTab(rows,m){const dims=xtabDims(m);if(dims.length<2)return'';if(!anXRow||!dims.some(d=>d[0]===anXRow))anXRow=(findFormCol(m)||dims.find(d=>d[0][0]!=='_')&&dims.find(d=>d[0][0]!=='_')[0]||dims[0][0]);if(!anXCol||!dims.some(d=>d[0]===anXCol))anXCol='__down';
  const ct=crossTab(rows,m,anXRow,anXCol);
  const opt=(sel)=>dims.map(d=>`<option value="${esc(d[0])}"${d[0]===sel?' selected':''}>${esc(d[1])}</option>`).join('');
  let html=`<div class="ansec">Cross-tab${infoIcon('xtab')}</div><div class="xtbar">Rows: <select id="anXRow">${opt(anXRow)}</select> &times; Cols: <select id="anXCol">${opt(anXCol)}</select> <span class="anmuted">cells show run% \u00b7 play count</span></div>`;
  if(!ct.rowKeys.length||!ct.colKeys.length){html+='<div class="anhint">Not enough tagged plays with both fields to cross-tabulate yet.</div>';return html;}
  html+='<div class="antablewrap"><table class="antable xtab"><thead><tr><th></th>'+ct.colKeys.map(c=>`<th>${esc(c)}</th>`).join('')+'</tr></thead><tbody>';
  ct.rowKeys.forEach(rk=>{html+=`<tr><td class="rl">${esc(rk)}</td>`;ct.colKeys.forEach(ck=>{const e=ct.map[rk][ck];if(!e){html+='<td class="anmuted">\u2014</td>';return;}const rp=Math.round(100*e.run/e.att);const cls=rp>=65?'hot':rp>=55?'warm':rp<=35?'cool':'';html+=`<td class="xtcell ${cls}"><div class="xv">${rp}%r</div><div class="xn">${e.att}</div></td>`;});html+='</tr>';});
  html+='</tbody></table></div><div class="anhint">Each cell = run% (with snap count). Warm = run-heavy, cool = pass-heavy \u2014 the lopsided cells are the tells.</div>';
  return html;}
/* ---- v11: printable scouting sheet ---- */
function buildPrintSheet(){const m=M(),rows=scopePlays(),a=computeStats(rows,m);const sheet=$('printSheet');if(!sheet)return;
  const me=META[active],g=G();const title=`${me.pre}: ${me.label} \u2014 Scouting Report`;const scopeTxt=(anScope==='season'?'Season (all games)':'This game'+(g?': '+esc(g.name):''));
  const P=(n,d)=>d?Math.round(100*n/d)+'%':'\u2014';
  let h=`<h1>${esc(title)}</h1><div class="psub">${scopeTxt} \u00b7 ${a.scrimmage} run/pass plays \u00b7 ${new Date().toLocaleDateString()}</div>`;
  const calls=scoutingCallouts(rows,m,a);if(calls.length){h+='<h2>Keys</h2><ul>'+calls.map(c=>'<li>'+c.replace(/<\/?b>/g,'')+'</li>').join('')+'</ul>';}
  h+='<div class="pcols">';
  h+='<h2>By down</h2><table><tr><th>Dn</th><th>Plays</th><th>Run</th><th>Pass</th><th>Avg</th><th>Conv</th></tr>';
  [1,2,3,4].forEach(d=>{const b=a.byDown[d];if(!b)return;h+=`<tr><td>${d}</td><td>${b.att}</td><td>${P(b.run,b.att)}</td><td>${P(b.pass,b.att)}</td><td>${b.gainN?(b.gainSum/b.gainN).toFixed(1):'-'}</td><td>${b.convN?P(b.conv,b.convN):'-'}</td></tr>`;});
  h+='</table>';
  const fc=findFormCol(m);if(fc){const bd=breakdownBy(rows,m,fc).filter(([v])=>v!=='(blank)').slice(0,8);h+='<h2>'+esc(fc)+'</h2><table><tr><th class="l">'+esc(fc)+'</th><th>Plays</th><th>Run</th><th>Pass</th><th>Avg</th><th>Expl</th></tr>';bd.forEach(([v,e])=>{h+=`<tr><td class="l">${esc(v)}</td><td>${e.att}</td><td>${P(e.run,e.att)}</td><td>${P(e.pass,e.att)}</td><td>${e.gainN?(e.gainSum/e.gainN).toFixed(1):'-'}</td><td>${P(e.expl,e.att)}</td></tr>`;});h+='</table>';}
  const dc=m.columns.find(c=>isSubjCol(m,c.name)&&m.known[c.name]&&m.known[c.name].length&&defCol(c.name));if(dc){const bd=breakdownBy(rows,m,dc.name).filter(([v])=>v!=='(blank)').slice(0,8);h+='<h2>'+esc(dc.name)+' (stop %)</h2><table><tr><th class="l">'+esc(dc.name)+'</th><th>Plays</th><th>Run stop</th><th>Pass stop</th><th>TDs</th></tr>';bd.forEach(([v,e])=>{h+=`<tr><td class="l">${esc(v)}</td><td>${e.att}</td><td>${e.run?P(e.runStop,e.run):'-'}</td><td>${e.pass?P(e.passStop,e.pass):'-'}</td><td>${e.td}</td></tr>`;});h+='</table>';}
  const pc=findPlayCol(m);if(pc){const op=offPlayStats(rows,m,pc,fc).filter(([v])=>v!=='(blank)').slice(0,10);h+='<h2>'+esc(pc)+'</h2><table><tr><th class="l">'+esc(pc)+'</th><th>Plays</th><th>Avg</th><th>Expl</th><th>Eff</th></tr>';op.forEach(([v,e])=>{h+=`<tr><td class="l">${esc(v)}</td><td>${e.att}</td><td>${e.gainN?(e.gainSum/e.gainN).toFixed(1):'-'}</td><td>${P(e.expl,e.att)}</td><td>${P(e.eff,e.att)}</td></tr>`;});h+='</table>';}
  h+='</div>';
  sheet.innerHTML=h;window.print();}
function validate(rows,m){let count=0;const ex=[];for(const r of rows){const dn=getDown(m,r),d=getDist(m,r),g=getGain(m,r);let bad=null;if(dn!=null&&(dn<1||dn>4))bad='down '+dn;else if(d&&!d.goal&&(d.val<0||d.val>40))bad='dist '+d.val;else if(g!=null&&(g>100||g<-30))bad='gain '+g;if(bad){count++;if(ex.length<3)ex.push(bad);}}return{count,examples:ex};}
function anCard(lab,val,tip){return `<div class="ancard"><div class="ack">${esc(lab)}${tip?infoIcon(tip):''}</div><div class="acv">${esc(String(val))}</div></div>`;}
function renderAnalytics(){const box=$('analyticsview');if(!box)return;const m=M();const rows=scopePlays();const a=computeStats(rows,m);const subj=m.columns.filter(c=>isSubjCol(m,c.name)&&m.known[c.name]&&m.known[c.name].length);if(!anBreakCol||!subj.some(c=>c.name===anBreakCol))anBreakCol=subj.length?subj[0].name:'';
  let html=`<div class="anbar"><div class="anscope"><button class="antab${anScope==='season'?' on':''}" data-scope="season">Season (all games)</button><button class="antab${anScope==='game'?' on':''}" data-scope="game">This game</button></div><span class="ancount">${a.scrimmage} run/pass plays${anScope==='season'?' \u00b7 '+C().games.filter(g=>g.uploaded).length+' game(s)':''}</span></div>`;
  if(!a.scrimmage){html+='<div class="anempty">No run/pass plays in this scope yet. Make sure the Play Type column is filled (Run/Pass) and tendencies build automatically as you tag.</div>';box.innerHTML=html;wireAnTabs();return;}
  const _calls=scoutingCallouts(rows,m,a);if(_calls.length){html+='<div class="scoutcard"><h4>\u270e Scouting report<button class="printbtn" id="anPrint" style="margin-left:auto">\u2399 Print scouting sheet</button></h4><ul class="scoutlist">'+_calls.map(c=>'<li>'+c+'</li>').join('')+'</ul></div>';}
  html+=`<div class="ancards">${anCard('Plays',a.scrimmage,'plays')}${anCard('Run',a.run+' \u00b7 '+pct(a.run,a.scrimmage),'run')}${anCard('Pass',a.pass+' \u00b7 '+pct(a.pass,a.scrimmage),'pass')}${anCard('Avg gain',a.avgGain.toFixed(1),'avg')}${anCard('Explosive',a.explosive+' \u00b7 '+pct(a.explosive,a.scrimmage),'explosive')}${anCard('TDs',a.td,'td')}</div>`;
  html+=`<div class="ansplitwrap">${splitBar('Overall run / pass',a.run,a.pass)}</div>`;
  html+='<div class="ansec">Tendencies by down'+infoIcon('bydown')+'</div><div class="antablewrap"><table class="antable"><thead><tr><th>Down</th><th>Plays</th><th>Run</th><th>Pass</th><th>Avg gain</th><th>Conv</th></tr></thead><tbody>';
  [1,2,3,4].forEach(d=>{const b=a.byDown[d];if(!b){html+=`<tr><td>${d}</td><td colspan="5" class="anmuted">\u2014 no plays \u2014</td></tr>`;return;}html+=`<tr><td>${d}</td><td>${b.att}</td><td>${pct(b.run,b.att)}</td><td>${pct(b.pass,b.att)}</td><td>${b.gainN?(b.gainSum/b.gainN).toFixed(1):'\u2014'}</td><td>${b.convN?pct(b.conv,b.convN):'\u2014'}</td></tr>`;});
  html+='</tbody></table></div>';
  html+='<div class="ansec">3rd down breakdown'+infoIcon('d3')+'</div>';
  html+=`<div class="ancards">${anCard('3rd downs',a.d3.att)}${anCard('Run',pct(a.d3.run,a.d3.att))}${anCard('Pass',pct(a.d3.pass,a.d3.att))}${anCard('Conversion',pct(a.d3.conv,a.d3.att),'conv')}</div>`;
  html+='<div class="antablewrap"><table class="antable"><thead><tr><th>Distance'+infoIcon('d3dist')+'</th><th>Plays</th><th>Run</th><th>Pass</th><th>Conv</th></tr></thead><tbody>';
  [['short','Short (1\u20133)'],['med','Medium (4\u20136)'],['long','Long (7+)']].forEach(([k,lab])=>{const b=a.d3.buckets[k];html+=`<tr><td>${lab}</td><td>${b.att}</td><td>${pct(b.run,b.att)}</td><td>${pct(b.pass,b.att)}</td><td>${b.att?pct(b.conv,b.att):'\u2014'}</td></tr>`;});
  html+='</tbody></table></div>';
  html+='<div class="ansec">4th down'+infoIcon('d4')+'</div>';
  html+=`<div class="ancards">${anCard('4th-down go\u2019s',a.d4.att)}${anCard('Run',pct(a.d4.run,a.d4.att))}${anCard('Pass',pct(a.d4.pass,a.d4.att))}${anCard('Conversion',a.d4.att?pct(a.d4.conv,a.d4.att):'\u2014','conv')}</div>`;
  html+='<div class="anhint">4th-down figures count run/pass attempts (go-for-it). Punts and field goals aren\u2019t included.</div>';
  html+='<div class="ansec">Turnovers'+infoIcon('to')+'</div>';
  html+=`<div class="ancards">${anCard('Turnovers',a.turnovers,'to')}${anCard('Interceptions',a.intc,'toint')}${anCard('Fumbles lost',a.fumLost,'tofl')}${anCard('Fumbles recovered',a.fumRec,'tofr')}</div>`;
  if(anBreakCol){const bd=breakdownBy(rows,m,anBreakCol);const isDef=defCol(anBreakCol);
    const lab=isDef?'Coverage / front breakdown':'Tendencies by';
    html+=`<div class="ansec">${esc(lab)} <select id="anBreakCol">${subj.map(c=>`<option ${c.name===anBreakCol?'selected':''}>${esc(c.name)}</option>`).join('')}</select>${infoIcon(isDef?'defbreak':'breakcol')}</div>`;
    if(isDef){
      html+='<div class="anhint">Stop effectiveness = share of plays the defense held under the success line (runs under 3 yds, passes under 5 yds). Higher % = more plays stuffed. Lower % = the offense is moving the ball against this call.</div>';
      html+='<div class="antablewrap"><table class="antable"><thead><tr><th>'+esc(anBreakCol)+'</th><th>Plays</th><th>Run stop'+infoIcon('runstop')+'</th><th>Pass stop'+infoIcon('passstop')+'</th><th>Avg yds'+infoIcon('avgyds')+'</th><th>Expl%'+infoIcon('explallow')+'</th><th>TDs allowed'+infoIcon('tdallow')+'</th><th>Takeaways'+infoIcon('takeaway')+'</th></tr></thead><tbody>';
      bd.forEach(([v,e])=>{html+=`<tr><td>${esc(v)}</td><td>${e.att}</td><td>${e.run?pct(e.runStop,e.run):'\u2014'}</td><td>${e.pass?pct(e.passStop,e.pass):'\u2014'}</td><td>${e.gainN?(e.gainSum/e.gainN).toFixed(1):'\u2014'}</td><td>${pct(e.expl,e.att)}</td><td>${e.td}</td><td>${e.to}</td></tr>`;});
      html+='</tbody></table></div>';
    } else {
      html+='<div class="antablewrap"><table class="antable"><thead><tr><th>'+esc(anBreakCol)+'</th><th>Plays</th><th>Run%'+infoIcon('run')+'</th><th>Pass%'+infoIcon('pass')+'</th><th>Split'+infoIcon('splitcol')+'</th><th>Avg yds'+infoIcon('avgyds')+'</th><th>Expl%'+infoIcon('explosive')+'</th><th>TDs'+infoIcon('td')+'</th><th>TO'+infoIcon('to')+'</th></tr></thead><tbody>';
      bd.forEach(([v,e])=>{html+=`<tr><td>${esc(v)}</td><td>${e.att}</td><td>${pct(e.run,e.att)}</td><td>${pct(e.pass,e.att)}</td><td class="anbarcell">${miniSplit(e.run,e.pass)}</td><td>${e.gainN?(e.gainSum/e.gainN).toFixed(1):'\u2014'}</td><td>${pct(e.expl,e.att)}</td><td>${e.td}</td><td>${e.to}</td></tr>`;});
      html+='</tbody></table></div>';
    }
  }
  // Motion section (only if a motion column exists)
  const motionCol=findMotionCol(m);
  if(motionCol){const mo=motionStats(rows,m,motionCol);
    html+='<div class="ansec">Motion'+infoIcon('motionsec')+'</div>';
    if(!mo.att){html+='<div class="anhint">No run/pass plays tagged with motion in this scope yet.</div>';}
    else{html+='<div class="anmotion">'+splitBar('Run / pass on motion plays',mo.run,mo.pass)+`<div class="ancards">${anCard('Motion plays',mo.att+' \u00b7 '+pct(mo.att,mo.total),'motionplays')}${anCard('Run',pct(mo.run,mo.att),'run')}${anCard('Pass',pct(mo.pass,mo.att),'pass')}${anCard('Avg yds',mo.avg!=null?mo.avg.toFixed(1):'\u2014','avgyds')}${anCard('TDs',mo.td,'td')}${anCard('Explosive',pct(mo.expl,mo.att),'explosive')}</div></div>`;}
  }
  // Off Play section (only if a play-call/concept column exists)
  const playCol=findPlayCol(m),formCol=findFormCol(m);
  if(playCol){const op=offPlayStats(rows,m,playCol,formCol);
    html+='<div class="ansec">By '+esc(playCol)+infoIcon('offplay')+'</div>';
    html+='<div class="anhint">Efficiency = plays that hit the success line (runs 3+ yds, passes 5+ yds).'+(formCol?' Top formations show which looks each call comes from most.':'')+'</div>';
    html+='<div class="antablewrap"><table class="antable"><thead><tr><th>'+esc(playCol)+'</th><th>Plays</th><th>Avg yds'+infoIcon('avgyds')+'</th><th>Expl%'+infoIcon('explosive')+'</th><th>TD%'+infoIcon('tdpct')+'</th><th>Eff%'+infoIcon('eff')+'</th><th>TO'+infoIcon('to')+'</th>'+(formCol?'<th>Top formations'+infoIcon('topform')+'</th>':'')+'</tr></thead><tbody>';
    op.forEach(([v,e])=>{html+=`<tr><td>${esc(v)}</td><td>${e.att}</td><td>${e.gainN?(e.gainSum/e.gainN).toFixed(1):'\u2014'}</td><td>${pct(e.expl,e.att)}</td><td>${pct(e.td,e.att)}</td><td>${pct(e.eff,e.att)}</td><td>${e.to}</td>${formCol?('<td>'+topForms(e.forms,e.att)+'</td>'):''}</tr>`;});
    html+='</tbody></table></div>';
  }
  // Red zone (only if yard line + result columns exist and opponent-territory yards are present)
  if(m.obj.yard&&m.obj.result){let rz=0,rzTD=0,rzScore=0;for(const r of rows){const t=playType(m,r);if(t!=='run'&&t!=='pass')continue;const raw=String(r[m.obj.yard]||'').trim();let opp=null;if(/^\+/.test(raw))opp=parseInt(raw.replace(/[^0-9]/g,''),10);else if(/opp/i.test(raw))opp=parseInt(raw.replace(/[^0-9]/g,''),10);if(opp==null||isNaN(opp)||opp>20)continue;rz++;if(isTD(m,r)){rzTD++;rzScore++;}}
    if(rz){html+='<div class="ansec">Red zone'+infoIcon('redzone')+'</div>';html+=`<div class="ancards">${anCard('RZ snaps',rz,'redzone')}${anCard('TDs',rzTD,'td')}${anCard('RZ TD rate',pct(rzTD,rz),'rztd')}</div>`;}
  }
  html+=renderCrossTab(rows,m);
  const val=validate(rows,m);if(val.count)html+=`<div class="anwarn">\u26a0 ${val.count} play${val.count>1?'s have':' has'} an odd objective value (${esc(val.examples.join(', '))}). Worth a quick check before export.</div>`;
  box.innerHTML=html;wireAnTabs();const sel=$('anBreakCol');if(sel)sel.onchange=e=>{anBreakCol=e.target.value;renderAnalytics();};
  const xr=$('anXRow');if(xr)xr.onchange=e=>{anXRow=e.target.value;renderAnalytics();};const xc=$('anXCol');if(xc)xc.onchange=e=>{anXCol=e.target.value;renderAnalytics();};
  const pb=$('anPrint');if(pb)pb.onclick=buildPrintSheet;}
function wireAnTabs(){document.querySelectorAll('#analyticsview .antab').forEach(b=>b.onclick=()=>{anScope=b.dataset.scope;renderAnalytics();});}

/* jump to next flagged */
const _nf=$('nextFlag');if(_nf)_nf.onclick=()=>{const g=G();if(!g)return;const m=M();for(let i=1;i<=g.plays.length;i++){const idx=(g.cursor+i)%g.plays.length;if((g.plays[idx]._flag||hasUnrec(g.plays[idx]))&&odkMatch(m,g.plays[idx])){g.cursor=idx;renderNav();renderObj();renderBody();updateWarn();$('utter').focus();return;}}flash('No flagged plays');};

/* sample game */
function loadSample(){const head=['PLAY #','ODK','DN','DIST','HASH','YARD LN','OFF FORM','PLAY TYPE','RESULT','GN/LS','COVERAGE'];const R=[];const forms=['Trips Rt','Deuce','Bunch Lt','Empty','Trey Rt'];const covs=['Cover 3','Cover 1','Quarters','Cover 2'];let dn=1,dist=10,yl=25,pn=1;
  for(let i=0;i<26;i++){const t=Math.random()<0.55?'Run':'Pass';const form=forms[i%forms.length];const cov=covs[i%covs.length];let gain=t==='Run'?Math.round(Math.random()*9-1):(Math.random()<0.4?0:Math.round(Math.random()*16-2));const r=t==='Pass'?(gain<=0?'Incomplete':'Complete'):'Rush';R.push([String(pn),'O',String(dn),dist<=0?'1':String(dist),['L','M','R'][i%3],String(yl),form,t,r,String(gain),cov]);pn++;const conv=gain>=dist;if(conv){dn=1;dist=10;}else{dn++;dist=Math.max(1,dist-gain);if(dn>4){dn=1;dist=10;}}yl=Math.min(95,Math.max(1,yl+gain));}
  loadMaster(M(),head,R,'Sample season');C().games.push(newGame(1,'Sample (demo)'));C().ag=C().games.length-1;loadGame(G(),M(),head,R,'Sample game');const g=G();for(let i=Math.max(0,g.plays.length-3);i<g.plays.length;i++)g.plays[i]['COVERAGE']='';workView='tag';refreshAll();flash('Sample game loaded \u2014 try voice or the quick chips');}
const _ms=$('mgateSample');if(_ms)_ms.onclick=loadSample;

/* vocab/template export-import */
function exportVocab(){const m=M();const data=JSON.stringify({v:1,category:active,columns:m.columns,vocab:C().vocab});const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='snapcount-terms-'+active+'.json';a.click();URL.revokeObjectURL(url);flash('Terms + columns exported');}
const _ve=$('vocabExport');if(_ve)_ve.onclick=exportVocab;const _vi=$('vocabImport');if(_vi)_vi.onclick=()=>$('vocabFile').click();
const _vfile=$('vocabFile');if(_vfile)_vfile.onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const o=JSON.parse(r.result);if(C().games.some(g=>g.uploaded)&&!confirm('Importing replaces this category\u2019s columns and terms. Existing games keep their data but may not line up with new columns. Continue?'))return;if(o.columns)M().columns=o.columns;if(typeof o.vocab==='string')C().vocab=o.vocab;M().uploaded=true;refreshAll();flash('Terms + columns imported');}catch(err){flash('Could not read that terms file');}};r.readAsText(f);e.target.value='';};

/* undo hotkey */
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&(e.key==='z'||e.key==='Z')){const a=document.activeElement;if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'))return;e.preventDefault();doUndo();}});

/* ===== v8: swipe tagging mode ===== */
let swipeOn=false,swipeAnim='';
function activeUtterEl(){return (swipeOn&&$('swUtter'))?$('swUtter'):$('utter');}
function renderTagMode(){const st=$('startTagBar'),gt=$('gridTag'),sv=$('swipeView');if(!gt||!sv)return;if(typeof renderColFilter==='function')renderColFilter();if(swipeOn){document.body.classList.add('swipemode');if(st)st.style.display='none';gt.style.display='none';sv.style.display='flex';renderSwipe();}else{document.body.classList.remove('swipemode');if(st)st.style.display='';gt.style.display='block';sv.style.display='none';}}
function openSwipe(){const g=G();if(!g||!g.plays.length){flash('Add a game first');return;}swipeOn=true;renderTagMode();pushNav({nav:'swipe',cat:active});}
function closeSwipe(){const _gw=$('gridWrap');if(_gw)_gw.open=true;if(history.state&&history.state.nav==='swipe'){history.back();}else{swipeOn=false;stopMic();renderTagMode();applyPageView();}}
function swNext(){noteActivity();const g=G();if(!g)return;const i=swStep(g,M(),g.cursor,1);if(i>=0){swipeAnim='left';g.cursor=i;applyCarry(g.cursor);renderNav();renderObj();renderBody();updateWarn();}}
function swPrev(){noteActivity();const g=G();if(!g)return;const i=swStep(g,M(),g.cursor,-1);if(i>=0){swipeAnim='right';g.cursor=i;renderNav();renderObj();renderBody();updateWarn();}}
function swField(m,c,p){const name=c.name,val=String(p[name]||''),isNum=!!m.numeric[name],known=(m.known[name]||[]),isPlay=(m.obj.play===name);let ctrl='';
  if(isNum||isPlay||!known.length){ctrl='<input class="swinput" data-col="'+esc(name)+'" value="'+esc(val)+'"'+(isNum?' inputmode="numeric"':'')+'/>';}
  else{const opts=['<option value="">\u2014</option>','<option value="__add">+ Add a new tag\u2026</option>'];let found=false;known.forEach(v=>{const sel=canon(v)===canon(val)?' selected':'';if(sel)found=true;opts.push('<option'+sel+'>'+esc(v)+'</option>');});if(val&&!found)opts.splice(1,0,'<option selected>'+esc(val)+'</option>');opts.push('<option value="__type">\u270e Type just this play\u2026</option>');
    ctrl='<select class="swselect" data-col="'+esc(name)+'">'+opts.join('')+'</select><input class="swinput swtype" data-col="'+esc(name)+'" value="'+esc(val)+'" style="display:none" placeholder="type a value"/>';}
  const pc=provClass(p,name);const badge=pc==='conf-fuzzy'?'<span class="swconf cf" title="Sound-alike guess">sound-alike</span>':pc==='conf-cloud'?'<span class="swconf cc" title="AI guess">AI guess</span>':'';
  return '<div class="swfield'+(name===NOTES?' notes':'')+(val.trim()?'':' empty')+(pc?' '+pc:'')+'"><div class="swlabel">'+esc(name)+badge+'</div><div class="swctrl">'+ctrl+'</div></div>';}
function swUnrec(m,p){const cols=m.columns.filter(c=>c.name!==UNREC&&c.name!==NOTES&&c.name!==m.obj.play);
  const opts=['<option value="">Send to column\u2026</option>'].concat(cols.map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+'</option>')).join('');
  return '<div class="swunrec"><div class="swlabel warn">\u26a0 Unrecognized</div><div class="swctrl"><input id="swUnrecVal" class="swinput" value="'+esc(String(p[UNREC]||''))+'"/><select id="swUnrecSel" class="swselect">'+opts+'</select><button id="swUnrecClear" class="swclear">Clear</button></div><div class="swunrechint">Pick a column to file this tag into, edit the text, or clear it.</div></div>';}
function gameCols(g,m){let out=[];if(g&&Array.isArray(g.cols)&&g.cols.length){const set=new Set(g.cols);m.columns.forEach(c=>{if(c.name===UNREC||c.name===NOTES||c.name===m.obj.play)return;if(isHidden(m,c.name))return;if(set.has(c.name))out.push(c);});}else{m.columns.forEach(c=>{if(c.name===UNREC||c.name===NOTES||c.name===m.obj.play)return;if(isHidden(m,c.name))return;out.push(c);});}const nc=m.columns.find(c=>c.name===NOTES);if(nc&&!isHidden(m,NOTES))out.push(nc);return out;}
function swAddBar(g,m){const shown=new Set(gameCols(g,m).map(c=>c.name));const avail=m.columns.filter(c=>c.name!==UNREC&&c.name!==m.obj.play&&!shown.has(c.name));const opts=['<option value="">+ Add a column to this card\u2026</option>'].concat(avail.map(c=>'<option value="col:'+esc(c.name)+'">'+esc(c.name)+'</option>')).concat(['<option value="__new">\u2795 New column\u2026</option>']).join('');return '<div class="swaddbar"><button id="swAddBtn" class="swaddbtn" type="button">+ Add a column to this card</button><select id="swAddSel" class="swselect" style="display:none">'+opts+'</select><div class="swaddhint" style="display:none">Cards show the columns this game was uploaded with. Add another column here if you need it.</div></div>';}
let swOdk={O:true,D:true,K:true};
function swActive(){return ['O','D','K'].filter(k=>swOdk[k]);}
function swMatch(m,p){if(!odkColName(m))return true;const a=swActive();if(a.length===0||a.length===3)return true;return a.indexOf(odkOf(m,p))>=0;}
function swStep(g,m,from,dir){const n=g.plays.length;for(let i=from+dir;i>=0&&i<n;i+=dir){if(swMatch(m,g.plays[i]))return i;}return -1;}
function swFirst(g,m){for(let i=0;i<g.plays.length;i++){if(swMatch(m,g.plays[i]))return i;}return -1;}
function curStep(g,m,from,dir){return (typeof swipeOn!=='undefined'&&swipeOn)?swStep(g,m,from,dir):odkStep(g,m,from,dir);}
function swOdkBar(g,m){if(!odkColName(m))return '';const counts={O:0,D:0,K:0};let any=false;g.plays.forEach(p=>{const k=odkOf(m,p);if(k){counts[k]++;any=true;}});if(!any)return '';const b=(k,lab)=>'<button class="swodkbtn'+(swOdk[k]?' on':'')+'" data-swodk="'+k+'">'+lab+' \u00b7 '+counts[k]+'</button>';return '<div class="swodk">'+b('O','O')+b('D','D')+b('K','K')+'</div>';}
function renderSwipe(){const box=$('swipeView');if(!box)return;const g=G(),m=M();if(!g||!g.plays.length){box.innerHTML='<div class="swempty">No plays in this game yet.</div>';return;}
  const p=g.plays[g.cursor],n=g.plays.length;
  const me=META[active],gnm=(g.name||g.source||'');const title=me.pre+' \u00b7 '+me.label+(gnm?' \u2014 '+gnm:'');
  let html='<div class="swhead"><div class="swheadrow"><button class="swexit" id="swExit">\u2190 All plays</button><div class="swtitle">'+esc(title)+'</div><div class="swcount">Play <b class="swpop">'+(g.cursor+1)+'</b> / '+n+'</div></div>'+swOdkBar(g,m)+'</div>';
  html+='<div class="swcardwrap"><div class="swcard '+(g.cursor%2?'alt-b':'alt-a')+' '+(swipeAnim==='left'?'swin-l':swipeAnim==='right'?'swin-r':'swin')+'">';
  html+='<div class="swtalkzone"><button class="swrec'+(listening?' live':'')+(!listening&&!micAvailable()?' novoice':'')+'" id="swRec"><span class="dot"></span><span class="swreclbl">'+(listening?'Listening\u2026 tap to stop':(micAvailable()?'Talk':'Type instead'))+'</span></button><div class="swlive" id="swLive"></div><div class="swtypebar"><span class="orlab">or type it</span><div class="swentry"><input id="swUtter" placeholder="Type the play\u2026" autocomplete="off"/><button id="swFill" title="Fill play">&#9166;</button></div></div><label class="hands"><input type="checkbox" id="swAutoAdv"'+(curSettings().swipeAutoAdvance!==false?' checked':'')+'/> Auto-advance to next card after recording</label></div>';
  const _gc=gameCols(g,m);html+='<div class="swfields">'+_gc.map(c=>swField(m,c,p)).join('')+'</div>';html+=swAddBar(g,m);
  if(p[UNREC]&&String(p[UNREC]).trim())html+=swUnrec(m,p);
  html+='</div></div>';
  const done=g.plays.filter(x=>isPlayTagged(m,x)).length;const swPct=Math.round(100*done/n);
  html+='<div class="swnav"><button class="swnavbtn" id="swPrev"'+(swStep(g,m,g.cursor,-1)<0?' disabled':'')+'>\u2190 Prev</button><div class="swprog"><span class="drivefield sm"><i class="df-fill" style="width:'+swPct+'%"></i><b class="df-ball" style="left:'+swPct+'%"></b></span><span class="swprog-t">'+swPct+'% tagged'+(p._flag?' \u00b7 \u26a0 needs sorting':'')+'</span></div><button class="swnavbtn" id="swNext"'+(swStep(g,m,g.cursor,1)<0?' disabled':'')+'>Next \u2192</button></div>';
  box.innerHTML=html;swipeAnim='';
  $('swExit').onclick=closeSwipe;$('swRec').onclick=()=>{noteActivity(false);micActive()?stopMic():startMic();};$('swFill').onclick=()=>{noteActivity();logCurrent();};const _ab=$('swAddBtn');if(_ab)_ab.onclick=()=>{_ab.style.display='none';const s=$('swAddSel');s.style.display='';const hh=document.querySelector('.swaddhint');if(hh)hh.style.display='';s.focus();};$('swUtter').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();logCurrent();}});
  const _saa=$('swAutoAdv');if(_saa)_saa.onchange=e=>{curSettings().swipeAutoAdvance=e.target.checked;scheduleSave();};
  box.querySelectorAll('[data-swodk]').forEach(b=>b.onclick=()=>{const k=b.dataset.swodk;swOdk[k]=!swOdk[k];const g2=G(),m2=M();if(!swMatch(m2,g2.plays[g2.cursor])){const i=swFirst(g2,m2);if(i>=0)g2.cursor=i;}renderNav();renderBody();updateWarn();renderObj();});
  const su=$('swUtter');if(su)su.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();logCurrent();}});
  const pv=$('swPrev');if(pv)pv.onclick=swPrev;const nx=$('swNext');if(nx)nx.onclick=swNext;
  const _as=$('swAddSel');if(_as)_as.onchange=()=>{const v=_as.value;if(!v)return;const g2=G(),m2=M();if(!Array.isArray(g2.cols))g2.cols=gameCols(g2,m2).map(c=>c.name).filter(n=>n!==NOTES);if(v==='__new'){let nm=prompt('New column name');if(nm){nm=nm.trim().toUpperCase();if(nm){if(!m2.columns.some(c=>c.name===nm)){const ni=m2.columns.findIndex(c=>c.name===NOTES);const col={name:nm,hint:''};if(ni>=0)m2.columns.splice(ni,0,col);else m2.columns.push(col);}if(!g2.cols.includes(nm))g2.cols.push(nm);}}}else if(v.indexOf('col:')===0){const nm=v.slice(4);if(!g2.cols.includes(nm))g2.cols.push(nm);}if(typeof renderCols==='function')renderCols();if(typeof renderHead==='function')renderHead();renderBody();renderSwipe();scheduleSave();};
  wireSwFields(m,p);}
function wireSwFields(m,p){const box=$('swipeView');if(!box)return;
  box.querySelectorAll('.swselect[data-col]').forEach(sel=>{sel.onchange=e=>{const col=e.target.dataset.col;const v=e.target.value;if(v==='__add'){addTagToColumn(col,p);return;}if(v==='__type'){const ti=e.target.parentNode.querySelector('.swtype');if(ti){ti.style.display='';ti.focus();}return;}pushUndo();p[col]=v;if(p._prov&&p._prov[col])p._prov[col]='manual';p._flag=hasUnrec(p);swSync();};});
  box.querySelectorAll('.swtype').forEach(ti=>{ti.onchange=e=>{pushUndo();const col=e.target.dataset.col;p[col]=e.target.value;if(p._prov&&p._prov[col])p._prov[col]='manual';p._flag=hasUnrec(p);swSync();};ti.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}};});
  box.querySelectorAll('.swinput:not(.swtype)').forEach(inp=>{if(inp.id==='swUnrecVal')return;inp.oninput=e=>{p[e.target.dataset.col]=e.target.value;};inp.onchange=e=>{const col=e.target.dataset.col;p[col]=e.target.value;if(p._prov&&p._prov[col])p._prov[col]='manual';p._flag=hasUnrec(p);swSync();};});
  const us=$('swUnrecSel');if(us)us.onchange=e=>{const col=e.target.value;if(!col)return;pushUndo();const txt=String(p[UNREC]||'').trim();const cur=String(p[col]||'').trim();p[col]=cur?(cur+'; '+txt):txt;p[UNREC]='';p._flag=hasUnrec(p);swSync();};
  const uv=$('swUnrecVal');if(uv)uv.onchange=e=>{p[UNREC]=e.target.value;p._flag=hasUnrec(p);swSync();};
  const uc=$('swUnrecClear');if(uc)uc.onclick=()=>{pushUndo();p[UNREC]='';p._flag=hasUnrec(p);swSync();};}
function swSync(){renderNav();renderObj();renderBody();updateWarn();scheduleSave();}
const _stb=$('startTag');if(_stb)_stb.onclick=openSwipe;
(function(){const sv=$('swipeView');if(!sv)return;let tx=0,ty=0;sv.addEventListener('touchstart',e=>{const t=e.changedTouches[0];tx=t.clientX;ty=t.clientY;},{passive:true});sv.addEventListener('touchend',e=>{const t=e.changedTouches[0];const dx=t.clientX-tx,dy=t.clientY-ty;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)){if(dx<0)swNext();else swPrev();}},{passive:true});})();
document.addEventListener('keydown',e=>{if(!swipeOn)return;const a=document.activeElement;if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.tagName==='SELECT'))return;if(e.key==='ArrowLeft'){e.preventDefault();swPrev();}else if(e.key==='ArrowRight'){e.preventDefault();swNext();}});

/* ===== v7: analytics info tooltips ===== */
const TIPS={
 plays:"Run and pass plays from scrimmage in this scope. Kicks, punts and blank play-types aren\u2019t counted.",
 run:"Share of scrimmage plays tagged as Run.",
 pass:"Share of scrimmage plays tagged as Pass.",
 avg:"Average yards gained per scrimmage play (from the Gn/Ls column).",
 explosive:"Big plays: runs of 12+ yards or passes of 15+ yards, as a share of scrimmage plays.",
 bydown:"Run/pass mix, average gain and conversion rate on each down (1st\u20134th).",
 conv:"Plays that gained enough for a first down (gain \u2265 distance to go) or scored \u2014 shown as a % of attempts.",
 d3:"How 3rd downs are attacked \u2014 run/pass mix and conversion rate.",
 d3dist:"3rd downs grouped by yards to go: Short = 1\u20133, Medium = 4\u20136, Long = 7+.",
 d4:"4th-down go-for-it snaps (run or pass). Punts and field goals aren\u2019t included.",
 breakcol:"Run/pass mix and average gain for each value in the chosen column (e.g. by formation).",
 to:"Turnovers \u2014 times the ball was given to the opponent: interceptions plus fumbles lost.",
 toint:"Passes intercepted by the defense.",
 tofl:"Fumbles recovered by the defense \u2014 the ball was lost to the opponent.",
 tofr:"Fumbles recovered by your own team \u2014 not a turnover.",
 td:"Touchdowns scored on run/pass plays in this scope.",
 avgyds:"Average yards gained per run/pass play for this row (from the Gn/Ls column).",
 splitcol:"Visual run (green) vs pass share for this row.",
 defbreak:"Defensive effectiveness for each coverage / front / blitz / stunt: how well the call held the offense, plus TDs allowed and takeaways.",
 runstop:"Run stop effectiveness: share of run plays held under 3 yards on this call. Higher = more runs stuffed; lower = the offense ran on it.",
 passstop:"Pass stop effectiveness: share of pass plays held under 5 yards on this call. Higher = tighter coverage; lower = the offense threw on it.",
 explallow:"Explosive plays allowed: runs of 12+ or passes of 15+ yards, as a share of plays against this call.",
 tdallow:"Touchdowns allowed while in this coverage / front / blitz / stunt.",
 takeaway:"Takeaways forced on this call \u2014 interceptions plus fumbles lost by the offense.",
 motionsec:"Plays that carried a motion / shift tag: run-pass mix, average gain, TDs and explosive rate when the offense moved before the snap.",
 motionplays:"Run/pass plays with a motion tag, and what share of all plays used motion.",
 offplay:"Each offensive play call: how productive it was \u2014 average gain, explosive and TD rate, efficiency, turnovers, and the formations it came from.",
 tdpct:"Share of this play call's snaps that ended in a touchdown.",
 eff:"Efficiency: share of plays that hit the success line \u2014 runs of 3+ yards or passes of 5+ yards.",
 topform:"The three formations this play was run from most, with how often (as a % of this play's snaps).",
 redzone:"Run/pass snaps inside the opponent's 20-yard line (needs opponent yard line in the export).",
 rztd:"Share of red-zone snaps that ended in a touchdown.",
 xtab:"Cross-tab: pick any two fields (e.g. formation \u00d7 down) to see run% in each combination. The lopsided cells are the strongest tendencies to game-plan against."
};
function infoIcon(k){return '<span class="info" data-k="'+k+'" role="button" tabindex="0" aria-label="What is this?">i</span>';}
let _anTip=null;
function _ensureTip(){if(!_anTip){_anTip=document.createElement('div');_anTip.id='anTip';_anTip.style.display='none';document.body.appendChild(_anTip);}return _anTip;}
document.addEventListener('click',e=>{const ic=(e.target&&e.target.closest)?e.target.closest('.info'):null;const tip=_ensureTip();
  if(ic){e.stopPropagation();const k=ic.getAttribute('data-k');if(tip.style.display==='block'&&tip._k===k){tip.style.display='none';return;}tip.textContent=TIPS[k]||'';tip._k=k;tip.style.display='block';const r=ic.getBoundingClientRect();const tw=Math.min(264,window.innerWidth-24);tip.style.maxWidth=tw+'px';let left=r.left;if(left+tw>window.innerWidth-12)left=window.innerWidth-tw-12;if(left<12)left=12;tip.style.left=left+'px';tip.style.top=(r.bottom+8)+'px';return;}
  if(tip.style.display==='block')tip.style.display='none';});

/* ===== v6: staged home / subcategory navigation ===== */
let navScreen='home';
function pushNav(st){try{history.pushState(st,'');}catch(e){}}
function applyNav(st){st=st||{nav:'home'};if(typeof stopMic==='function')stopMic();if(st.nav==='sub'){if(st.side)side=st.side;navScreen='sub';swipeOn=false;applyAccent();renderScreen();}else if(st.nav==='work'){if(st.cat){active=st.cat;side=META[st.cat].side;lastSub[side]=st.cat;}navScreen='work';workView='tag';swipeOn=false;applyAccent();renderScreen();}else if(st.nav==='swipe'){if(st.cat){active=st.cat;side=META[st.cat].side;lastSub[side]=st.cat;}navScreen='work';workView='tag';swipeOn=true;applyAccent();renderScreen();}else{navScreen='home';swipeOn=false;applyAccent('offense');renderScreen();}}
function goHome(){navScreen='home';swipeOn=false;applyAccent('offense');renderScreen();pushNav({nav:'home'});}
function goSide(s){side=s;navScreen='sub';swipeOn=false;applyAccent();renderScreen();pushNav({nav:'sub',side:s});}
function openCat(k){active=k;side=META[k].side;lastSub[side]=k;navScreen='work';workView='tag';swipeOn=false;odkFilter='all';swOdk={O:true,D:true,K:true};applyAccent();renderScreen();pushNav({nav:'work',cat:k});}
function backToSub(){history.back();}
if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('popstate',function(e){applyNav(e.state);});
function renderScreen(){const h=$('homeScreen'),s=$('subScreen'),w=$('workArea');if(h)h.style.display=navScreen==='home'?'block':'none';if(s)s.style.display=navScreen==='sub'?'block':'none';if(w)w.style.display=navScreen==='work'?'block':'none';refreshAll();}
function renderHome(){const tally=ks=>ks.reduce((n,k)=>n+P[k].games.reduce((x,g)=>x+g.plays.length,0),0);const tpl=ks=>ks.filter(k=>P[k].master.uploaded).length;
  const oc=tally(ORDER.offense),dc=tally(ORDER.defense),ot=tpl(ORDER.offense),dt=tpl(ORDER.defense);
  const os=$('offStat'),ds=$('defStat');if(os)os.textContent=ot?(ot+'/2 set \u00b7 '+oc+' plays tagged'):'Not set up yet \u2014 start here';if(ds)ds.textContent=dt?(dt+'/2 set \u00b7 '+dc+' plays tagged'):'Not set up yet \u2014 start here';}
function renderSub(){const sm=SIDE[side];const cr=$('subCrumb');if(cr){cr.innerHTML='<span class="cz" id="subHomeLink">Home</span> / <b>'+esc(sm.label)+'</b>';const hl=$('subHomeLink');if(hl)hl.onclick=goHome;}
  const sh=$('subHead');if(sh)sh.innerHTML='<div class="subh-name">'+esc(sm.label)+'</div><div class="subh-desc">Choose what you\u2019re working on. Each keeps its own columns and learned terms.</div>';
  const box=$('subCards');if(!box)return;box.innerHTML='';
  ORDER[side].forEach(k=>{const me=META[k],m=P[k].master,games=P[k].games,plays=games.reduce((x,g)=>x+g.plays.length,0);
    const status=m.uploaded?('<span class="ok">\u2713 Template set</span> \u00b7 '+games.length+' game'+(games.length===1?'':'s')+' \u00b7 '+plays+' plays'):'<span class="todo">Needs a season template</span>';
    const desc=isScout(k)?(me.side==='offense'?"Scout an opponent\u2019s defense. Add a film session for each week.":"Scout an opponent\u2019s offense. Add a film session for each week."):(me.side==='offense'?"Self-scout your own offense \u2014 one game per week.":"Self-scout your own defense \u2014 one game per week.");
    const b=document.createElement('button');b.type='button';b.className='subcard';b.innerHTML='<div class="sub-tag">'+esc(me.pre)+'</div><div class="sub-name">'+esc(me.label)+'</div><div class="sub-desc">'+desc+'</div><div class="sub-stat">'+status+'</div><div class="sub-go">Open \u2192</div>';b.onclick=()=>openCat(k);box.appendChild(b);});}
function renderCrumbs(){const el=$('workCrumbs');if(!el)return;const sm=SIDE[side],me=META[active];
  el.innerHTML='<button class="backbtn" id="wBack" type="button">\u2190 '+esc(sm.label)+'</button><span class="crumbtxt"><span class="cz" id="cHome">Home</span> / <span class="cz" id="cSide">'+esc(sm.label)+'</span> / <b>'+esc(me.label)+'</b></span>';
  const wb=$('wBack');if(wb)wb.onclick=backToSub;const ch=$('cHome');if(ch)ch.onclick=goHome;const cs=$('cSide');if(cs)cs.onclick=()=>goSide(side);}
const _cOff=$('cardOff');if(_cOff)_cOff.onclick=()=>goSide('offense');
const _cDef=$('cardDef');if(_cDef)_cDef.onclick=()=>goSide('defense');
const _sBack=$('subBack');if(_sBack)_sBack.onclick=()=>history.back();

/* ===== v10: two-coach live sync (Firebase Realtime DB, no SDK) =====
 * One coach tags film; another watches and fixes tags from their own phone.
 * Design: every field change becomes a small timestamped "op" pushed to
 * /snapcount/<code>/ops; a full snapshot lives at /snapcount/<code>/state and
 * is refreshed only when structure changes (new game, columns, tags). All
 * devices listen on one SSE stream; the initial event on every (re)connect
 * carries the whole node, which is the catch-up. Merging is last-write-wins
 * PER FIELD via per-play _syncTs, so two coaches editing different plays (or
 * different fields) never clobber each other. The local view state \u2014 cursor,
 * active game, side, per-coach settings \u2014 is never adopted from remote, and
 * nothing pops up or re-renders under an active recording. */
const SYNCKEY='snapcount_sync_v1',DEVKEY='snapcount_device',PENDKEY='snapcount_sync_pending';
let syncCfg={enabled:false,url:'',code:''},deviceId='',_es=null,_syncStatus='off';
let _syncShadow={},_seenOps={},_pending=[],_lastStructHash='',_snapTimer=null,_flushing=false,_uidN=0;
let _syncDeferred=[],_syncNeedsRefresh=false,_statsRerenderAt=0,_esRetryTimer=null;
const SYNC_TEXT={off:'',connecting:'Connecting\u2026',catchup:'Catching up\u2026',connected:'Connected',receiving:'Live \u2014 tags coming in',reconnecting:'Reconnecting\u2026',offline:'Offline \u2014 saved here, will catch up',blocked:'Sync blocked \u2014 check your database rules',badurl:'That web address doesn\u2019t look right',nosse:'Live sync isn\u2019t supported in this browser'};
let _ts_last=0;function nowTs(){const t=Date.now();_ts_last=Math.max(_ts_last+1,t);return _ts_last;}
function loadSyncCfg(){try{const r=localStorage.getItem(SYNCKEY);if(r)syncCfg=Object.assign(syncCfg,JSON.parse(r));}catch(e){}try{deviceId=localStorage.getItem(DEVKEY)||'';}catch(e){}if(!deviceId){deviceId='d'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);try{localStorage.setItem(DEVKEY,deviceId);}catch(e){}}try{const p=localStorage.getItem(PENDKEY);if(p)_pending=JSON.parse(p)||[];}catch(e){}}
function saveSyncCfg(){try{localStorage.setItem(SYNCKEY,JSON.stringify({enabled:syncCfg.enabled,url:syncCfg.url,code:syncCfg.code}));}catch(e){}}
function syncOn(){return !!(syncCfg.enabled&&syncCfg.url&&syncCfg.code);}
function teamBase(){return syncCfg.url.replace(/\/+$/,'')+'/snapcount/'+encodeURIComponent(syncCfg.code);}
function teamRef(){return teamBase()+'.json';}
function stateRef(){return teamBase()+'/state.json';}
function opsRef(){return teamBase()+'/ops.json';}
function setSyncStatus(key){_syncStatus=key;const txt=SYNC_TEXT[key]!==undefined?SYNC_TEXT[key]:key;const s=$('syncStat');if(s)s.textContent=txt||'Off';
  const b=$('syncBadge');if(!b)return;
  if(!syncOn()||key==='off'){b.style.display='none';b.textContent='';b.className='';return;}
  const live=(key==='connected'||key==='receiving');
  b.className='hsyncbadge '+(live?'live':'waiting');b.style.display='inline-flex';
  b.innerHTML='<span class="hd"></span>'+esc(txt);}
/* ---- identity: every play gets a stable uid so edits target the right play on every device ---- */
function ensureUids(){Object.keys(coaches).forEach(cid=>{const c=coaches[cid];Object.keys(c.P||{}).forEach(cat=>{(c.P[cat].games||[]).forEach(g=>{(g.plays||[]).forEach(p=>{if(!p._uid)p._uid='u'+Date.now().toString(36)+(_uidN++).toString(36)+Math.random().toString(36).slice(2,6);});});});});}
function gameKey(g){return g.week+'|'+g.name;}
function playFields(p){const out={};Object.keys(p).forEach(k=>{if(k[0]!=='_')out[k]=p[k];});return out;}
function buildShadow(){const sh={};Object.keys(coaches).forEach(cid=>{const c=coaches[cid];Object.keys(c.P||{}).forEach(cat=>{(c.P[cat].games||[]).forEach(g=>{const gk=gameKey(g);(g.plays||[]).forEach(p=>{if(p._uid)sh[cid+'|'+cat+'|'+gk+'|'+p._uid]=playFields(p);});});});});_syncShadow=sh;}
function structHash(){try{return JSON.stringify(Object.keys(coaches).sort().map(cid=>{const c=coaches[cid];return [cid,c.name,Object.keys(c.P||{}).sort().map(cat=>{const P=c.P[cat];return [cat,(P.master.columns||[]).map(x=>x.name),Object.keys(P.master.known||{}).sort().map(k=>k+':'+(P.master.known[k]||[]).length),(P.vocab||'').length,(P.games||[]).map(g=>[g.week,g.name,!!g.uploaded,(g.plays||[]).length])];})];}));}catch(e){return '';}}
/* ---- outgoing: diff current plays against the shadow, emit ops ---- */
function persistPending(){try{localStorage.setItem(PENDKEY,JSON.stringify(_pending.slice(-2000)));}catch(e){}}
function sendOp(op){_pending.push(op);persistPending();flushPending();}
async function flushPending(){if(_flushing||!syncOn()||!_pending.length)return;_flushing=true;
  try{while(_pending.length){const op=_pending[0];const r=await fetch(opsRef(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(op)});if(!r.ok)throw new Error('http '+r.status);_pending.shift();persistPending();}
    if(_syncStatus==='offline')setSyncStatus('connected');
  }catch(e){setSyncStatus('offline');}
  _flushing=false;}
function diffAndEmit(){const stillHere={};Object.keys(coaches).forEach(cid=>{const c=coaches[cid];Object.keys(c.P||{}).forEach(cat=>{(c.P[cat].games||[]).forEach(g=>{const gk=gameKey(g);(g.plays||[]).forEach(p=>{if(!p._uid)return;const key=cid+'|'+cat+'|'+gk+'|'+p._uid;stillHere[key]=1;const entry=_syncShadow[key];
  if(!entry){_syncShadow[key]=playFields(p);return;} // brand-new play: the snapshot covers it
  const cols={};Object.keys(entry).forEach(k=>cols[k]=1);Object.keys(p).forEach(k=>{if(k[0]!=='_')cols[k]=1;});
  Object.keys(cols).forEach(col=>{const cur=String(p[col]??''),old=String(entry[col]??'');if(cur===old)return;
    const ts=nowTs();(p._syncTs=p._syncTs||{})[col]=ts;entry[col]=p[col];
    sendOp({cid,cat,gk,uid:p._uid,col,v:cur,ts,d:deviceId});});});});});});
  // plays that vanished locally -> deletion ops + tombstones so they don't come back
  Object.keys(_syncShadow).forEach(key=>{if(stillHere[key])return;const parts=key.split('|');if(parts.length<4)return;
    const [cid,cat]=parts;const uid=parts[parts.length-1];const gk=parts.slice(2,-1).join('|');
    delete _syncShadow[key];const ts=nowTs();
    const P=coaches[cid]&&coaches[cid].P&&coaches[cid].P[cat];const g=P&&(P.games||[]).find(x=>gameKey(x)===gk);
    if(g)(g._tomb=g._tomb||{})[uid]=ts;
    sendOp({cid,cat,gk,uid,del:1,ts,d:deviceId});});}
function syncOnSave(){if(!syncOn())return;try{ensureUids();diffAndEmit();const h=structHash();if(h!==_lastStructHash){_lastStructHash=h;scheduleSnapshot();}}catch(e){}}
function scheduleSnapshot(){clearTimeout(_snapTimer);_snapTimer=setTimeout(pushSnapshot,3500);}
async function pushSnapshot(){if(!syncOn())return;clearTimeout(_snapTimer);_snapTimer=null;
  try{const r=await fetch(stateRef(),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:serialize(),ts:nowTs(),device:deviceId})});if(!r.ok)throw new Error('http '+r.status);
    if(_syncStatus==='offline')setSyncStatus('connected');pruneSeenOps();
  }catch(e){setSyncStatus('offline');}}
async function pruneSeenOps(){try{const cutoff=Date.now()-5*60*1000;const dead=Object.keys(_seenOps).filter(id=>_seenOps[id]<cutoff).slice(0,400);if(!dead.length)return;
  const body={};dead.forEach(id=>{body[id]=null;});
  await fetch(opsRef(),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  dead.forEach(id=>{delete _seenOps[id];});}catch(e){}}
/* ---- incoming: apply ops without ever disturbing an active recording ---- */
function findOpTarget(op){const c=coaches[op.cid];const P=c&&c.P&&c.P[op.cat];if(!P)return null;
  const g=(P.games||[]).find(x=>gameKey(x)===op.gk);if(!g)return null;
  const idx=(g.plays||[]).findIndex(p=>p._uid===op.uid);return {g,idx,play:idx>=0?g.plays[idx]:null};}
function opTargetsCurrentPlay(op){if(op.cid!==activeCoach||op.cat!==active)return false;const g=G();if(!g||gameKey(g)!==op.gk)return false;const cur=g.plays[g.cursor];return !!(cur&&cur._uid===op.uid);}
function applyOp(op){if((typeof listening!=='undefined'&&listening)||(typeof parsing!=='undefined'&&parsing)){if(op.del||opTargetsCurrentPlay(op)){_syncDeferred.push(op);return;}}applyOpNow(op);}
function applyOpNow(op){const t=findOpTarget(op);if(!t)return;const {g,idx,play}=t;
  if(op.del){(g._tomb=g._tomb||{})[op.uid]=op.ts;if(idx>=0){g.plays.splice(idx,1);delete _syncShadow[op.cid+'|'+op.cat+'|'+op.gk+'|'+op.uid];if(g.cursor>=g.plays.length)g.cursor=Math.max(0,g.plays.length-1);}syncUiAfterOp(op,g,-1);scheduleSave();return;}
  if(!play)return;
  const ts=(play._syncTs&&play._syncTs[op.col])||0;if(op.ts<=ts)return;
  play[op.col]=op.v;(play._syncTs=play._syncTs||{})[op.col]=op.ts;
  if(typeof hasUnrec==='function')play._flag=hasUnrec(play);
  const key=op.cid+'|'+op.cat+'|'+op.gk+'|'+op.uid;if(_syncShadow[key])_syncShadow[key][op.col]=op.v;else _syncShadow[key]=playFields(play);
  syncUiAfterOp(op,g,idx);scheduleSave();}
function syncUiAfterOp(op,g,idx){if(op.cid!==activeCoach||op.cat!==active)return;const cur=G();if(!cur||cur!==g)return;
  const safe=!((typeof listening!=='undefined'&&listening)||(typeof parsing!=='undefined'&&parsing));
  if(typeof swipeOn!=='undefined'&&swipeOn){if(idx===g.cursor&&safe&&!(document.activeElement&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)))renderSwipe();return;}
  if(op.del){if(safe&&!(document.activeElement&&document.activeElement.tagName==='INPUT')){renderBody();renderNav();renderObj();updateWarn();}else _syncNeedsRefresh=true;return;}
  document.querySelectorAll('#body input[data-c]').forEach(inp=>{if(+inp.dataset.ri===idx&&inp.dataset.c===op.col&&inp!==document.activeElement){inp.value=op.v;const td=inp.closest('td');if(td){td.classList.remove('cellsync');void td.offsetWidth;td.classList.add('cellsync');}}});
  if(idx===g.cursor&&safe){renderObj();updateWarn();}
  renderNav();updateDriveBars();
  if(typeof pageView!=='undefined'&&pageView==='stats'&&Date.now()-_statsRerenderAt>1200){_statsRerenderAt=Date.now();renderQuickStats();}}
setInterval(()=>{const busy=(typeof listening!=='undefined'&&listening)||(typeof parsing!=='undefined'&&parsing);if(busy)return;
  if(_syncDeferred.length){const q=_syncDeferred.splice(0);q.forEach(applyOpNow);}
  if(_syncNeedsRefresh&&!(document.activeElement&&/INPUT|TEXTAREA/.test(document.activeElement.tagName))){_syncNeedsRefresh=false;if(navScreen==='work')refreshAll();else renderScreen();}},900);
function applyRemoteOps(map){const ids=Object.keys(map||{}).filter(id=>map[id]&&!_seenOps[id]);
  ids.sort((a,b)=>(map[a].ts||0)-(map[b].ts||0));
  let any=false;ids.forEach(id=>{const op=map[id];_seenOps[id]=op.ts||1;if(op.d!==deviceId){applyOp(op);any=true;}});
  return any;}
/* ---- snapshot merge: adopt remote structure, keep every newer local field and ALL local view state ---- */
function coachHasData(c){return Object.keys(c.P||{}).some(cat=>{const P=c.P[cat];return (P.master&&P.master.uploaded)||(P.games||[]).length;});}
function mergeRemoteState(remote){if(!remote||!remote.coaches)return;ensureUids();
  const localHadData=Object.keys(coaches).some(cid=>coachHasData(coaches[cid]));
  const merged=remote.coaches;
  Object.keys(merged).forEach(cid=>{const rc=merged[cid],lc=coaches[cid];if(!rc.P)rc.P=freshP();if(!lc)return;
    rc.side=lc.side;rc.active=lc.active;rc.lastSub=lc.lastSub;rc.settings=lc.settings;rc.tutorialSeen=lc.tutorialSeen;
    Object.keys(rc.P).forEach(cat=>{const rcat=rc.P[cat],lcat=lc.P&&lc.P[cat];if(!lcat)return;
      rcat.ag=lcat.ag;
      (rcat.games||[]).forEach(rg=>{const lg=(lcat.games||[]).find(x=>x.week===rg.week&&x.name===rg.name);if(!lg)return;
        rg.cursor=lg.cursor;rg._tomb=Object.assign({},lg._tomb,rg._tomb);
        const rPlays=rg.plays||[],lPlays=lg.plays||[];
        for(let i=0;i<rPlays.length;i++){const rp=rPlays[i];let lp=null;
          if(rp._uid)lp=lPlays.find(x=>x._uid===rp._uid)||null;
          if(!lp&&lPlays[i]&&(!lPlays[i]._uid||!rp._uid))lp=lPlays[i];
          if(!lp)continue;
          if(!rp._uid&&lp._uid)rp._uid=lp._uid;
          const lts=lp._syncTs||{},rts=rp._syncTs||{};
          const cols={};Object.keys(lp).forEach(k=>{if(k[0]!=='_')cols[k]=1;});Object.keys(rp).forEach(k=>{if(k[0]!=='_')cols[k]=1;});
          Object.keys(cols).forEach(col=>{if((lts[col]||0)>(rts[col]||0)){rp[col]=lp[col];(rp._syncTs=rp._syncTs||{})[col]=lts[col];}});
          if(typeof hasUnrec==='function')rp._flag=hasUnrec(rp);}
        const tomb=rg._tomb||{};
        for(let i=rPlays.length-1;i>=0;i--){if(rPlays[i]._uid&&tomb[rPlays[i]._uid])rPlays.splice(i,1);}
        const rU={};rPlays.forEach(p=>{if(p._uid)rU[p._uid]=1;});
        lPlays.forEach((lp,i)=>{if(lp._uid&&!rU[lp._uid]&&!tomb[lp._uid]&&i>=rPlays.length)rPlays.push(lp);});
        if(rg.cursor>=rPlays.length)rg.cursor=Math.max(0,rPlays.length-1);});
      (lcat.games||[]).forEach(lg=>{if(!(rcat.games||[]).some(x=>x.week===lg.week&&x.name===lg.name))rcat.games.push(lg);});
      if(rcat.ag>=(rcat.games||[]).length)rcat.ag=(rcat.games||[]).length-1;});});
  Object.keys(coaches).forEach(cid=>{if(!merged[cid]){if(coachHasData(coaches[cid])||localHadData)merged[cid]=coaches[cid];}});
  const keepActive=(localHadData&&merged[activeCoach])?activeCoach:((remote.activeCoach&&merged[remote.activeCoach])?remote.activeCoach:(merged[activeCoach]?activeCoach:Object.keys(merged)[0]));
  coaches=merged;loadCoach(keepActive);
  _lastStructHash=structHash();
  const busy=(typeof listening!=='undefined'&&listening)||(typeof parsing!=='undefined'&&parsing);
  if(busy||(document.activeElement&&/INPUT|TEXTAREA/.test(document.activeElement.tagName)))_syncNeedsRefresh=true;
  else if(navScreen==='work')refreshAll();else renderScreen();
  scheduleSave();}
/* ---- the one SSE stream: first event on every (re)connect is the catch-up ---- */
function handleCloud(ev){let msg;try{msg=JSON.parse(ev.data);}catch(e){return;}if(!msg||typeof msg.path!=='string')return;
  const path=msg.path,data=msg.data;
  try{
  if(path==='/'){
    if(data===null){ensureUids();buildShadow();_lastStructHash=structHash();pushSnapshot();setSyncStatus('connected');return;}
    if(typeof data.data==='string'){if(data.device!==deviceId){try{mergeRemoteState(JSON.parse(data.data));}catch(e){}}ensureUids();buildShadow();_lastStructHash=structHash();pushSnapshot();setSyncStatus('connected');return;}
    setSyncStatus('catchup');
    const st=data.state;
    if(st&&typeof st.data==='string'&&st.device!==deviceId){try{mergeRemoteState(JSON.parse(st.data));}catch(e){}}
    ensureUids();buildShadow();_lastStructHash=structHash();
    if(data.ops)applyRemoteOps(data.ops);
    if(!st)pushSnapshot();
    flushPending();setSyncStatus('connected');return;}
  if(path.indexOf('/ops/')===0){const id=path.slice(5);if(!id||id.indexOf('/')>=0)return;
    if(data===null){delete _seenOps[id];return;}
    if(_seenOps[id])return;_seenOps[id]=data.ts||1;
    if(data.d!==deviceId){applyOp(data);setSyncStatus('receiving');}
    return;}
  if(path==='/ops'){if(data){Object.keys(data).forEach(id=>{if(data[id]===null)delete _seenOps[id];});const live={};Object.keys(data).forEach(id=>{if(data[id])live[id]=data[id];});if(applyRemoteOps(live))setSyncStatus('receiving');}return;}
  if(path==='/state'){if(data&&typeof data.data==='string'&&data.device!==deviceId){try{mergeRemoteState(JSON.parse(data.data));ensureUids();buildShadow();}catch(e){}}return;}
  }catch(e){}}
function cloudConnect(){cloudDisconnect();if(!syncOn()){setSyncStatus('off');return;}
  if(typeof EventSource==='undefined'){setSyncStatus('nosse');return;}
  setSyncStatus('connecting');
  try{_es=new EventSource(teamRef());}catch(e){setSyncStatus('badurl');return;}
  _es.addEventListener('put',handleCloud);_es.addEventListener('patch',handleCloud);
  _es.addEventListener('cancel',()=>setSyncStatus('blocked'));
  _es.addEventListener('auth_revoked',()=>{setSyncStatus('reconnecting');cloudConnect();});
  _es.onerror=()=>{setSyncStatus('reconnecting');
    if(_es&&_es.readyState===2){clearTimeout(_esRetryTimer);_esRetryTimer=setTimeout(cloudConnect,6000);}};}
function cloudDisconnect(){if(_es){try{_es.close();}catch(e){}_es=null;}clearTimeout(_esRetryTimer);}
window.addEventListener('online',()=>{if(syncOn()){flushPending();if(!_es||_es.readyState===2)cloudConnect();}});
function renderSyncPanel(){const p=$('syncPanel');if(!p)return;const c=syncCfg;
  p.innerHTML='<div class="srow"><label>Database web address (from Firebase)</label><input id="syncUrl" type="text" placeholder="https://yourteam-default-rtdb.firebaseio.com" value="'+esc(c.url||'')+'"/></div>'
   +'<div class="srow"><label>Team code \u2014 like a shared password</label><input id="syncCode" type="text" placeholder="e.g. eagles-2026-x7k9" value="'+esc(c.code||'')+'"/></div>'
   +'<div class="srow chk"><label><input type="checkbox" id="syncEnable" '+(c.enabled?'checked':'')+'/> Turn on live team sync on this device</label></div>'
   +'<div class="sbtns"><button id="syncSave">Save &amp; connect</button><button id="syncOff">Turn off</button></div>'
   +'<div class="sstat" id="syncStat">'+esc(SYNC_TEXT[_syncStatus]||'Off')+'</div>'
   +'<div class="snote">Every phone or computer with this address and team code shares one live copy of your tags \u2014 one coach can tag film while another watches the tags come in and fixes any of them from their own phone, without interrupting. If the Wi-Fi drops, keep working: changes are saved on each device and catch up on their own. One-time setup: create a free Firebase project, add a <b>Realtime Database</b>, set its rules to test mode, and paste the database web address above. Treat the team code like a password \u2014 anyone who has both can see and change your tags.</div>';
  $('syncSave').onclick=()=>{syncCfg.url=$('syncUrl').value.trim();syncCfg.code=$('syncCode').value.trim();syncCfg.enabled=$('syncEnable').checked;saveSyncCfg();ensureUids();buildShadow();_lastStructHash='';_seenOps={};cloudConnect();renderSyncPanel();};
  $('syncOff').onclick=()=>{syncCfg.enabled=false;saveSyncCfg();cloudDisconnect();setSyncStatus('off');renderSyncPanel();};}
function showSyncPanel(){const p=$('syncPanel');if(!p)return;if(p.style.display==='block'){p.style.display='none';return;}renderSyncPanel();p.style.display='block';}
const _bsync=$('btnSync');if(_bsync)_bsync.onclick=showSyncPanel;

/* ---- sign-in screen ---- */
let authMode='in';
function authShow(msg,good){const m=$('authMsg');if(!m)return;
  if(!msg){m.style.display='none';m.textContent='';return;}
  m.textContent=msg;m.className='authmsg'+(good?' good':'');m.style.display='block';}
function authRender(){
  const isNew=authMode==='new';
  $('authTag').textContent=isNew?'Create your account to get started.':'Sign in to pick up where you left off.';
  $('authNewFields').style.display=isNew?'block':'none';
  $('authGo').textContent=isNew?'Create account':'Sign in';
  $('authSwitch').textContent=isNew?'I already have an account':'Create an account';
  $('authPass').setAttribute('autocomplete',isNew?'new-password':'current-password');
  authShow('');}
function showAuthScreen(){const el=$('authScreen');if(el){el.style.display='flex';authRender();}}
function hideAuthScreen(){const el=$('authScreen');if(el)el.style.display='none';}

async function authSubmit(){
  if(acctBusy)return;
  const email=($('authEmail').value||'').trim();
  const pass=$('authPass').value||'';
  if(!email||!pass){authShow('Please fill in your email and password.');return;}
  acctBusy=true;$('authGo').disabled=true;authShow('');
  const prev=$('authGo').textContent;$('authGo').textContent='Just a moment…';
  try{
    const r=authMode==='new'
      ? await acctSignUp(email,pass,($('authTeam').value||'').trim(),$('authKind').value)
      : await acctSignIn(email,pass);
    if(!r.ok){authShow(r.message);return;}
    hideAuthScreen();
    await startApp();
  }finally{acctBusy=false;$('authGo').disabled=false;$('authGo').textContent=prev;}
}

/* Wired defensively: these controls only exist in the hosted build, and the
   same file also runs with no account layer at all. */
(function(){
  const go=$('authGo');if(!go)return;
  go.onclick=authSubmit;
  const submitOnEnter=e=>{if(e.key==='Enter'){e.preventDefault();authSubmit();}};
  $('authEmail').addEventListener('keydown',submitOnEnter);
  $('authPass').addEventListener('keydown',submitOnEnter);
  $('authSwitch').onclick=()=>{authMode=(authMode==='new')?'in':'new';authRender();};
  $('authForgot').onclick=async()=>{
    const email=($('authEmail').value||'').trim();
    if(!email){authShow('Enter your email above first, then tap Forgot password.');return;}
    const r=await acctResetPassword(email);authShow(r.message,true);};
})();

/* A lapsed subscription is stated plainly and permanently, rather than only
   appearing at the moment a save fails. Reading and exporting still work. */
function updateSubBanner(){
  let b=$('subBanner');
  if(!acctOn()||!acctSignedIn()||acctCanWrite()){if(b)b.style.display='none';return;}
  if(!b){const bar=document.querySelector('.databar');if(!bar)return;
    b=document.createElement('div');b.id='subBanner';b.className='subbanner';
    bar.parentNode.insertBefore(b,bar.nextSibling);}
  const st=acctOrg&&acctOrg.status;
  b.textContent=(st==='past_due')
    ? 'There’s a problem with your payment, so new changes aren’t being saved. Everything you’ve already tagged is safe and can still be exported.'
    : 'Your subscription has ended, so new changes aren’t being saved. Everything you’ve already tagged is safe and can still be exported.';
  b.style.display='block';}

/* The original boot sequence, unchanged, now reachable either straight away
   (no account layer) or after signing in. */
async function startApp(){
  await bootLoad();
  applyDefaultMode();applySettings();navScreen='home';applyAccent('offense');renderScreen();
  try{history.replaceState({nav:'home'},'');}catch(e){}
  setSaveStatus(acctOn()?'Saved to your account':(DESKTOP?'Auto-saving to disk':'Auto-saving in this browser'));
  updateSubBanner();
  loadSyncCfg();
  if(syncOn()){ensureUids();buildShadow();_lastStructHash=structHash();cloudConnect();}
  if(freshStart)showWelcome();
}

/* With no service configured this is the same start it has always been. */
if(!acctOn()){startApp();}
else{
  loadStoredSession();
  if(acctSignedIn()){
    /* Returning coach: no sign-in screen, straight back to work. If the saved
       session turns out to be stale, acctLoad clears it and we ask again. */
    startApp().then(()=>{if(!acctSignedIn()){hideAuthScreen();showAuthScreen();}});
  }else{showAuthScreen();}
}

