(function(){
var R=document.documentElement,$=function(s){return document.querySelector(s)},$$=function(s){return [].slice.call(document.querySelectorAll(s))};
var P={standard:{fs:20,lh:'1.75',w:'64ch',font:'serif',hl:false,ls:false,focus:false},
       focus:{fs:22,lh:'2.05',w:'52ch',font:'sans',hl:true,ls:true,focus:true}};
var S=Object.assign({profile:'standard',theme:null,rm:false,profileId:null},P.standard);
var ps=$$('#reader p'),idx=0,speaking=false,profiles=[],persistTimer=null;
var sentences=[],totalWords=0,currentSentence=0,activeWord=null,activeSentence=null,paused=false,pausePending=false,resumePending=false,pausedNextSentence=null,playbackId=0,finished=false,seekOffset=null;
var detectedLanguage='en-IN',documentLanguages=['en-IN'],speechVoices=[];
var extraSettings={word_spacing:0,high_contrast:0,simplify_enabled:0,glossary_enabled:1};
var fonts={serif:'var(--f-serif)',sans:'var(--f-sans)',lexend:'var(--f-lexend)'};
function settingsForApi(){
  return {font_family:S.font,font_size:S.fs,line_spacing:parseFloat(S.lh),letter_spacing:S.ls?0.04:0,
    word_spacing:extraSettings.word_spacing,line_width:parseInt(S.w,10),contrast_theme:S.theme,
    high_contrast:extraSettings.high_contrast,line_focus:S.hl?1:0,
    simplify_enabled:extraSettings.simplify_enabled,glossary_enabled:extraSettings.glossary_enabled};
}
function save(){
  if(!S.profileId)return;
  clearTimeout(persistTimer);
  persistTimer=setTimeout(function(){
    fetch('/api/profiles/'+S.profileId,{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({settings:settingsForApi()})}).then(function(r){
      if(!r.ok)return r.json().then(function(d){throw new Error(d.error||'Unable to save settings')});
      $('#settings-status').textContent='Your settings are saved to your account.';
    }).catch(function(e){$('#settings-status').textContent='Settings could not be saved: '+e.message});
  },180);
}
function sysDark(){return window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches}
function apply(){
  R.style.setProperty('--fs',S.fs+'px');R.style.setProperty('--lh',S.lh);R.style.setProperty('--measure',S.w);
  R.style.setProperty('--ls',S.ls?'.04em':'0em');R.style.setProperty('--read',fonts[S.font]);
  if(S.theme)R.dataset.theme=S.theme;else delete R.dataset.theme;
  R.dataset.focus=S.profile==='focus'?'on':'off';R.dataset.hl=S.hl?'on':'off';R.dataset.motion=S.rm?'reduce':'';
  $('#sz').textContent=S.fs;
  $$('[data-profile]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.profileId?String(b.dataset.profileId)===String(S.profileId):b.dataset.profile===S.profile)});
  $$('[data-set]').forEach(function(b){var k=b.dataset.set,cur=k==='theme'?(S.theme||(sysDark()?'dark':'light')):S[k];b.setAttribute('aria-pressed',String(cur)===b.dataset.val)});
  $$('[data-tog]').forEach(function(b){b.setAttribute('aria-pressed',!!S[b.dataset.tog])});
}
function loadProfile(profile){
  var x=profile.settings;
  extraSettings={word_spacing:x.word_spacing,high_contrast:x.high_contrast,
    simplify_enabled:x.simplify_enabled,glossary_enabled:x.glossary_enabled};
  S.profileId=profile.id;
  S.profile=profile.name==='Focus Reader'?'focus':(profile.name==='Standard Reader'?'standard':'custom');
  S.fs=x.font_size;S.lh=String(x.line_spacing);S.w=x.line_width+'ch';S.font=x.font_family;
  S.ls=Number(x.letter_spacing)>0;S.theme=x.contrast_theme||null;S.hl=!!x.line_focus;
  apply();
}
function renderCustomProfiles(){
  $$('#profiles [data-custom-row]').forEach(function(b){b.remove()});
  profiles.filter(function(p){return p.name!=='Standard Reader'&&p.name!=='Focus Reader'}).forEach(function(p){
    var row=document.createElement('div');row.className='profile-custom-row';row.dataset.customRow='true';
    var b=document.createElement('button');b.type='button';b.className='prof';b.dataset.profile='custom';b.dataset.profileId=p.id;b.dataset.customProfile='true';
    var icon=document.createElement('span');icon.className='ic';icon.textContent='✦';
    var label=document.createElement('span'),name=document.createElement('b'),description=document.createElement('span');
    name.textContent=p.name;description.className='d';description.textContent=p.description||'Saved reading settings.';
    label.append(name,description);b.append(icon,label);
    var remove=document.createElement('button');remove.type='button';remove.className='profile-remove';remove.dataset.deleteProfile=p.id;remove.textContent='×';remove.setAttribute('aria-label','Delete '+p.name);
    row.append(b,remove);$('#profiles').insertBefore(row,$('#create-profile'));
  });
  apply();
}
function loadProfiles(){
  return fetch('/api/profiles').then(function(r){if(!r.ok)throw new Error('Unable to load profiles');return r.json()})
    .then(function(data){profiles=data;renderCustomProfiles();
      var requested=new URLSearchParams(location.search).get('profile');
      var wanted=requested==='focus'?'Focus Reader':'Standard Reader';
      var selected=profiles.find(function(p){return p.name===wanted});
      if(selected)loadProfile(selected);
    }).catch(function(e){$('#settings-status').textContent=e.message});
}
function loadMaterial(){
  var materialId=new URLSearchParams(location.search).get('id');
  if(!materialId){location.replace('/home');return}
  fetch('/api/materials/'+encodeURIComponent(materialId)).then(function(r){
    if(!r.ok)throw new Error('This study material is not available.');
    return r.json();
  }).then(function(material){
    var content=$('#reader');content.replaceChildren();
    $('#speech-language').value='auto';
    setDocumentLanguage(String(material.text||''),material.language||'en-IN');
    String(material.text||'').split(/\n\s*\n/).map(function(text){return text.trim()}).filter(Boolean).forEach(function(text){
      var p=document.createElement('p');p.textContent=text;content.append(p);
    });
    ps=$$('#reader p');idx=0;buildSpeechMap();
    $('h1').textContent=material.title;$('.crumb').textContent=material.title;
    $('.lede').hidden=true;
    $('.meta').textContent=sentences.reduce(function(total,sentence){return total+sentence.words.length},0)+' words · '+sentences.length+' sentences';
    if(material.ocr_used)$('.meta').textContent+=' · OCR text — review before listening';
    updateSpeechLanguageStatus();
    mark();
  }).catch(function(){location.replace('/home')});
}
function summaryModeLabel(mode){
  return mode==='key_points'?'Key Points':
    mode==='detailed'?'Detailed Summary':
    mode==='simplify'?'Simplified Text':'Short Summary';
}
function generateSummary(){
  var materialId=new URLSearchParams(location.search).get('id');
  var selectedMode=$('[data-summary-mode][aria-pressed="true"]');
  var mode=selectedMode?selectedMode.dataset.summaryMode:'short';
  var loading=$('#summary-loading'),error=$('#summary-error');
  var generateButton=$('#generate-summary'),regenerateButton=$('#regenerate-summary');
  var modeButtons=$$('[data-summary-mode]');
  error.hidden=true;
  $('#summary-copy-status').textContent='';
  loading.hidden=false;
  generateButton.disabled=true;
  regenerateButton.disabled=true;
  modeButtons.forEach(function(button){button.disabled=true});
  fetch('/api/materials/'+encodeURIComponent(materialId)+'/summary',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({mode:mode})
  }).then(function(response){
    return response.json().catch(function(){return {error:'The server returned an invalid response.'}})
      .then(function(data){
        if(!response.ok)throw new Error(data.error||'Unable to generate a summary.');
        return data;
      });
  }).then(function(data){
    if(typeof data.summary!=='string'||!data.summary.trim())
      throw new Error('The summary service returned an empty summary.');
    $('#summary-text').textContent=data.summary;
    $('#summary-type').textContent=summaryModeLabel(data.mode);
    $('#summary-result').hidden=false;
    error.hidden=true;
  }).catch(function(problem){
    error.textContent=problem.message||'Unable to generate a summary. Please try again.';
    error.hidden=false;
  }).finally(function(){
    loading.hidden=true;
    generateButton.disabled=false;
    regenerateButton.disabled=false;
    modeButtons.forEach(function(button){button.disabled=false});
  });
}
$$('[data-summary-mode]').forEach(function(button){
  button.addEventListener('click',function(){
    $$('[data-summary-mode]').forEach(function(option){
      option.setAttribute('aria-pressed',String(option===button));
    });
  });
});
$('#generate-summary').addEventListener('click',generateSummary);
$('#regenerate-summary').addEventListener('click',generateSummary);
$('#copy-summary').addEventListener('click',function(){
  var text=$('#summary-text').textContent;
  if(!navigator.clipboard||!navigator.clipboard.writeText){
    $('#summary-copy-status').textContent='Copy is not available in this browser.';
    return;
  }
  navigator.clipboard.writeText(text).then(function(){
    $('#summary-copy-status').textContent='Summary copied.';
  }).catch(function(){
    $('#summary-copy-status').textContent='Could not copy the summary. Please try again.';
  });
});
var readerChatHistory=[],readerChatCloseTimer=null;
var readerChatPanel=$('#reader-chat-panel');
var readerChatLauncher=$('#reader-chat-launcher');
var readerChatPositionKey='readmate-reader-chat-position';
var readerChatHasSavedPosition=false,readerChatDrag=null;
function setReaderChatPosition(left,top,save){
  readerChatPanel.classList.add('is-positioned');
  readerChatPanel.style.right='auto';
  readerChatPanel.style.bottom='auto';
  var panelWidth=readerChatPanel.offsetWidth,panelHeight=readerChatPanel.offsetHeight;
  if(!panelWidth||!panelHeight)return;
  var maxLeft=Math.max(8,window.innerWidth-panelWidth-8);
  var maxTop=Math.max(8,window.innerHeight-panelHeight-8);
  var position={
    left:Math.round(Math.min(Math.max(8,left),maxLeft)),
    top:Math.round(Math.min(Math.max(8,top),maxTop))
  };
  readerChatPanel.style.left=position.left+'px';
  readerChatPanel.style.top=position.top+'px';
  if(save){
    try{
      window.localStorage.setItem(readerChatPositionKey,JSON.stringify(position));
      readerChatHasSavedPosition=true;
    }catch(error){
      console.warn('Could not save the Read Mate AI window position.',error);
    }
  }
}
try{
  var savedReaderChatPosition=JSON.parse(window.localStorage.getItem(readerChatPositionKey));
  if(savedReaderChatPosition&&Number.isFinite(savedReaderChatPosition.left)&&Number.isFinite(savedReaderChatPosition.top)){
    readerChatPanel.classList.add('is-positioned');
    readerChatPanel.style.left=savedReaderChatPosition.left+'px';
    readerChatPanel.style.top=savedReaderChatPosition.top+'px';
    readerChatPanel.style.right='auto';
    readerChatPanel.style.bottom='auto';
    readerChatHasSavedPosition=true;
  }
}catch(error){
  console.warn('Could not restore the Read Mate AI window position.',error);
}
var readerChatHeader=readerChatPanel.querySelector('.reader-chat-header');
readerChatHeader.addEventListener('pointerdown',function(event){
  if(!event.isPrimary||event.button!==0||event.target.closest('button,a,input,textarea,select,[contenteditable="true"]'))return;
  var rect=readerChatPanel.getBoundingClientRect();
  readerChatDrag={pointerId:event.pointerId,offsetX:event.clientX-rect.left,offsetY:event.clientY-rect.top};
  document.body.classList.add('reader-chat-dragging');
  event.preventDefault();
});
document.addEventListener('pointermove',function(event){
  if(!readerChatDrag||readerChatDrag.pointerId!==event.pointerId)return;
  event.preventDefault();
  setReaderChatPosition(event.clientX-readerChatDrag.offsetX,event.clientY-readerChatDrag.offsetY,false);
});
function finishReaderChatDrag(event){
  if(!readerChatDrag||readerChatDrag.pointerId!==event.pointerId)return;
  readerChatDrag=null;
  document.body.classList.remove('reader-chat-dragging');
  var rect=readerChatPanel.getBoundingClientRect();
  setReaderChatPosition(rect.left,rect.top,true);
}
document.addEventListener('pointerup',finishReaderChatDrag);
document.addEventListener('pointercancel',finishReaderChatDrag);
window.addEventListener('resize',function(){
  if(readerChatPanel.hidden||!readerChatPanel.classList.contains('is-positioned'))return;
  setReaderChatPosition(parseFloat(readerChatPanel.style.left),parseFloat(readerChatPanel.style.top),readerChatHasSavedPosition);
});
var readerChatInput=$('#reader-chat-input');
function resizeReaderChatInput(){
  readerChatInput.style.height='auto';
  var maxHeight=parseFloat(window.getComputedStyle(readerChatInput).maxHeight)||180;
  var contentHeight=readerChatInput.scrollHeight;
  readerChatInput.style.height=Math.min(contentHeight,maxHeight)+'px';
  readerChatInput.style.overflowY=contentHeight>maxHeight?'auto':'hidden';
  readerChatInput.scrollTop=readerChatInput.scrollHeight;
}
readerChatInput.addEventListener('input',resizeReaderChatInput);
resizeReaderChatInput();
function readerChatResponse(response){
  return response.text().then(function(body){
    var data;
    try{data=JSON.parse(body)}catch(_error){
      if(response.status===404)
        throw new Error('The chat endpoint was not found. Restart Flask so it loads the latest chat route.');
      if(!response.ok)
        throw new Error('The chat service returned HTTP '+response.status+' without JSON. Check the Flask terminal for details.');
      throw new Error('The chat service returned an unreadable response. Check the Flask terminal for details.');
    }
    if(!data||typeof data!=='object'||Array.isArray(data))
      throw new Error('The chat service returned an invalid JSON response. Please try again.');
    if(!response.ok||data.success!==true)
      throw new Error(data.error||'Read Mate AI could not answer. Please try again.');
    if(typeof data.answer!=='string'||!data.answer.trim())
      throw new Error(data.error||'Read Mate AI returned an empty answer. Please try again.');
    return data;
  });
}
function setReaderChatOpen(open){
  if(readerChatCloseTimer){clearTimeout(readerChatCloseTimer);readerChatCloseTimer=null}
  readerChatLauncher.setAttribute('aria-expanded',String(open));
  readerChatPanel.setAttribute('aria-hidden',String(!open));
  if(open){
    readerChatPanel.hidden=false;
    var rect=readerChatPanel.getBoundingClientRect();
    var left=readerChatPanel.classList.contains('is-positioned')
      ?parseFloat(readerChatPanel.style.left):rect.left;
    var top=readerChatPanel.classList.contains('is-positioned')
      ?parseFloat(readerChatPanel.style.top):rect.top-12;
    setReaderChatPosition(left,top,readerChatHasSavedPosition);
    void readerChatPanel.offsetWidth;
    readerChatPanel.classList.add('is-open');
    $('#reader-chat-input').focus();
    var list=$('#reader-chat-messages');
    list.scrollTop=list.scrollHeight;
  }else{
    readerChatPanel.classList.remove('is-open');
    readerChatCloseTimer=setTimeout(function(){
      if(readerChatLauncher.getAttribute('aria-expanded')==='false')readerChatPanel.hidden=true;
    },220);
    readerChatLauncher.focus();
  }
}
function appendReaderChatMessage(role,text){
  var message=document.createElement('div');
  message.className='reader-chat-bubble reader-chat-bubble-'+role;
  message.textContent=text;
  $('#reader-chat-messages').append(message);
  var list=$('#reader-chat-messages');
  list.scrollTop=list.scrollHeight;
}
readerChatLauncher.addEventListener('click',function(){
  setReaderChatOpen(readerChatLauncher.getAttribute('aria-expanded')!=='true');
});
$('#reader-chat-close').addEventListener('click',function(){setReaderChatOpen(false)});
$('#reader-chat-form').addEventListener('submit',function(event){
  event.preventDefault();
  var input=$('#reader-chat-input'),message=input.value.trim();
  var sendButton=$('#reader-chat-send');
  if(!message||input.disabled||sendButton.disabled)return;
  var materialId=new URLSearchParams(location.search).get('id');
  var typing=$('#reader-chat-typing'),error=$('#reader-chat-error');
  if(!materialId){
    error.textContent='Open a study material before asking Read Mate AI.';
    error.hidden=false;
    return;
  }
  error.hidden=true;
  appendReaderChatMessage('user',message);
  input.value='';
  resizeReaderChatInput();
  input.disabled=true;
  sendButton.disabled=true;
  typing.hidden=false;
  fetch('/api/chat',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({material_id:Number(materialId),message:message,history:readerChatHistory})
  }).then(readerChatResponse).then(function(data){
    readerChatHistory.push({role:'user',content:message},{role:'assistant',content:data.answer});
    if(readerChatHistory.length>12)readerChatHistory=readerChatHistory.slice(-12);
    appendReaderChatMessage('assistant',data.answer);
  }).catch(function(problem){
    error.textContent=problem instanceof TypeError
      ?'Could not connect to Read Mate. Check that Flask is running, then try again.'
      :(problem.message||'Sorry, I could not get a reply. Please try again.');
    error.hidden=false;
  }).finally(function(){
    typing.hidden=true;
    input.disabled=false;
    sendButton.disabled=false;
    input.focus();
  });
});
$('#reader-chat-input').addEventListener('keydown',function(event){
  if(event.key==='Enter'&&!event.shiftKey){
    event.preventDefault();
    $('#reader-chat-form').requestSubmit();
  }
});
var SPEECH_LANGUAGES=[
  {code:'en-IN',name:'English (India)'},{code:'en-US',name:'English (United States)'},
  {code:'hi-IN',name:'Hindi'},{code:'ne-NP',name:'Nepali'},{code:'pa-IN',name:'Punjabi'},
  {code:'bn-IN',name:'Bengali'},{code:'gu-IN',name:'Gujarati'},{code:'mr-IN',name:'Marathi'},
  {code:'or-IN',name:'Odia'},{code:'ta-IN',name:'Tamil'},{code:'te-IN',name:'Telugu'},
  {code:'kn-IN',name:'Kannada'},{code:'ml-IN',name:'Malayalam'},{code:'ur-PK',name:'Urdu'},
  {code:'fr-FR',name:'French'},{code:'es-ES',name:'Spanish'},{code:'de-DE',name:'German'},
  {code:'ar-SA',name:'Arabic'},{code:'ja-JP',name:'Japanese'},{code:'ko-KR',name:'Korean'},
  {code:'ru-RU',name:'Russian'},{code:'zh-CN',name:'Chinese'},{code:'th-TH',name:'Thai'}
];
var SCRIPT_LANGUAGES=[
  {code:'hi-IN',name:'Hindi',pattern:/[\u0900-\u097f]/g},
  {code:'pa-IN',name:'Punjabi',pattern:/[\u0a00-\u0a7f]/g},
  {code:'bn-IN',name:'Bengali',pattern:/[\u0980-\u09ff]/g},
  {code:'gu-IN',name:'Gujarati',pattern:/[\u0a80-\u0aff]/g},
  {code:'or-IN',name:'Odia',pattern:/[\u0b00-\u0b7f]/g},
  {code:'ta-IN',name:'Tamil',pattern:/[\u0b80-\u0bff]/g},
  {code:'te-IN',name:'Telugu',pattern:/[\u0c00-\u0c7f]/g},
  {code:'kn-IN',name:'Kannada',pattern:/[\u0c80-\u0cff]/g},
  {code:'ml-IN',name:'Malayalam',pattern:/[\u0d00-\u0d7f]/g},
  {code:'th-TH',name:'Thai',pattern:/[\u0e00-\u0e7f]/g},
  {code:'el-GR',name:'Greek',pattern:/[\u0370-\u03ff]/g},
  {code:'ru-RU',name:'Russian',pattern:/[\u0400-\u052f]/g},
  {code:'ar-SA',name:'Arabic',pattern:/[\u0600-\u06ff]/g},
  {code:'he-IL',name:'Hebrew',pattern:/[\u0590-\u05ff]/g},
  {code:'ja-JP',name:'Japanese',pattern:/[\u3040-\u30ff]/g},
  {code:'zh-CN',name:'Chinese',pattern:/[\u3400-\u9fff]/g},
  {code:'ko-KR',name:'Korean',pattern:/[\uac00-\ud7af]/g}
];
function scriptLanguageCounts(text){
  return SCRIPT_LANGUAGES.map(function(language){
    return {code:language.code,name:language.name,count:(text.match(language.pattern)||[]).length};
  }).filter(function(language){return language.count>0});
}
function setDocumentLanguage(text,backendLanguage){
  var scriptCounts=scriptLanguageCounts(text);
  var latinCount=(text.match(/[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/g)||[]).length;
  var backendBase=String(backendLanguage||'').toLowerCase().split('-')[0];
  var devanagariLanguage={hi:'hi-IN',mr:'mr-IN',ne:'ne-NP'}[backendBase]||null;
  var languages=scriptCounts.map(function(item){
    return item.code==='hi-IN'&&devanagariLanguage?devanagariLanguage:item.code;
  });
  if(latinCount){
    var hasIndic=scriptCounts.some(function(item){return /-(IN|PK|NP)$/.test(item.code)});
    languages.push(hasIndic?'en-IN':(backendLanguage||'en-IN'));
  }
  if(!languages.length)languages.push(backendLanguage||'en-IN');
  documentLanguages=languages.filter(function(code,index){return languages.indexOf(code)===index});
  if(scriptCounts.length){
    var dominantScript=scriptCounts.reduce(function(best,item){return item.count>best.count?item:best});
    detectedLanguage=dominantScript.code==='hi-IN'&&devanagariLanguage
      ?devanagariLanguage
      :dominantScript.code;
  }else detectedLanguage=backendLanguage||'en-IN';
  var autoOption=$('#speech-language').querySelector('option[value="auto"]');
  autoOption.textContent=documentLanguages.length>1
    ?'Auto · '+documentLanguages.map(languageName).join(' + ')
    :'Auto · '+languageName(detectedLanguage);
}
function sentenceLanguage(text){
  var scripts=scriptLanguageCounts(text);
  if(scripts.length){
    var dominant=scripts.reduce(function(best,item){return item.count>best.count?item:best});
    if(dominant.code==='hi-IN'&&['mr-IN','ne-NP'].indexOf(detectedLanguage)!==-1)return detectedLanguage;
    return dominant.code;
  }
  if(/[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/.test(text)){
    var hasIndic=documentLanguages.some(function(code){return /-(IN|PK|NP)$/.test(code)&&code!=='en-IN'});
    return hasIndic?'en-IN':detectedLanguage;
  }
  return detectedLanguage;
}
function languageName(code){
  var known=SPEECH_LANGUAGES.find(function(language){return language.code.toLowerCase()===String(code).toLowerCase()});
  if(known)return known.name+' ('+known.code+')';
  return String(code||'en-IN');
}
function matchingSpeechVoice(language){
  var target=String(language||'en-IN').toLowerCase();
  var base=target.split('-')[0];
  return speechVoices.find(function(voice){return voice.lang.toLowerCase()===target})||
    speechVoices.find(function(voice){return voice.lang.toLowerCase().split('-')[0]===base})||null;
}
function updateSpeechLanguageStatus(language,voice){
  var status=$('#speech-language-status'),choice=$('#speech-language').value||'auto';
  var target=language||detectedLanguage,selectedVoice=voice||null;
  if(choice.indexOf('language:')===0)target=choice.slice(9);
  if(choice.indexOf('voice:')===0){
    selectedVoice=speechVoices[Number(choice.slice(6))]||null;
    if(selectedVoice)target=selectedVoice.lang||target;
  }else if(!selectedVoice)selectedVoice=matchingSpeechVoice(target);
  var message;
  if(speechVoices.length===0){
    message='No browser voices are listed; language voice availability cannot be confirmed.';
  }else if(selectedVoice){
    message=languageName(target)+' · '+selectedVoice.name+' ('+selectedVoice.lang+')';
  }else{
    message='No matching '+languageName(target)+' voice. Select an available voice from this list.';
  }
  if(choice==='auto'&&language===undefined&&documentLanguages.length>1){
    var missingLanguages=documentLanguages.filter(function(code){return !matchingSpeechVoice(code)});
    message='Auto · '+documentLanguages.map(languageName).join(' + ');
    if(!speechVoices.length)message+=' · no browser voices are listed';
    else if(missingLanguages.length){
      message+=' · no matching voice for '+missingLanguages.map(languageName).join(', ');
    }else message+=' · matching voices available';
  }
  status.textContent=message;
  var voiceMissing=!selectedVoice;
  if(choice==='auto'&&documentLanguages.length>1&&speechVoices.length){
    voiceMissing=documentLanguages.some(function(code){return !matchingSpeechVoice(code)});
  }
  status.dataset.voiceMissing=String(voiceMissing);
}
function refreshSpeechVoices(){
  if(!tts)return;
  var select=$('#speech-language'),previous=select.value||'auto';
  speechVoices=tts.getVoices();
  Array.prototype.slice.call(select.querySelectorAll('optgroup[data-voice-options]')).forEach(function(group){group.remove()});
  var localeGroup=document.createElement('optgroup');
  localeGroup.label='Language override';
  var knownLocales=SPEECH_LANGUAGES.map(function(item){return item.code.toLowerCase()});
  speechVoices.forEach(function(voice){
    var locale=voice.lang||'';
    if(!locale||knownLocales.indexOf(locale.toLowerCase())!==-1||
       Array.from(localeGroup.children).some(function(option){return option.value==='language:'+locale}))return;
    var option=document.createElement('option');
    option.value='language:'+locale;option.textContent=languageName(locale);
    localeGroup.appendChild(option);
  });
  if(localeGroup.children.length){localeGroup.dataset.voiceOptions='true';select.appendChild(localeGroup)}
  var voiceGroup=document.createElement('optgroup');
  voiceGroup.label='Available browser voices';
  speechVoices.forEach(function(voice,index){
    var option=document.createElement('option');
    option.value='voice:'+index;option.textContent=voice.name+' ('+(voice.lang||'unknown language')+')';
    voiceGroup.appendChild(option);
  });
  if(!speechVoices.length){
    var unavailable=document.createElement('option');
    unavailable.disabled=true;unavailable.value='no-voices';unavailable.textContent='No browser voices available';
    voiceGroup.appendChild(unavailable);
  }
  voiceGroup.dataset.voiceOptions='true';select.appendChild(voiceGroup);
  if(Array.from(select.options).some(function(option){return option.value===previous}))select.value=previous;
  else select.value='auto';
  updateSpeechLanguageStatus();
}
function speechSettingsFor(language){
  var choice=$('#speech-language').value||'auto',target=language||detectedLanguage,voice=null;
  if(choice.indexOf('language:')===0)target=choice.slice(9);
  if(choice.indexOf('voice:')===0){
    voice=speechVoices[Number(choice.slice(6))]||null;
    if(voice&&voice.lang)target=voice.lang;
  }else voice=matchingSpeechVoice(target);
  updateSpeechLanguageStatus(target,voice);
  return {language:target,voice:voice};
}
function sentenceSegments(text){
  if(window.Intl&&Intl.Segmenter){
    return Array.from(new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(text),function(part){
      return {start:part.index,end:part.index+part.segment.length};
    });
  }
  var result=[],start=0,match,re=/[.!?।॥]+(?:["'’”)\]]*)?(?:\s+|$)/g;
  while((match=re.exec(text))!==null){
    result.push({start:start,end:re.lastIndex});start=re.lastIndex;
  }
  if(start<text.length)result.push({start:start,end:text.length});
  return result.length?result:[{start:0,end:text.length}];
}
function wordExpression(){
  try{return new RegExp("[\\p{L}\\p{N}\\p{M}]+(?:['’\\-][\\p{L}\\p{N}\\p{M}]+)*","gu")}
  catch(error){
    if(!(error instanceof SyntaxError))throw error;
    return /[A-Za-z0-9\u00C0-\u02FF\u0370-\u1FFF\u2C00-\uD7FF\u0900-\u0DFF]+(?:['’\-][A-Za-z0-9\u00C0-\u02FF\u0370-\u1FFF\u2C00-\uD7FF\u0900-\u0DFF]+)*/g;
  }
}
function textNodes(root){
  var walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
  while(walker.nextNode())nodes.push(walker.currentNode);
  return nodes;
}
function locateTextOffset(root,offset){
  var nodes=textNodes(root),remaining=offset;
  for(var i=0;i<nodes.length;i++){
    if(remaining<=nodes[i].nodeValue.length)return {node:nodes[i],offset:remaining};
    remaining-=nodes[i].nodeValue.length;
  }
  var last=nodes[nodes.length-1];
  return last?{node:last,offset:last.nodeValue.length}:null;
}
function wrapTextRange(root,start,end,className,data){
  var from=locateTextOffset(root,start),to=locateTextOffset(root,end);
  if(!from||!to)return null;
  var range=document.createRange(),wrapper=document.createElement('span');
  range.setStart(from.node,from.offset);range.setEnd(to.node,to.offset);
  wrapper.appendChild(range.extractContents());
  range.insertNode(wrapper);
  wrapper.className=className;
  Object.keys(data||{}).forEach(function(key){wrapper.dataset[key]=data[key]});
  return wrapper;
}
function buildSpeechMap(){
  sentences=[];totalWords=0;currentSentence=0;activeWord=null;activeSentence=null;seekOffset=null;
  ps.forEach(function(p){
    var text=p.textContent,parts=sentenceSegments(text),created=[];
    for(var i=parts.length-1;i>=0;i--){
      var part=text.slice(parts[i].start,parts[i].end);
      if(!part.trim()||!wordExpression().test(part)){wordExpression().lastIndex=0;continue}
      wordExpression().lastIndex=0;
      var span=wrapTextRange(p,parts[i].start,parts[i].end,'speech-sentence',{});
      if(span)created.unshift(span);
    }
    created.forEach(function(span){
      var sentence={element:span,paragraph:p,text:span.textContent,words:[],index:sentences.length};
      sentence.language=sentenceLanguage(sentence.text);
      span.lang=sentence.language;
      var expression=wordExpression(),match;
      while((match=expression.exec(sentence.text))!==null)
        sentence.words.push({start:match.index,end:match.index+match[0].length,element:null,globalIndex:0});
      for(var j=sentence.words.length-1;j>=0;j--){
        var word=sentence.words[j],wordSpan=wrapTextRange(span,word.start,word.end,'speech-word',{});
        word.element=wordSpan;
      }
      if(sentence.words.length){
        sentence.wordStart=sentences.reduce(function(total,previous){return total+previous.words.length},0);
        sentence.words.forEach(function(word,index){
          word.globalIndex=sentence.wordStart+index;
          word.element.dataset.wordIndex=word.globalIndex;
          word.element.dataset.wordStart=word.start;
        });
        sentences.push(sentence);
      }
    });
  });
  totalWords=sentences.reduce(function(total,s){return total+s.words.length},0);
  $('#word-position').textContent='Word 0 of '+totalWords;
  $('#sentence-position').textContent='Sentence 0 of '+sentences.length;
  $('#progress').max=Math.max(totalWords,1);
  $('#progress').value=0;
  $('#progress').style.setProperty('--reading-progress','0%');
  $('#progress').setAttribute('aria-valuetext','Word 0 of '+totalWords);
}
function setPosition(sentenceIndex,word){
  var sentence=sentences[sentenceIndex];
  if(!sentence)return;
  if(activeWord){activeWord.classList.remove('word-active');activeWord.removeAttribute('aria-current')}
  if(activeSentence)activeSentence.classList.remove('sentence-active');
  activeSentence=sentence.element;
  sentence.element.classList.add('sentence-active');
  sentence.paragraph.classList.add('speaking');
  activeWord=word?word.element:null;
  if(activeWord){activeWord.classList.add('word-active');activeWord.setAttribute('aria-current','true')}
  $('#word-position').textContent='Word '+(word?word.globalIndex+1:sentence.wordStart+1)+' of '+totalWords;
  $('#sentence-position').textContent='Sentence '+(sentenceIndex+1)+' of '+sentences.length;
  $('#progress').value=word?word.globalIndex+1:sentence.wordStart+1;
  $('#progress').style.setProperty('--reading-progress',((Number($('#progress').value)/Math.max(totalWords,1))*100)+'%');
  $('#progress').setAttribute('aria-valuetext',$('#word-position').textContent);
  if(sentenceIndex!==currentSentence){
    currentSentence=sentenceIndex;
    idx=ps.indexOf(sentence.paragraph);
    mark();
  }
  if(word&&activeWord){
    var rect=activeWord.getBoundingClientRect();
    var toolbar=$('.top').getBoundingClientRect(),dock=$('.dock').getBoundingClientRect();
    if(rect.top<toolbar.bottom+8||rect.bottom>dock.top-8||rect.left<0||rect.right>innerWidth)
      activeWord.scrollIntoView({block:'center',inline:'nearest',behavior:S.rm?'auto':'smooth'});
  }
}
function mark(){ps.forEach(function(p,i){p.classList.toggle('active',i===idx);p.classList.toggle('speaking',speaking&&i===idx)});
  $('#pos').textContent='Paragraph '+(idx+1)+' of '+ps.length;$('#prog').style.width=((idx+1)/ps.length*100)+'%'}
function go(i,scroll){
  idx=Math.max(0,Math.min(ps.length-1,i));
  seekOffset=0;
  var sentenceIndex=sentences.findIndex(function(sentence){return sentence.paragraph===ps[idx]});
  if(sentenceIndex>=0){currentSentence=sentenceIndex;setPosition(sentenceIndex,sentences[sentenceIndex].words[0])}
  mark();if(scroll!==false)ps[idx].scrollIntoView({block:'center'});
  if(speaking)restartSpeechAtCurrent(0);
}
document.addEventListener('click',function(e){
  var b=e.target.closest('button,p');if(!b)return;
  if(b.dataset.profileId){var selected=profiles.find(function(p){return String(p.id)===b.dataset.profileId});if(selected){loadProfile(selected);return}}
  if(b.dataset.profile){S.profile=b.dataset.profile;var q=P[S.profile],match=profiles.find(function(p){return p.name===(S.profile==='focus'?'Focus Reader':'Standard Reader')});
    if(match){loadProfile(match)}else{for(var k in q)if(k!=='focus')S[k]=q[k];save();apply()}return}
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
  if(e.target.closest('input,textarea,select,[role="separator"]'))return;
  if(e.key==='ArrowDown'||e.key==='j'){e.preventDefault();go(idx+1)}if(e.key==='ArrowUp'||e.key==='k'){e.preventDefault();go(idx-1)}});
// speech
var tts=window.speechSynthesis;
function currentWordFor(sentence,offset){
  var following=sentence.words.find(function(word){return offset>=word.start&&offset<word.end});
  if(!following)following=sentence.words.find(function(word){return word.start>=offset});
  return following||sentence.words[sentence.words.length-1];
}
function setSpeechState(){
  var active=speaking&&!paused;
  $('#pi').setAttribute('href',active?'#pause-icon':'#play-icon');
  $('#pause').querySelector('use').setAttribute('href',paused?'#play-icon':'#pause-icon');
  $('#play').setAttribute('aria-label',speaking?(paused?'Resume reading':'Reading aloud'):'Read aloud');
  $('#play').disabled=speaking&&(!paused||resumePending);
  $('#st').textContent=speaking?(paused?'Paused':pausePending?'Pausing...':'Reading aloud'):'Read aloud';
  $('#pause').disabled=!speaking||pausePending||resumePending;
  $('#pause-label').textContent=paused?'Resume':pausePending?'Pausing...':'Pause';
  $('#stop').disabled=!speaking;
  mark();
}
function finishSpeech(message){
  speaking=false;paused=false;pausePending=false;resumePending=false;pausedNextSentence=null;
  finished=message==='Finished';
  setSpeechState();
  if(message)$('#st').textContent=message;
}
function readSentence(sentenceIndex,startOffset,token){
  if(!speaking||paused||token!==playbackId)return;
  seekOffset=null;
  var sentence=sentences[sentenceIndex];
  if(!sentence){finishSpeech('Finished');return}
  currentSentence=sentenceIndex;
  idx=ps.indexOf(sentence.paragraph);
  mark();
  sentence.paragraph.scrollIntoView({block:'center'});
  var utterance=new SpeechSynthesisUtterance(sentence.text.slice(startOffset||0));
  var speechSettings=speechSettingsFor(sentence.language);
  utterance.lang=speechSettings.language;
  if(speechSettings.voice)utterance.voice=speechSettings.voice;
  utterance.rate=Number($('#speed').value);
  utterance.onstart=function(){
    if(token===playbackId&&speaking&&!paused){
      var first=currentWordFor(sentence,startOffset||0);
      if(first)setPosition(sentenceIndex,first);
    }
  };
  utterance.onboundary=function(event){
    if(token!==playbackId||!speaking||paused||typeof event.charIndex!=='number')return;
    if(event.name&&event.name!=='word')return;
    var word=currentWordFor(sentence,(startOffset||0)+event.charIndex);
    if(word)setPosition(sentenceIndex,word);
  };
  utterance.onpause=function(event){
    if(token!==playbackId||!speaking)return;
    paused=true;pausePending=false;resumePending=false;
    if(typeof event.charIndex==='number'){
      var word=currentWordFor(sentence,(startOffset||0)+event.charIndex);
      if(word&&(!activeWord||word.globalIndex>=Number(activeWord.dataset.wordIndex)))setPosition(sentenceIndex,word);
    }
    setSpeechState();
  };
  utterance.onresume=function(){
    if(token!==playbackId||!speaking)return;
    paused=false;pausePending=false;resumePending=false;
    setSpeechState();
  };
  utterance.onend=function(){
    if(token!==playbackId||!speaking)return;
    if(sentenceIndex+1<sentences.length){
      if(paused){pausedNextSentence=sentenceIndex+1;currentSentence=sentenceIndex+1;return}
      readSentence(sentenceIndex+1,0,token);
    }
    else finishSpeech('Finished');
  };
  utterance.onerror=function(event){
    if(token!==playbackId||event.error==='canceled'||event.error==='interrupted')return;
    finishSpeech('Speech unavailable');
  };
  tts.speak(utterance);
  if(pausePending)tts.pause();
}
function restartSpeechAtCurrent(offset){
  var remainPaused=(paused&&!resumePending)||pausePending;
  if(pausedNextSentence!==null){currentSentence=pausedNextSentence;offset=0}
  pausedNextSentence=null;
  playbackId++;tts.cancel();paused=false;pausePending=false;resumePending=false;
  readSentence(currentSentence,offset||0,playbackId);
  if(remainPaused)requestSpeechPause();
  else setSpeechState();
}
function startReading(offset){
  if(!tts){$('#st').textContent='Speech not supported';return}
  if(!sentences.length){$('#st').textContent='No readable text';return}
  if(speaking){if(paused&&!pausePending&&!resumePending)resumeSpeech();return}
  if(tts.speaking||tts.pending)tts.cancel();
  if(finished){currentSentence=0;finished=false}
  speaking=true;paused=false;pausePending=false;resumePending=false;playbackId++;
  setSpeechState();
  readSentence(currentSentence,offset||0,playbackId);
}
function requestSpeechPause(){
  if(!speaking||paused||pausePending||resumePending)return;
  pausePending=true;
  setSpeechState();
  tts.pause();
  if(tts.paused){paused=true;pausePending=false;setSpeechState()}
}
function resumeSpeech(){
  if(!speaking||!paused||pausePending||resumePending)return;
  if(pausedNextSentence!==null){
    var nextSentence=pausedNextSentence;
    pausedNextSentence=null;
    playbackId++;tts.cancel();paused=false;pausePending=false;resumePending=false;
    currentSentence=nextSentence;
    setSpeechState();
    readSentence(nextSentence,0,playbackId);
    return;
  }
  if(!tts.speaking&&!tts.pending){
    var offset=activeWord?Number(activeWord.dataset.wordStart)||0:0;
    paused=false;pausePending=false;resumePending=false;
    restartSpeechAtCurrent(offset);
    return;
  }
  resumePending=true;
  setSpeechState();
  tts.resume();
  if(!tts.paused){paused=false;resumePending=false;setSpeechState()}
}
function stopReading(){
  if(tts)tts.cancel();
  playbackId++;speaking=false;paused=false;pausePending=false;resumePending=false;pausedNextSentence=null;finished=false;
  if(activeWord){activeWord.classList.remove('word-active');activeWord.removeAttribute('aria-current')}
  activeWord=null;
  if(activeSentence)activeSentence.classList.remove('sentence-active');
  activeSentence=null;
  finishSpeech('Stopped');
}
function say(text,done){
  if(!tts)return;
  tts.cancel();
  var utterance=new SpeechSynthesisUtterance(text);utterance.rate=Number($('#speed').value);utterance.onend=done;tts.speak(utterance);
}
$('#play').addEventListener('click',function(){
  if(!speaking)startReading(seekOffset===null?0:seekOffset);
  else if(paused)resumeSpeech();
});
$('#pause').addEventListener('click',function(){
  if(!speaking)return;
  if(paused)resumeSpeech();else requestSpeechPause();
});
$('#stop').addEventListener('click',stopReading);
$('#speed').addEventListener('change',function(){
  if(speaking&&activeWord)restartSpeechAtCurrent(Number(activeWord.dataset.wordStart)||0);
});
$('#speech-language').addEventListener('change',function(){
  updateSpeechLanguageStatus();
  if(speaking&&activeWord)restartSpeechAtCurrent(Number(activeWord.dataset.wordStart)||0);
});
$('#progress').addEventListener('input',function(){
  if(!totalWords)return;
  var globalIndex=Math.max(0,Math.min(totalWords-1,Number(this.value)-1));
  var sentenceIndex=sentences.findIndex(function(sentence){
    return globalIndex>=sentence.wordStart&&globalIndex<sentence.wordStart+sentence.words.length;
  });
  if(sentenceIndex<0)return;
  var sentence=sentences[sentenceIndex],word=sentence.words[globalIndex-sentence.wordStart];
  currentSentence=sentenceIndex;idx=ps.indexOf(sentence.paragraph);seekOffset=word.start;
  setPosition(sentenceIndex,word);mark();
  if(speaking)restartSpeechAtCurrent(word.start);
});
$('#ps').addEventListener('click',function(){say(cur+'. '+$('#pd').textContent)});
$('#next').addEventListener('click',function(){go(idx+1)});
$('#prev').addEventListener('click',function(){go(idx-1)});
// Desktop sidebar resizing
var sidebarHandle=$('#sidebar-resize-handle'),sidebarWidthKey='readmate-sidebar-width',sidebarDefaultWidth=340;
var desktopSidebar=window.matchMedia('(min-width: 960px)');
function boundedSidebarWidth(width){
  return Math.round(Math.max(280,Math.min(450,window.innerWidth-520,width)));
}
function setSidebarWidth(width){
  var bounded=boundedSidebarWidth(width);
  R.style.setProperty('--sidebar-width',bounded+'px');
  sidebarHandle.setAttribute('aria-valuenow',String(bounded));
  return bounded;
}
function saveSidebarWidth(width){
  localStorage.setItem(sidebarWidthKey,String(setSidebarWidth(width)));
}
var savedSidebarWidth=Number(localStorage.getItem(sidebarWidthKey));
setSidebarWidth(savedSidebarWidth>=280?savedSidebarWidth:sidebarDefaultWidth);
sidebarHandle.addEventListener('pointerdown',function(event){
  if(!desktopSidebar.matches||event.button!==0)return;
  event.preventDefault();
  sidebarHandle.setPointerCapture(event.pointerId);
  document.body.classList.add('sidebar-resizing');
  function move(moveEvent){setSidebarWidth(moveEvent.clientX)}
  function finish(){
    document.body.classList.remove('sidebar-resizing');
    saveSidebarWidth(parseFloat(R.style.getPropertyValue('--sidebar-width')));
    sidebarHandle.removeEventListener('pointermove',move);
    sidebarHandle.removeEventListener('pointerup',finish);
    sidebarHandle.removeEventListener('pointercancel',finish);
  }
  sidebarHandle.addEventListener('pointermove',move);
  sidebarHandle.addEventListener('pointerup',finish);
  sidebarHandle.addEventListener('pointercancel',finish);
});
sidebarHandle.addEventListener('keydown',function(event){
  if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
  event.preventDefault();
  var current=parseFloat(R.style.getPropertyValue('--sidebar-width'))||sidebarDefaultWidth;
  saveSidebarWidth(current+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?25:10));
});
$('#reset-sidebar-width').addEventListener('click',function(){
  localStorage.removeItem(sidebarWidthKey);
  setSidebarWidth(sidebarDefaultWidth);
});
window.addEventListener('resize',function(){
  if(desktopSidebar.matches){
    setSidebarWidth(parseFloat(R.style.getPropertyValue('--sidebar-width'))||sidebarDefaultWidth);
  }
});
// The player toggle changes presentation only; speech playback state is untouched.
$('#player-toggle').addEventListener('click',function(){
  var collapsed=$('.dock').classList.toggle('is-collapsed');
  this.setAttribute('aria-expanded',String(!collapsed));
  this.setAttribute('aria-label',collapsed?'Expand reading player':'Collapse reading player');
  this.title=collapsed?'Expand reading player':'Collapse reading player';
});
// sheet
function side(o){$('#side').classList.toggle('open',o);$('#scrim').classList.toggle('on',o)}
$('#open').addEventListener('click',function(){side(true)});$('#close').addEventListener('click',function(){side(false)});$('#scrim').addEventListener('click',function(){side(false)});
$('#create-profile').addEventListener('click',function(){
  var name=prompt('Name this reading profile:');if(!name||!name.trim())return;
  fetch('/api/profiles',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:name.trim(),description:'Personal reading settings.',settings:settingsForApi()})})
    .then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Unable to create profile');return d})})
    .then(function(profile){profiles.push(profile);renderCustomProfiles();loadProfile(profile)})
    .catch(function(e){$('#settings-status').textContent=e.message});
});
$('#reader-logout').addEventListener('click',function(){
  fetch('/api/logout',{method:'POST'}).then(function(response){
    if(!response.ok)return response.json().then(function(data){throw new Error(data.error||'Unable to sign out')});
    return response.json();
  }).then(function(data){location.assign(data.redirect)})
    .catch(function(error){$('#settings-status').textContent=error.message});
});
$('#profiles').addEventListener('click',function(e){
  var remove=e.target.closest('[data-delete-profile]');if(!remove)return;
  var p=profiles.find(function(x){return String(x.id)===remove.dataset.deleteProfile});if(!p)return;
  if(!confirm('Delete the "'+p.name+'" profile?'))return;
  fetch('/api/profiles/'+p.id,{method:'DELETE'}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error);return d})})
    .then(function(){profiles=profiles.filter(function(x){return x.id!==p.id});renderCustomProfiles();loadProfile(profiles.find(function(x){return x.name==='Standard Reader'}))})
    .catch(function(err){$('#settings-status').textContent=err.message});
});
refreshSpeechVoices();
if(tts)tts.onvoiceschanged=refreshSpeechVoices;
apply();mark();loadProfiles();loadMaterial();
})();