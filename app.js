(function(){
var R=document.documentElement,$=function(s){return document.querySelector(s)},$$=function(s){return [].slice.call(document.querySelectorAll(s))};
var P={standard:{fs:20,lh:'1.75',w:'64ch',font:'serif',hl:false,ls:false,focus:false},
       focus:{fs:22,lh:'2.05',w:'52ch',font:'sans',hl:true,ls:true,focus:true}};
var S=Object.assign({profile:'standard',theme:null,rm:false},P.standard);
try{var sv=JSON.parse(localStorage.getItem('readable-v1')||'null');if(sv)Object.assign(S,sv)}catch(e){}
var ps=$$('#reader p'),idx=0,speaking=false,fonts={serif:'var(--f-serif)',sans:'var(--f-sans)',lexend:'var(--f-lexend)'};
function save(){try{localStorage.setItem('readable-v1',JSON.stringify(S))}catch(e){}}
function sysDark(){return window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches}
function apply(){
  R.style.setProperty('--fs',S.fs+'px');R.style.setProperty('--lh',S.lh);R.style.setProperty('--measure',S.w);
  R.style.setProperty('--ls',S.ls?'.04em':'0em');R.style.setProperty('--read',fonts[S.font]);
  if(S.theme)R.dataset.theme=S.theme;
  R.dataset.focus=S.profile==='focus'?'on':'off';R.dataset.hl=S.hl?'on':'off';R.dataset.motion=S.rm?'reduce':'';
  $('#sz').textContent=S.fs;
  $$('[data-profile]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.profile===S.profile)});
  $$('[data-set]').forEach(function(b){var k=b.dataset.set,cur=k==='theme'?(S.theme||(sysDark()?'dark':'light')):S[k];b.setAttribute('aria-pressed',String(cur)===b.dataset.val)});
  $$('[data-tog]').forEach(function(b){b.setAttribute('aria-pressed',!!S[b.dataset.tog])});
}
function mark(){ps.forEach(function(p,i){p.classList.toggle('active',i===idx);p.classList.toggle('speaking',speaking&&i===idx)});
  $('#pos').textContent='Paragraph '+(idx+1)+' of '+ps.length;$('#prog').style.width=((idx+1)/ps.length*100)+'%'}
function go(i,scroll){idx=Math.max(0,Math.min(ps.length-1,i));mark();if(scroll!==false)ps[idx].scrollIntoView({block:'center'})}
document.addEventListener('click',function(e){
  var b=e.target.closest('button,p');if(!b)return;
  if(b.dataset.profile){S.profile=b.dataset.profile;var q=P[S.profile];for(var k in q)if(k!=='focus')S[k]=q[k];save();apply();return}
  if(b.dataset.size){S.fs=Math.max(16,Math.min(32,S.fs+ +b.dataset.size));save();apply();return}
  if(b.dataset.set){S[b.dataset.set]=b.dataset.set==='theme'?b.dataset.val:b.dataset.val;save();apply();return}
  if(b.dataset.tog){S[b.dataset.tog]=!S[b.dataset.tog];save();apply();return}
  if(b.tagName==='P'&&b.closest('#reader')){go(ps.indexOf(b),false);return}
});
// definitions
var pop=$('#pop'),cur='';
$$('.term').forEach(function(t){t.addEventListener('click',function(e){e.stopPropagation();
  var r=t.getBoundingClientRect();cur=t.textContent;$('#pw').textContent=cur;$('#pd').textContent=t.dataset.def;
  pop.style.left=Math.max(16,Math.min(innerWidth-316,r.left))+'px';
  var below=r.bottom+10+150<innerHeight;pop.style.top=(below?r.bottom+10:Math.max(12,r.top-150))+'px';pop.classList.add('on')})});
document.addEventListener('click',function(e){if(!e.target.closest('#pop'))pop.classList.remove('on')});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){pop.classList.remove('on');side(false)}
  if(e.target.closest('input,textarea'))return;
  if(e.key==='ArrowDown'||e.key==='j'){e.preventDefault();go(idx+1)}if(e.key==='ArrowUp'||e.key==='k'){e.preventDefault();go(idx-1)}});
// speech
var tts=window.speechSynthesis;
function say(text,done){if(!tts)return;tts.cancel();var u=new SpeechSynthesisUtterance(text);u.rate=.92;u.onend=done;tts.speak(u)}
function setPlay(on){speaking=on;$('#pi').setAttribute('href',on?'#pause':'#play');$('#play').setAttribute('aria-label',on?'Pause reading':'Read aloud');$('#st').textContent=on?'Reading aloud':'Read aloud';mark()}
function readFrom(){setPlay(true);ps[idx].scrollIntoView({block:'center'});
  say(ps[idx].textContent,function(){if(!speaking)return;if(idx<ps.length-1){idx++;readFrom()}else setPlay(false)})}
$('#play').addEventListener('click',function(){if(!tts){$('#st').textContent='Not supported here';return}
  if(speaking){setPlay(false);tts.cancel()}else readFrom()});
$('#ps').addEventListener('click',function(){say(cur+'. '+$('#pd').textContent)});
$('#next').addEventListener('click',function(){go(idx+1);if(speaking)readFrom()});
$('#prev').addEventListener('click',function(){go(idx-1);if(speaking)readFrom()});
// sheet
function side(o){$('#side').classList.toggle('open',o);$('#scrim').classList.toggle('on',o)}
$('#open').addEventListener('click',function(){side(true)});$('#close').addEventListener('click',function(){side(false)});$('#scrim').addEventListener('click',function(){side(false)});
apply();mark();
})();