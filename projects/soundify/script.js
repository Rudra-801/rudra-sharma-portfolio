const demoTracks = [
  {id:'t1',title:'Midnight Drive',artist:'Nova Lane',album:'Night Routes',src:'assets/audio/midnight-drive.wav',cover:'cover-1',duration:'0:18',kind:'demo'},
  {id:'t2',title:'Neon Sky',artist:'Luma',album:'Blue Hours',src:'assets/audio/neon-sky.wav',cover:'cover-2',duration:'0:20',kind:'demo'},
  {id:'t3',title:'Afterglow',artist:'Echo Park',album:'Violet Tape',src:'assets/audio/afterglow.wav',cover:'cover-3',duration:'0:19',kind:'demo'},
  {id:'t4',title:'City Lights',artist:'Arden',album:'Golden Mile',src:'assets/audio/city-lights.wav',cover:'cover-4',duration:'0:21',kind:'demo'},
  {id:'t5',title:'Deep Focus',artist:'Mono State',album:'Flow',src:'assets/audio/deep-focus.wav',cover:'cover-5',duration:'0:22',kind:'demo'},
  {id:'t6',title:'Late Night',artist:'Greyson',album:'After Hours',src:'assets/audio/late-night.wav',cover:'cover-6',duration:'0:18',kind:'demo'},
];

let tracks=[...demoTracks];
const objectUrls=new Map();
const DB_NAME='soundify_music_db', DB_VERSION=1, STORE='songs';
const SPOTIFY_CLIENT_KEY='soundify_spotify_client_id';
const SPOTIFY_TOKEN_KEY='soundify_spotify_token';
const SPOTIFY_REFRESH_KEY='soundify_spotify_refresh';
const SPOTIFY_EXPIRES_KEY='soundify_spotify_expires';
const SPOTIFY_CACHE_KEY='soundify_spotify_cache';
const CATALOG_CACHE_KEY='soundify_catalog_cache';

const state={
  view:'home', currentId:null, currentSource:'local', history:['home'], historyIndex:0,
  liked:new Set(JSON.parse(localStorage.getItem('soundify_liked')||'[]')),
  playlists:JSON.parse(localStorage.getItem('soundify_playlists')||'[{"id":"p1","name":"Chill Mix","tracks":["t2","t3","t6"]},{"id":"p2","name":"Coding Session","tracks":["t1","t5","t4"]}]'),
  recently:JSON.parse(localStorage.getItem('soundify_recently')||'[]'),
  spotifyCache:JSON.parse(localStorage.getItem(SPOTIFY_CACHE_KEY)||'{}'),
  catalogCache:JSON.parse(localStorage.getItem(CATALOG_CACHE_KEY)||'{}'),
  onlineEnabled:JSON.parse(localStorage.getItem('soundify_online_enabled')||'true'),
  queue:JSON.parse(localStorage.getItem('soundify_queue')||'[]'),
  shuffle:false, repeat:false,
  spotifyPlayer:null, spotifyDeviceId:null, spotifyReady:false, spotifyState:null,
  settings:JSON.parse(localStorage.getItem('soundify_settings')||'{"compact":false,"autoplay":true,"confirmDelete":true,"volume":0.75}'),
  lyrics:JSON.parse(localStorage.getItem('soundify_lyrics')||'{}'),
  localRenderLimit:500,
};

const $=s=>document.querySelector(s);
const view=$('#view'), audio=$('#audio');
const esc=s=>String(s??'').replace(/[&<>'"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]));
const trackById=id=>tracks.find(t=>t.id===id)||state.catalogCache[id]||state.spotifyCache[id];
const save=()=>{
  localStorage.setItem('soundify_liked',JSON.stringify([...state.liked]));
  localStorage.setItem('soundify_playlists',JSON.stringify(state.playlists));
  localStorage.setItem('soundify_recently',JSON.stringify(state.recently.slice(0,50)));
  localStorage.setItem(SPOTIFY_CACHE_KEY,JSON.stringify(state.spotifyCache));
  localStorage.setItem(CATALOG_CACHE_KEY,JSON.stringify(state.catalogCache));
  localStorage.setItem('soundify_online_enabled',JSON.stringify(state.onlineEnabled));
  localStorage.setItem('soundify_queue',JSON.stringify(state.queue));
  localStorage.setItem('soundify_settings',JSON.stringify(state.settings));
  localStorage.setItem('soundify_lyrics',JSON.stringify(state.lyrics));
};

function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,DB_VERSION);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:'id'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbAll(){const db=await openDB();return new Promise((res,rej)=>{const r=db.transaction(STORE).objectStore(STORE).getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});}
async function dbGet(id){const db=await openDB();return new Promise((res,rej)=>{const r=db.transaction(STORE).objectStore(STORE).get(id);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});}
async function dbPut(rec){const db=await openDB();return new Promise((res,rej)=>{const r=db.transaction(STORE,'readwrite').objectStore(STORE).put(rec);r.onsuccess=()=>res();r.onerror=()=>rej(r.error)});}
async function dbDelete(id){const db=await openDB();return new Promise((res,rej)=>{const r=db.transaction(STORE,'readwrite').objectStore(STORE).delete(id);r.onsuccess=()=>res();r.onerror=()=>rej(r.error)});}

function filenameMeta(name){const base=name.replace(/\.[^.]+$/,'').replace(/_/g,' ').trim();const parts=base.split(/\s+-\s+/);return parts.length>=2?{artist:parts[0].trim(),title:parts.slice(1).join(' - ').trim(),album:'Local Files'}:{artist:'Local Music',title:base||'Untitled',album:'Local Files'};}
function decodeText(bytes,encoding){try{if(encoding===1||encoding===2)return new TextDecoder('utf-16').decode(bytes).replace(/\0/g,'').trim();return new TextDecoder('utf-8').decode(bytes).replace(/\0/g,'').trim();}catch{return''}}
function syncSafeInt(b,o){return ((b[o]&127)<<21)|((b[o+1]&127)<<14)|((b[o+2]&127)<<7)|(b[o+3]&127)}
async function parseID3(file){
  const fallback=filenameMeta(file.name); if(!/\.mp3$/i.test(file.name)) return {...fallback,artwork:null};
  try{
    const buf=await file.slice(0,Math.min(file.size,3*1024*1024)).arrayBuffer();const b=new Uint8Array(buf);
    if(String.fromCharCode(...b.slice(0,3))!=='ID3')return {...fallback,artwork:null};
    const ver=b[3], tagSize=syncSafeInt(b,6); let p=10, end=Math.min(b.length,10+tagSize); let meta={...fallback,artwork:null};
    while(p+10<=end){const id=String.fromCharCode(...b.slice(p,p+4));if(!/^[A-Z0-9]{4}$/.test(id))break;let size=ver===4?syncSafeInt(b,p+4):((b[p+4]<<24)|(b[p+5]<<16)|(b[p+6]<<8)|b[p+7])>>>0;if(!size||p+10+size>end)break;const data=b.slice(p+10,p+10+size);
      if(['TIT2','TPE1','TALB'].includes(id)&&data.length>1){const txt=decodeText(data.slice(1),data[0]);if(id==='TIT2'&&txt)meta.title=txt;if(id==='TPE1'&&txt)meta.artist=txt;if(id==='TALB'&&txt)meta.album=txt;}
      if(id==='APIC'&&data.length>10){let i=1;while(i<data.length&&data[i]!==0)i++;const mime=decodeText(data.slice(1,i),0)||'image/jpeg';i+=2;while(i<data.length&&data[i]!==0)i++;i++;if(i<data.length){const blob=new Blob([data.slice(i)],{type:mime});meta.artwork=await blobToDataURL(blob);}}
      p+=10+size;
    } return meta;
  }catch{return {...fallback,artwork:null}}
}
function blobToDataURL(blob){return new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>res(null);r.readAsDataURL(blob);});}
function formatBytes(n){if(n<1024)return`${n} B`;if(n<1048576)return`${(n/1024).toFixed(1)} KB`;return`${(n/1048576).toFixed(1)} MB`}
function getAudioDuration(file){return new Promise(resolve=>{const u=URL.createObjectURL(file),a=new Audio();a.preload='metadata';a.onloadedmetadata=()=>{const d=a.duration;URL.revokeObjectURL(u);resolve(isFinite(d)?d:0)};a.onerror=()=>{URL.revokeObjectURL(u);resolve(0)};a.src=u;});}
async function importFiles(fileList){
  const files=[...fileList].filter(f=>f.type.startsWith('audio/')||/\.(mp3|m4a|wav|ogg|flac)$/i.test(f.name));
  if(!files.length){toast('No supported audio files selected');return}
  const existing=new Set(tracks.filter(t=>t.kind==='local').map(t=>t.fileKey).filter(Boolean));
  let added=0,skipped=0,failed=0;
  const progress=document.createElement('div');progress.className='import-progress';progress.innerHTML='<strong>Importing music…</strong><span>Preparing files</span>';document.body.appendChild(progress);
  for(let i=0;i<files.length;i++){
    const file=files[i];const fileKey=`${file.name.toLowerCase()}|${file.size}|${file.lastModified||0}`;
    progress.querySelector('span').textContent=`${i+1} / ${files.length} • ${file.name}`;
    if(existing.has(fileKey)){skipped++;continue}
    try{
      const meta=await parseID3(file),durationSec=await getAudioDuration(file),id='local_'+crypto.randomUUID();
      const duplicate=tracks.some(t=>t.kind==='local'&&t.size===file.size&&Math.abs((t.durationSec||0)-durationSec)<1&&String(t.title).toLowerCase()===String(meta.title).toLowerCase());
      if(duplicate){skipped++;continue}
      const rec={id,title:meta.title,artist:meta.artist,album:meta.album||'Local Files',artwork:meta.artwork,duration:formatTime(durationSec),durationSec,size:file.size,type:file.type||'audio/mpeg',file,fileKey,kind:'local',cover:`cover-${(tracks.length%6)+1}`,importedAt:Date.now()};
      await dbPut(rec);tracks.push({...rec,file:undefined,src:null});existing.add(fileKey);added++;
    }catch(e){console.error('Import failed',file.name,e);failed++;}
  }
  progress.remove();
  for(const t of tracks){if(t.kind!=='spotify'&&!state.queue.includes(t.id))state.queue.push(t.id)}
  save();render();toast(`${added} added${skipped?` • ${skipped} duplicates skipped`:''}${failed?` • ${failed} failed`:''}`);
}
async function loadImported(){try{const rows=await dbAll();const meta=rows.map(({file,...r})=>r).sort((a,b)=>(b.importedAt||0)-(a.importedAt||0));tracks=[...demoTracks,...meta];state.queue=state.queue.filter(id=>trackById(id));if(!state.queue.length)state.queue=tracks.map(t=>t.id);}catch(e){console.error(e);state.queue=state.queue.filter(id=>trackById(id));if(!state.queue.length)state.queue=tracks.map(t=>t.id);toast('Local library could not be loaded');}}

function navigate(target,push=true){state.view=target;if(push){state.history=state.history.slice(0,state.historyIndex+1);state.history.push(target);state.historyIndex++;}document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===target));render();}
function render(){renderPlaylists();updateSpotifyButton();if(state.view==='home')return renderHome();if(state.view==='search')return renderSearch();if(state.view==='library')return renderLibrary();if(state.view==='artists')return renderArtists();if(state.view==='albums')return renderAlbums();if(state.view==='discover')return renderDiscover();if(state.view==='settings')return renderSettings();if(state.view==='liked')return renderLiked();if(state.view==='local')return renderLocal();if(state.view.startsWith('playlist:'))return renderPlaylist(state.view.split(':')[1]);renderHome();}
function greeting(){const h=new Date().getHours();return h<12?'morning':h<18?'afternoon':'evening'}
function coverClass(t){return t.cover||'cover-6'}
// External artwork can expire independently of a playable track.
document.addEventListener('error', event => {
  const img = event.target;
  if (img instanceof HTMLImageElement && img.hasAttribute('data-track-art')) {
    img.replaceWith(document.createTextNode('♪'));
  }
}, true);
function coverInner(t,cls='cover-img'){return t?.artwork?`<img data-track-art loading="lazy" class="${cls}" src="${esc(t.artwork)}" alt="">`:'♪'}
function cardCover(t){return `<div class="cover ${coverClass(t)}">${coverInner(t)}</div>`}
function smallCover(t){return `<div class="small-cover ${coverClass(t)}">${coverInner(t,'small-cover-img')}</div>`}
function sourceBadge(t){const label=t.kind==='spotify'?'Spotify • Full':t.kind==='audius'?'Audius • Full':t.kind==='local'?'Local • Full':t.kind==='demo'?'Demo':'';return label?`<span class="online-badge source-${t.kind}">${label}</span>`:'';}
function canPlayTrack(t){return !!t && ['local','demo','audius','spotify'].includes(t.kind);}
function sourceSummary(list){const c={local:0,demo:0,audius:0,spotify:0};list.forEach(t=>{if(c[t.kind]!==undefined)c[t.kind]++});return Object.entries(c).filter(([,n])=>n).map(([k,n])=>`${n} ${k}`).join(' • ');}
function cardsHTML(list){if(!list.length)return`<div class="empty">Nothing here yet.</div>`;return`<div class="grid">${list.map(t=>`<article class="card" data-track="${t.id}">${cardCover(t)}<h3>${esc(t.title)}${sourceBadge(t)}</h3><p><button class="text-link" data-artist-link="${esc(t.artist)}">${esc(t.artist)}</button> • <button class="text-link" data-album-link="${esc(t.artist)}|||${esc(t.album)}">${esc(t.album)}</button></p>${canPlayTrack(t)?`<button class="card-play" data-play="${t.id}">▶</button>`:''}</article>`).join('')}</div>`;}
function rowsHTML(list,{removable=false,spotify=false}={}){if(!list.length)return`<div class="empty">No tracks here yet.</div>`;return`<div class="track-table">${list.map((t,i)=>`<div class="track-row ${spotify?'spotify-row':''} ${canPlayTrack(t)?'':'not-playable'}" data-track="${t.id}"><div class="track-index">${i+1}</div><div class="track-cell">${smallCover(t)}<div class="track-text"><strong>${esc(t.title)}${sourceBadge(t)}</strong><span><button class="text-link" data-artist-link="${esc(t.artist)}">${esc(t.artist)}</button></span></div></div><div class="album-col"><button class="text-link" data-album-link="${esc(t.artist)}|||${esc(t.album)}">${esc(t.album)}</button></div><div class="row-actions spotify-result-actions">${canPlayTrack(t)?`<button class="more-mini" data-next="${t.id}" title="Play next">⇥</button><button class="more-mini" data-queue-add="${t.id}" title="Add to queue">☷+</button>`:''}<button class="more-mini" data-add="${t.id}" title="Add to playlist">＋</button><button class="like-mini ${state.liked.has(t.id)?'active':''}" data-like="${t.id}">${state.liked.has(t.id)?'♥':'♡'}</button>${removable&&t.kind==='local'?`<button class="remove-mini" data-remove="${t.id}" title="Remove local song">×</button>`:''}<span>${t.duration||''}</span></div></div>`).join('')}</div>`;}

function renderHome(){const recent=state.recently.map(trackById).filter(Boolean).slice(0,8),connected=isSpotifyConnected(),localCount=tracks.filter(t=>t.kind==='local').length;view.innerHTML=`<div class="hero hero-v4"><div class="eyebrow">Good ${greeting()}</div><h1>Good music. No clutter.</h1><p>Your music, playlists, artists and albums in one clean player.</p><div class="hero-actions"><button class="import-hero" id="heroImport">＋ Add songs</button><button class="secondary-hero" id="heroFolder">▣ Add music folder</button><button class="secondary-hero" id="heroSources">${connected?'Connected':'Connect source'}</button></div><div class="hero-stats"><span><strong>${localCount}</strong> imported</span><span><strong>${tracks.length}</strong> playable now</span><span><strong>${state.playlists.length}</strong> playlists</span></div></div>${localCount===0?`<section class="onboarding"><div><span class="step-num">1</span><strong>Import your collection</strong><p>Select individual songs or a whole folder.</p></div><div><span class="step-num">2</span><strong>Soundify organizes it</strong><p>Artists, albums, search and covers appear automatically.</p></div><div><span class="step-num">3</span><strong>Play & build playlists</strong><p>Your library persists in this browser.</p></div></section>`:''}${recent.length?`<section class="section"><div class="section-title"><h2>Recently played</h2></div>${cardsHTML(recent)}</section>`:''}<section class="section"><div class="section-title"><h2>${localCount?'Your library':'Starter tracks'}</h2><button data-jump-local>Show all</button></div>${cardsHTML((localCount?tracks.filter(t=>t.kind==='local'):tracks).slice(0,12))}</section>`;$('#heroImport').onclick=()=>$('#songPicker').click();$('#heroFolder').onclick=()=>$('#folderPicker').click();$('#heroSources').onclick=openMusicSources;document.querySelectorAll('[data-jump-local]').forEach(x=>x.onclick=()=>navigate('local'));bindTrackEvents();}
function renderSearch(){const connected=isSpotifyConnected();view.innerHTML=`<div class="hero"><div class="eyebrow">SEARCH</div><h1>Search everywhere</h1><p>Search songs, artists, albums and your library.</p></div><div class="search-box"><span>⌕</span><input id="searchInput" autofocus placeholder="Songs, artists, or albums" /></div><div class="provider-strip"><span class="provider-chip active">Local</span><span class="provider-chip active">Audius • full tracks</span><span class="provider-chip active">MusicBrainz • metadata</span><span class="provider-chip ${connected?'active':''}">Spotify ${connected?'• connected':'• optional'}</span></div><div id="localSearch"><div class="search-subheading"><h2>Local library</h2></div>${cardsHTML(tracks.slice(0,12))}</div><div id="audiusSearch"><div class="catalog-status"><strong>Audius ready.</strong> Type at least 2 characters for full playable public-network tracks.</div></div><div id="metadataSearch"><div class="catalog-status"><strong>MusicBrainz ready.</strong> Metadata results help find recordings even when Soundify cannot legally stream them.</div></div><div id="spotifySearch">${connected?'<div class="catalog-status"><strong>Spotify connected.</strong> Spotify results will also appear.</div>':'<div class="catalog-status"><strong>Spotify optional.</strong> Connect it from Music Sources for official Spotify catalog playback.</div>'}</div>`;let timer;$('#searchInput').addEventListener('input',e=>{const q=e.target.value.trim();const low=q.toLowerCase();const r=tracks.filter(t=>[t.title,t.artist,t.album].some(x=>(x||'').toLowerCase().includes(low)));$('#localSearch').innerHTML=`<div class="search-subheading"><h2>Local library</h2></div>${q?rowsHTML(r.slice(0,300)):cardsHTML(tracks.slice(0,12))}`;bindTrackEvents();clearTimeout(timer);if(q.length>=2)timer=setTimeout(()=>{federatedCatalogSearch(q);if(connected)spotifySearch(q);},450);else{$('#audiusSearch').innerHTML='<div class="catalog-status"><strong>Audius ready.</strong> Type at least 2 characters.</div>';$('#metadataSearch').innerHTML='<div class="catalog-status"><strong>MusicBrainz ready.</strong> Type at least 2 characters.</div>';if(connected)$('#spotifySearch').innerHTML='<div class="catalog-status"><strong>Spotify connected.</strong> Type at least 2 characters.</div>';}});bindTrackEvents();}
function renderLibrary(){const localCount=tracks.filter(t=>t.kind==='local').length;view.innerHTML=`<div class="hero"><h1>Your Library</h1><p>${state.playlists.length} playlists • ${state.liked.size} liked • ${localCount} imported songs</p></div><section class="section"><div class="library-shortcuts"><button class="library-tile" data-view-local><span>♫</span><strong>Local Songs</strong><small>${localCount} tracks</small></button><button class="library-tile liked-tile" data-view-liked><span>♥</span><strong>Liked Songs</strong><small>${state.liked.size} tracks</small></button></div></section><section class="section"><div class="section-title"><h2>Playlists</h2></div><div class="grid">${state.playlists.map((p,i)=>`<article class="card" data-playlist="${p.id}"><div class="cover cover-${(i%6)+1}">♫</div><h3>${esc(p.name)}</h3><p>${p.tracks.length} tracks</p></article>`).join('')}</div></section>`;$('[data-view-local]').onclick=()=>navigate('local');$('[data-view-liked]').onclick=()=>navigate('liked');document.querySelectorAll('[data-playlist]').forEach(el=>el.onclick=()=>navigate('playlist:'+el.dataset.playlist));}
function renderLocal(){const list=tracks.filter(t=>t.kind==='local');const shown=list.slice(0,state.localRenderLimit);view.innerHTML=`<div class="playlist-hero compact"><div class="playlist-cover local-cover">♫</div><div class="playlist-info"><div class="eyebrow">Your Library</div><h1>Local Songs</h1><p>${list.length} imported tracks • stored in this browser</p></div></div><div class="local-toolbar"><button class="primary-wide" id="localImport">＋ Add songs</button><button class="secondary-hero" id="localFolder">▣ Add folder</button><span>Duplicate detection is enabled. Large libraries load in batches.</span></div>${list.length?`<div class="library-limit-note">Showing ${shown.length.toLocaleString()} of ${list.length.toLocaleString()} tracks.</div>${rowsHTML(shown,{removable:true})}${shown.length<list.length?'<div class="load-more-wrap"><button id="loadMoreLocal">Load 500 more</button></div>':''}`:`<div class="empty empty-import"><strong>Your personal library is empty</strong><p>Add individual songs or choose your music folder.</p><button class="primary-wide" id="emptyImport">Choose songs</button></div>`}`;$('#localImport').onclick=()=>$('#songPicker').click();$('#localFolder').onclick=()=>$('#folderPicker').click();if($('#emptyImport'))$('#emptyImport').onclick=()=>$('#songPicker').click();if($('#loadMoreLocal'))$('#loadMoreLocal').onclick=()=>{state.localRenderLimit+=500;renderLocal()};bindTrackEvents();}
function renderLiked(){const list=[...state.liked].map(trackById).filter(Boolean);view.innerHTML=`<div class="playlist-hero"><div class="playlist-cover cover-3">♥</div><div class="playlist-info"><div class="eyebrow">Playlist</div><h1>Liked Songs</h1><p>${list.length} songs</p></div></div>${rowsHTML(list)}`;bindTrackEvents();}
function allKnownTracks(){const map=new Map();tracks.forEach(t=>map.set(t.id,t));Object.values(state.catalogCache).forEach(t=>map.set(t.id,t));Object.values(state.spotifyCache).forEach(t=>map.set(t.id,t));return [...map.values()];}
function renderArtists(){const grouped=new Map();allKnownTracks().forEach(t=>{if(!t.artist)return;const k=t.artist;if(!grouped.has(k))grouped.set(k,{name:k,image:t.artwork||null,count:0});const a=grouped.get(k);a.count++;if(!a.image&&t.artwork)a.image=t.artwork;});view.innerHTML=`<div class="hero"><h1>Artists</h1><p>Artists in your library.</p></div><div class="artist-grid">${[...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(a=>`<article class="artist-card" data-artist="${esc(a.name)}"><div class="artist-avatar">${a.image?`<img class="cover-img" src="${esc(a.image)}">`:'♪'}</div><h3>${esc(a.name)}</h3><p>${a.count} track${a.count===1?'':'s'}</p></article>`).join('')||'<div class="empty">No artists yet.</div>'}</div>`;document.querySelectorAll('[data-artist]').forEach(el=>el.onclick=()=>showArtist(el.dataset.artist));}
function showArtist(name){const list=allKnownTracks().filter(t=>t.artist===name),playable=list.filter(canPlayTrack);const image=list.find(t=>t.artwork)?.artwork;view.innerHTML=`<div class="entity-hero">${image?`<img src="${esc(image)}" class="entity-art round" alt="">`:`<div class="entity-art round fallback-art">♪</div>`}<div><div class="eyebrow">Artist</div><h1>${esc(name)}</h1><p>${list.length} known tracks • ${playable.length} full-playable${sourceSummary(playable)?' • '+esc(sourceSummary(playable)):''}</p><div class="hero-actions">${playable.length?'<button class="import-hero" id="playArtist">▶ Play</button>':''}<button class="secondary-hero" id="backArtists">All artists</button></div></div></div><section class="section"><div class="section-title"><h2>Popular tracks</h2></div>${rowsHTML(list)}</section>`;if($('#playArtist'))$('#playArtist').onclick=()=>{state.queue=playable.map(t=>t.id);save();playTrack(playable[0].id)};$('#backArtists').onclick=()=>navigate('artists');bindTrackEvents();}
function renderAlbums(){const grouped=new Map();allKnownTracks().forEach(t=>{if(!t.album)return;const k=`${t.artist}|||${t.album}`;if(!grouped.has(k))grouped.set(k,{name:t.album,artist:t.artist,image:t.artwork||null,count:0});const a=grouped.get(k);a.count++;if(!a.image&&t.artwork)a.image=t.artwork;});view.innerHTML=`<div class="hero"><h1>Albums</h1><p>Albums in your library.</p></div><div class="album-grid">${[...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(a=>`<article class="album-card" data-album="${esc(a.artist)}|||${esc(a.name)}"><div class="album-art">${a.image?`<img class="cover-img" src="${esc(a.image)}">`:'♫'}</div><h3>${esc(a.name)}</h3><p>${esc(a.artist)} • ${a.count} tracks</p></article>`).join('')||'<div class="empty">No albums yet.</div>'}</div>`;document.querySelectorAll('[data-album]').forEach(el=>el.onclick=()=>{const [artist,...rest]=el.dataset.album.split('|||');showAlbum(artist,rest.join('|||'));});}
function showAlbum(artist,album){const list=allKnownTracks().filter(t=>t.artist===artist&&t.album===album),playable=list.filter(canPlayTrack),image=list.find(t=>t.artwork)?.artwork;view.innerHTML=`<div class="entity-hero">${image?`<img src="${esc(image)}" class="entity-art" alt="">`:`<div class="entity-art fallback-art">♫</div>`}<div><div class="eyebrow">Album</div><h1>${esc(album)}</h1><p><button class="text-link prominent" data-artist-link="${esc(artist)}">${esc(artist)}</button> • ${list.length} tracks • ${playable.length} full-playable</p><div class="hero-actions">${playable.length?'<button class="import-hero" id="playAlbum">▶ Play</button>':''}</div></div></div>${rowsHTML(list)}`;if($('#playAlbum'))$('#playAlbum').onclick=()=>{state.queue=playable.map(t=>t.id);save();playTrack(playable[0].id)};bindTrackEvents();}

function recommendationScore(t, seed){let s=0;if(!seed)return 0;if(t.id===seed.id)return-999;if(t.artist&&t.artist===seed.artist)s+=5;if(t.album&&t.album===seed.album)s+=3;if(state.liked.has(t.id))s+=2;if(state.recently.includes(t.id))s-=1;return s+Math.random()*.5}
function getRecommendations(limit=18){const seed=trackById(state.currentId)||state.recently.map(trackById).find(Boolean)||tracks[0];return allKnownTracks().filter(t=>t&&t.id!==seed?.id).sort((a,b)=>recommendationScore(b,seed)-recommendationScore(a,seed)).slice(0,limit)}
function renderDiscover(){const recs=getRecommendations();const seed=trackById(state.currentId)||state.recently.map(trackById).find(Boolean);view.innerHTML=`<div class="hero"><h1>Discover</h1><p>Music picked from your listening history and library.</p></div><div class="discover-banner"><div class="eyebrow">MADE FOR YOU</div><h2>${seed?`Because you played ${esc(seed.title)}`:'Start listening to personalize this page'}</h2><p>Based on what you listen to.</p></div><section class="section"><div class="section-title"><h2>Recommended for you</h2></div>${cardsHTML(recs)}</section>`;bindTrackEvents();}
function renderSettings(){const st=state.settings;view.innerHTML=`<div class="hero"><h1>Settings</h1><p>Playback and interface preferences are stored locally.</p></div><div class="settings-grid"><div class="setting-card"><h3>Compact library</h3><p>Fit more tracks and cards on screen.</p><div class="toggle-row"><span>Compact density</span><button class="switch ${st.compact?'on':''}" id="compactToggle"></button></div></div><div class="setting-card"><h3>Autoplay queue</h3><p>Continue to the next queued track after a song finishes.</p><div class="toggle-row"><span>Autoplay</span><button class="switch ${st.autoplay?'on':''}" id="autoplayToggle"></button></div></div><div class="setting-card"><h3>Delete protection</h3><p>Ask before deleting playlists or local songs.</p><div class="toggle-row"><span>Confirmation</span><button class="switch ${st.confirmDelete?'on':''}" id="confirmToggle"></button></div></div><div class="setting-card"><h3>Mini player</h3><p>Collapse Soundify into a playback-only window.</p><button class="pill secondary" id="miniPlayerBtn">Toggle mini player</button></div><div class="setting-card"><h3>Keyboard shortcuts</h3><div class="shortcut-table"><span>Play / pause</span><span class="kbd">Space</span><span>Next track</span><span class="kbd">→</span><span>Previous track</span><span class="kbd">←</span><span>Now Playing</span><span class="kbd">N</span><span>Search</span><span class="kbd">/</span></div></div><div class="setting-card"><h3>Storage</h3><p>${tracks.filter(t=>t.kind==='local').length} imported songs. Request persistent browser storage to reduce eviction risk.</p><div class="setting-actions"><button class="pill secondary" id="storageInfoBtn">Storage info</button><button class="pill secondary" id="persistStorageBtn">Protect local library</button></div></div><div class="setting-card"><h3>Playback sources</h3><p>Local/Audius tracks play as full sources. Spotify playback uses the official connected account when configured.</p><button class="pill secondary" id="sourceSettingsBtn">Music sources</button></div></div>`;$('#compactToggle').onclick=()=>{state.settings.compact=!state.settings.compact;applySettings();save();renderSettings()};$('#autoplayToggle').onclick=()=>{state.settings.autoplay=!state.settings.autoplay;save();renderSettings()};$('#confirmToggle').onclick=()=>{state.settings.confirmDelete=!state.settings.confirmDelete;save();renderSettings()};$('#miniPlayerBtn').onclick=async()=>{const enabled=!document.documentElement.classList.contains('mini-player');document.documentElement.classList.toggle('mini-player',enabled);try{await window.soundifyDesktop?.setMiniPlayer?.(enabled)}catch(e){console.warn(e)}};$('#storageInfoBtn').onclick=async()=>{let msg='Songs use IndexedDB; preferences use localStorage.';try{const e=await navigator.storage?.estimate?.();if(e)msg+=` ${(e.usage/1048576).toFixed(1)} MB used.`}catch{}toast(msg)};$('#persistStorageBtn').onclick=async()=>{try{const ok=await navigator.storage?.persist?.();toast(ok?'Persistent storage enabled':'Browser did not grant persistent storage')}catch{toast('Persistent storage is not available here')}};$('#sourceSettingsBtn').onclick=openMusicSources;}
function applySettings(){document.documentElement.classList.toggle('compact-ui',!!state.settings.compact);audio.volume=Math.max(0,Math.min(1,state.settings.volume??.75));if($('#volumeBar'))$('#volumeBar').value=audio.volume;}
function openNowPlaying(){const t=trackById(state.currentId);if(!t)return toast('Play a track first');$('#npTitle').textContent=t.title;$('#npArtist').textContent=t.artist||'Unknown artist';$('#npAlbum').textContent=t.album||'';$('#npArtwork').className=`np-art ${coverClass(t)}`;$('#npArtwork').innerHTML=coverInner(t);$('#lyricsContent').textContent=state.lyrics[t.id]||'No lyrics saved for this track.';$('#npLike').textContent=state.liked.has(t.id)?'♥ Liked':'♡ Like';$('#nowPlayingOverlay').classList.add('open');$('#nowPlayingOverlay').setAttribute('aria-hidden','false');}
function closeNowPlaying(){$('#nowPlayingOverlay').classList.remove('open');$('#nowPlayingOverlay').setAttribute('aria-hidden','true')}
function editCurrentLyrics(){const t=trackById(state.currentId);if(!t)return;const current=state.lyrics[t.id]||'';const text=prompt(`Lyrics for ${t.title}`,current);if(text===null)return;if(text.trim())state.lyrics[t.id]=text.trim();else delete state.lyrics[t.id];save();$('#lyricsContent').textContent=state.lyrics[t.id]||'No lyrics saved for this track.';toast('Lyrics saved locally');}

function renderPlaylist(id){const p=state.playlists.find(x=>x.id===id);if(!p)return navigate('library');const list=p.tracks.map(trackById).filter(Boolean);view.innerHTML=`<div class="playlist-hero"><div class="playlist-cover cover-2">♫</div><div class="playlist-info"><div class="eyebrow">Playlist</div><h1>${esc(p.name)}</h1><p>${list.length} songs • drag rows to reorder</p></div></div><div class="playlist-actions"><button class="play-btn" id="playPlaylist" style="width:52px;height:52px;background:var(--accent)">▶</button><button class="pill secondary" id="renamePlaylist">Rename</button><button class="pill secondary" id="deletePlaylist">Delete</button></div><div class="playlist-edit-list">${list.map((t,i)=>`<div class="playlist-edit-row" draggable="true" data-ptrack="${t.id}" data-pindex="${i}"><span class="drag-handle">⋮⋮</span>${smallCover(t)}<div class="track-text"><strong>${esc(t.title)}</strong><span>${esc(t.artist)} • ${esc(t.album)}</span></div><button class="more-mini" data-next="${t.id}" title="Play next">⇥</button><button class="more-mini" data-add="${t.id}" title="Add to another playlist">＋</button><button class="remove-mini" data-remove-from-playlist="${t.id}" title="Remove from playlist">×</button></div>`).join('')||'<div class="empty">Playlist is empty.</div>'}</div>`;$('#playPlaylist').onclick=()=>{if(list.length){state.queue=list.map(t=>t.id);save();playTrack(list[0].id)}};$('#renamePlaylist').onclick=()=>openRenameModal(p);$('#deletePlaylist').onclick=()=>deletePlaylist(p.id);bindPlaylistEditor(p);bindTrackEvents();}
function renderPlaylists(){$('#playlistList').innerHTML=state.playlists.map(p=>`<div class="playlist-link" data-side-playlist="${p.id}">${esc(p.name)}</div>`).join('');document.querySelectorAll('[data-side-playlist]').forEach(el=>el.onclick=()=>navigate('playlist:'+el.dataset.sidePlaylist));}

function bindTrackEvents(){document.querySelectorAll('[data-track]').forEach(el=>el.onclick=e=>{if(e.target.closest('[data-like],[data-add],[data-remove],[data-play],[data-next],[data-queue-add],[data-artist-link],[data-album-link]'))return;const t=trackById(el.dataset.track);if(canPlayTrack(t))playTrack(el.dataset.track);});document.querySelectorAll('[data-play]').forEach(el=>el.onclick=e=>{e.stopPropagation();playTrack(el.dataset.play)});document.querySelectorAll('[data-like]').forEach(el=>el.onclick=e=>{e.stopPropagation();toggleLike(el.dataset.like);render()});document.querySelectorAll('[data-add]').forEach(el=>el.onclick=e=>{e.stopPropagation();openAddToPlaylist(el.dataset.add)});document.querySelectorAll('[data-remove]').forEach(el=>el.onclick=e=>{e.stopPropagation();removeLocal(el.dataset.remove)});document.querySelectorAll('[data-next]').forEach(el=>el.onclick=e=>{e.stopPropagation();playNext(el.dataset.next)});document.querySelectorAll('[data-queue-add]').forEach(el=>el.onclick=e=>{e.stopPropagation();addToQueue(el.dataset.queueAdd)});document.querySelectorAll('[data-artist-link]').forEach(el=>el.onclick=e=>{e.stopPropagation();showArtist(el.dataset.artistLink)});document.querySelectorAll('[data-album-link]').forEach(el=>el.onclick=e=>{e.stopPropagation();const [artist,...album]=el.dataset.albumLink.split('|||');showAlbum(artist,album.join('|||'))});}
async function ensureSrc(t){if(t.kind==='audius')return t.streamUrl;if(t.kind!=='local')return t.src;if(objectUrls.has(t.id))return objectUrls.get(t.id);const rec=await dbGet(t.id);if(!rec?.file)throw new Error('Audio file missing');const url=URL.createObjectURL(rec.file);objectUrls.set(t.id,url);return url;}
async function playTrack(id){const t=trackById(id);if(!t)return;if(!canPlayTrack(t))return toast('This result is metadata-only and has no full playback source.');try{if(t.kind==='spotify')return playSpotifyTrack(t);state.currentSource=t.kind==='audius'?'audius':'local';if(state.spotifyPlayer&&state.spotifyReady)try{await state.spotifyPlayer.pause()}catch{}if(state.currentId!==id){state.currentId=id;audio.src=await ensureSrc(t);audio.load();updatePlayerMeta();}state.recently=[id,...state.recently.filter(x=>x!==id)].slice(0,50);save();await audio.play();$('#playBtn').textContent='❚❚';renderQueue();}catch(e){console.error(e);toast(e?.message?`Playback failed: ${e.message}`:'Playback source unavailable');}}
function updatePlayerMeta(){const t=trackById(state.currentId);if(!t)return;$('#playerTitle').textContent=t.title;$('#playerArtist').textContent=t.artist;const c=$('#playerCover');c.className='mini-cover '+coverClass(t);c.innerHTML=coverInner(t,'mini-cover-img');$('#likeCurrent').textContent=state.liked.has(t.id)?'♥':'♡';$('#likeCurrent').classList.toggle('active',state.liked.has(t.id));}
function toggleLike(id){state.liked.has(id)?state.liked.delete(id):state.liked.add(id);save();updatePlayerMeta();toast(state.liked.has(id)?'Added to Liked Songs':'Removed from Liked Songs');}
async function removeLocal(id){const t=trackById(id);if(!t||t.kind!=='local')return;if(state.settings.confirmDelete&& !confirm(`Remove “${t.title}” from Soundify?`))return;if(state.currentId===id){audio.pause();audio.removeAttribute('src');state.currentId=null;$('#playerTitle').textContent='Select a track';$('#playerArtist').textContent='Soundify';}if(objectUrls.has(id)){URL.revokeObjectURL(objectUrls.get(id));objectUrls.delete(id)}await dbDelete(id);tracks=tracks.filter(x=>x.id!==id);state.queue=state.queue.filter(x=>x!==id);state.liked.delete(id);state.recently=state.recently.filter(x=>x!==id);state.playlists.forEach(p=>p.tracks=p.tracks.filter(x=>x!==id));save();render();toast('Song removed');}
function nextTrack(){if(state.currentSource==='spotify'&&state.spotifyPlayer)return state.spotifyPlayer.nextTrack();if(!state.queue.length)return;if(!state.currentId)return playTrack(state.queue[0]);let i=state.queue.indexOf(state.currentId);if(state.shuffle){const ids=state.queue.filter(x=>x!==state.currentId);return playTrack(ids[Math.floor(Math.random()*ids.length)]||state.currentId)}i=(i+1)%state.queue.length;playTrack(state.queue[i]);}
function prevTrack(){if(state.currentSource==='spotify'&&state.spotifyPlayer)return state.spotifyPlayer.previousTrack();if(!state.queue.length)return;let i=state.queue.indexOf(state.currentId);if(i<0)i=0;i=(i-1+state.queue.length)%state.queue.length;playTrack(state.queue[i]);}
function renderQueue(){const q=$('#queueList');q.innerHTML=`<div class="queue-toolbar"><button id="clearQueueBtn">Clear</button><span>${state.queue.length} tracks</span></div>`+state.queue.map((id,i)=>{const t=trackById(id);if(!t)return'';return`<div class="queue-item ${id===state.currentId?'current':''}" draggable="true" data-q="${id}" data-qindex="${i}"><span class="queue-drag">⋮⋮</span>${smallCover(t)}<div class="track-text"><strong>${esc(t.title)}</strong><span>${esc(t.artist)}</span></div><button class="queue-remove" data-qremove="${i}">×</button></div>`}).join('');$('#clearQueueBtn').onclick=()=>{state.queue=state.currentId?[state.currentId]:[];save();renderQueue();toast('Queue cleared')};document.querySelectorAll('[data-q]').forEach(el=>el.onclick=e=>{if(e.target.closest('[data-qremove]'))return;playTrack(el.dataset.q)});document.querySelectorAll('[data-qremove]').forEach(b=>b.onclick=e=>{e.stopPropagation();state.queue.splice(+b.dataset.qremove,1);save();renderQueue()});bindQueueDnD();}


function addToQueue(id){if(!trackById(id))return;state.queue.push(id);save();renderQueue();toast('Added to queue');}
function playNext(id){if(!trackById(id))return;const cur=state.queue.indexOf(state.currentId);const pos=cur>=0?cur+1:0;state.queue.splice(pos,0,id);save();renderQueue();toast('Will play next');}
function bindQueueDnD(){let from=null;document.querySelectorAll('[data-qindex]').forEach(el=>{el.addEventListener('dragstart',()=>{from=+el.dataset.qindex;el.classList.add('dragging')});el.addEventListener('dragend',()=>el.classList.remove('dragging'));el.addEventListener('dragover',e=>e.preventDefault());el.addEventListener('drop',e=>{e.preventDefault();const to=+el.dataset.qindex;if(from===null||from===to)return;const [m]=state.queue.splice(from,1);state.queue.splice(to,0,m);save();renderQueue();from=null;});});}
function bindPlaylistEditor(p){let from=null;document.querySelectorAll('[data-pindex]').forEach(el=>{el.addEventListener('dragstart',()=>{from=+el.dataset.pindex;el.classList.add('dragging')});el.addEventListener('dragend',()=>el.classList.remove('dragging'));el.addEventListener('dragover',e=>e.preventDefault());el.addEventListener('drop',e=>{e.preventDefault();const to=+el.dataset.pindex;if(from===null||from===to)return;const [m]=p.tracks.splice(from,1);p.tracks.splice(to,0,m);save();renderPlaylist(p.id);from=null;});});document.querySelectorAll('[data-remove-from-playlist]').forEach(b=>b.onclick=e=>{e.stopPropagation();p.tracks=p.tracks.filter(id=>id!==b.dataset.removeFromPlaylist);save();renderPlaylist(p.id);toast('Removed from playlist')});}
function deletePlaylist(id){const p=state.playlists.find(x=>x.id===id);if(!p)return;if(state.settings.confirmDelete&& !confirm(`Delete playlist “${p.name}”?`))return;state.playlists=state.playlists.filter(x=>x.id!==id);save();navigate('library');toast('Playlist deleted');}
function normalizeAudiusTrack(x){const id=x.id||x.track_id;const artwork=x.artwork||{};const t={id:'au_'+id,audiusId:id,title:x.title||'Unknown',artist:x.user?.name||x.user?.handle||'Unknown Artist',album:x.album_name||x.playlist_name||x.genre||'Audius',artwork:artwork['480x480']||artwork['1000x1000']||artwork['150x150']||null,duration:formatTime(+x.duration||0),durationSec:+x.duration||0,kind:'audius',cover:'cover-3',streamUrl:`https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SoundifyV9`,permalink:x.permalink||null};state.catalogCache[t.id]=t;return t;}
async function audiusSearch(q){
  const box=$('#audiusSearch'); if(!box)return [];
  box.innerHTML='<div class="search-inline-loading"><div class="search-spinner"></div><span>Searching more full tracks…</span></div>';
  const hosts=['https://api.audius.co','https://discoveryprovider.audius.co'];let lastError;
  for(const host of hosts){try{
    const url=`${host}/v1/tracks/search?`+new URLSearchParams({query:q,limit:'25',app_name:'SoundifyV13'});
    const r=await fetch(url);if(!r.ok)throw new Error(`HTTP ${r.status}`);const d=await r.json();
    const list=(d.data||[]).filter(x=>x&&(x.id||x.track_id)).map(normalizeAudiusTrack);save();
    const top=$('#searchTop');if(top&&top.dataset.query===q&&top.dataset.hasResult!=='1'&&list[0])setSearchTopResult(list[0],q);
    box.innerHTML=list.length?`<div class="search-subheading"><h2>More songs</h2><span>${list.length} full tracks</span></div>${rowsHTML(list.slice(0,12))}`:`<div class="catalog-status small">No additional full tracks found.</div>`;
    if(!list.length)setSearchTopResult(null,q);bindTrackEvents();return list;
  }catch(e){lastError=e;console.warn('Audius host failed',host,e);}}
  setSearchTopResult(null,q);box.innerHTML=`<div class="catalog-status small">Full-track search is temporarily unavailable${lastError?.message?`: ${esc(lastError.message)}`:''}.</div>`;return [];
}
let lastMusicBrainzCall=0;
function mbArtist(x){return (x['artist-credit']||[]).map(a=>a.name||a.artist?.name).filter(Boolean).join(' & ')||'Unknown Artist';}
async function musicBrainzSearch(q){const box=$('#metadataSearch');box.innerHTML='<div class="catalog-status">Searching MusicBrainz metadata…</div>';const wait=Math.max(0,1100-(Date.now()-lastMusicBrainzCall));if(wait)await new Promise(r=>setTimeout(r,wait));lastMusicBrainzCall=Date.now();try{const url='https://musicbrainz.org/ws/2/recording/?'+new URLSearchParams({query:q,limit:'20',fmt:'json'});const r=await fetch(url,{headers:{Accept:'application/json'}});if(!r.ok)throw new Error(`HTTP ${r.status}`);const d=await r.json();const rows=(d.recordings||[]).map(x=>({title:x.title||'Unknown recording',artist:mbArtist(x),album:x.releases?.[0]?.title||'Recording metadata',duration:x.length?formatTime(x.length/1000):'',score:x.score||0}));box.innerHTML=`<div class="search-subheading"><h2>Catalog matches</h2><span>${rows.length} matches</span></div><div class="metadata-table">${rows.map((t,i)=>`<div class="metadata-row"><span>${i+1}</span><div><strong>${esc(t.title)}</strong><small>${esc(t.artist)}${t.album?' • '+esc(t.album):''}</small></div><span>${t.duration}</span><span class="match-score">${t.score}%</span></div>`).join('')||'<div class="empty">No metadata matches.</div>'}</div><div class="catalog-status small">These matches are informational when no playable source is available.</div>`;}catch(e){console.error(e);box.innerHTML=`<div class="catalog-status"><strong>MusicBrainz unavailable.</strong> ${esc(e.message)}</div>`;}}
async function federatedCatalogSearch(q){await audiusSearch(q);}
function openCreatePlaylist(){$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal"><h3>Create playlist</h3><input id="playlistName" placeholder="Playlist name" maxlength="40"><div class="modal-actions"><button class="secondary" id="cancelModal">Cancel</button><button class="primary" id="savePlaylist">Create</button></div></div></div>`;$('#playlistName').focus();$('#cancelModal').onclick=closeModal;$('#savePlaylist').onclick=()=>{const name=$('#playlistName').value.trim()||'My Playlist';const id='p'+Date.now();state.playlists.push({id,name,tracks:[]});save();closeModal();render();navigate('playlist:'+id);};}
function openRenameModal(p){$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal"><h3>Rename playlist</h3><input id="playlistName" value="${esc(p.name)}" maxlength="40"><div class="modal-actions"><button class="secondary" id="cancelModal">Cancel</button><button class="primary" id="savePlaylist">Save</button></div></div></div>`;$('#cancelModal').onclick=closeModal;$('#savePlaylist').onclick=()=>{p.name=$('#playlistName').value.trim()||p.name;save();closeModal();render();};}
function openAddToPlaylist(trackId){const t=trackById(trackId);if(t?.kind==='spotify'){state.spotifyCache[t.id]=t;save();}$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal"><h3>Add to playlist</h3><div class="playlist-choices">${state.playlists.map(p=>`<button data-pick-playlist="${p.id}">${esc(p.name)} <span>${p.tracks.includes(trackId)?'✓':''}</span></button>`).join('')||'<p>No playlists yet.</p>'}</div><div class="modal-actions"><button class="secondary" id="cancelModal">Close</button><button class="primary" id="newFromAdd">New playlist</button></div></div></div>`;$('#cancelModal').onclick=closeModal;$('#newFromAdd').onclick=()=>{closeModal();openCreatePlaylist()};document.querySelectorAll('[data-pick-playlist]').forEach(b=>b.onclick=()=>{const p=state.playlists.find(x=>x.id===b.dataset.pickPlaylist);if(!p.tracks.includes(trackId))p.tracks.push(trackId);save();closeModal();toast(`Added to ${p.name}`);});}
function closeModal(){$('#modalRoot').innerHTML='';}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('show'),2200)}
function formatTime(v){if(!isFinite(v))return'0:00';const m=Math.floor(v/60),s=Math.floor(v%60);return`${m}:${String(s).padStart(2,'0')}`}

// ---------- Spotify official integration (PKCE + Web Playback SDK) ----------
function spotifyRedirectUri(){return `${location.origin}${location.pathname}`;}
function isSpotifyConnected(){return !!localStorage.getItem(SPOTIFY_TOKEN_KEY);}
function updateSpotifyButton(){const b=$('#spotifyConnectBtn');if(!b)return;const on=isSpotifyConnected();b.textContent='♫';b.title=on?'Music sources • Spotify connected':'Music sources';b.setAttribute('aria-label',b.title);b.classList.toggle('connected',on);}
function openMusicSources(){const connected=isSpotifyConnected();$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal source-modal"><div class="source-head"><div><h3>Music Sources</h3><p>Soundify combines full-playback sources and catalog metadata without presenting previews as full tracks.</p></div><button class="modal-x" id="cancelModal">×</button></div><div class="source-options"><button class="source-card primary-source" id="sourceFiles"><span>＋</span><div><strong>Local files</strong><small>Full playback for MP3, M4A, WAV, OGG or FLAC you own</small></div></button><button class="source-card" id="sourceFolder"><span>▣</span><div><strong>Music folder</strong><small>Bulk-import your personal library</small></div></button><button class="source-card" id="sourceSearch"><span>◎</span><div><strong>Audius + MusicBrainz</strong><small>No account needed • full Audius streams where exposed + broad metadata</small></div></button><button class="source-card" id="sourceSpotify"><span>●</span><div><strong>${connected?'Spotify connected':'Spotify (optional)'}</strong><small>${connected?'Official Spotify catalog enabled':'Requires your own Spotify Developer Client ID'}</small></div></button></div><p class="source-note-big"><strong>Important:</strong> “All songs” is a licensing problem, not a missing-code problem. Soundify plays full audio only when a source exposes a legitimate full stream, through an official connected subscription, or when you imported the file.</p></div></div>`;$('#cancelModal').onclick=closeModal;$('#sourceFiles').onclick=()=>{closeModal();$('#songPicker').click()};$('#sourceFolder').onclick=()=>{closeModal();$('#folderPicker').click()};$('#sourceSearch').onclick=()=>{closeModal();navigate('search')};$('#sourceSpotify').onclick=()=>{closeModal();connected?navigate('search'):openSpotifySetup()};}
function openSpotifySetup(){const client=localStorage.getItem(SPOTIFY_CLIENT_KEY)||'';$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal"><h3>Connect Spotify</h3><p class="setup-help">This uses Spotify's official Web API + Web Playback SDK. Full playback requires Spotify Premium. Create a Spotify Developer app, copy its Client ID, and add this exact Redirect URI:</p><code class="setup-code">${esc(spotifyRedirectUri())}</code><label>Spotify Client ID</label><input id="spotifyClientId" value="${esc(client)}" placeholder="Paste Client ID"><div class="modal-actions"><button class="secondary" id="cancelModal">Cancel</button>${isSpotifyConnected()?'<button class="secondary" id="disconnectSpotify">Disconnect</button>':''}<button class="primary" id="startSpotify">Connect</button></div><p class="wide-note">Use 127.0.0.1 for local development. Spotify no longer accepts localhost aliases for redirect URIs.</p></div></div>`;$('#cancelModal').onclick=closeModal;$('#startSpotify').onclick=()=>{const id=$('#spotifyClientId').value.trim();if(!id)return toast('Paste your Spotify Client ID');localStorage.setItem(SPOTIFY_CLIENT_KEY,id);beginSpotifyAuth();};if($('#disconnectSpotify'))$('#disconnectSpotify').onclick=disconnectSpotify;}
function randomString(n=64){const a=new Uint8Array(n);crypto.getRandomValues(a);return Array.from(a,b=>(b%36).toString(36)).join('');}
async function sha256(s){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));}
function base64url(buf){return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');}
async function beginSpotifyAuth(){const clientId=localStorage.getItem(SPOTIFY_CLIENT_KEY);if(!clientId)return openSpotifySetup();const verifier=randomString(72),challenge=base64url(await sha256(verifier)),oauthState=randomString(24);sessionStorage.setItem('spotify_verifier',verifier);sessionStorage.setItem('spotify_oauth_state',oauthState);const scopes=['streaming','user-read-email','user-read-private','user-modify-playback-state','user-read-playback-state','playlist-read-private','user-library-read'];const u=new URL('https://accounts.spotify.com/authorize');u.search=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:spotifyRedirectUri(),scope:scopes.join(' '),code_challenge_method:'S256',code_challenge:challenge,state:oauthState}).toString();location.href=u.toString();}
async function handleSpotifyCallback(){const params=new URLSearchParams(location.search),code=params.get('code');if(!code)return;const returnedState=params.get('state'),expected=sessionStorage.getItem('spotify_oauth_state');if(expected&&returnedState!==expected){toast('Spotify login state mismatch');return;}const verifier=sessionStorage.getItem('spotify_verifier'),clientId=localStorage.getItem(SPOTIFY_CLIENT_KEY);if(!verifier||!clientId)return toast('Spotify login setup missing');try{const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,grant_type:'authorization_code',code,redirect_uri:spotifyRedirectUri(),code_verifier:verifier})});const d=await r.json();if(!r.ok)throw new Error(d.error_description||d.error||'Token exchange failed');storeSpotifyTokens(d);history.replaceState({},'',location.pathname);toast('Spotify connected');}catch(e){console.error(e);toast(`Spotify connect failed: ${e.message}`);}}
function storeSpotifyTokens(d){if(d.access_token)localStorage.setItem(SPOTIFY_TOKEN_KEY,d.access_token);if(d.refresh_token)localStorage.setItem(SPOTIFY_REFRESH_KEY,d.refresh_token);localStorage.setItem(SPOTIFY_EXPIRES_KEY,String(Date.now()+(d.expires_in||3600)*1000-60000));}
async function getSpotifyToken(){let token=localStorage.getItem(SPOTIFY_TOKEN_KEY),exp=+localStorage.getItem(SPOTIFY_EXPIRES_KEY)||0;if(token&&Date.now()<exp)return token;const refresh=localStorage.getItem(SPOTIFY_REFRESH_KEY),clientId=localStorage.getItem(SPOTIFY_CLIENT_KEY);if(!refresh||!clientId)return null;const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refresh,client_id:clientId})});const d=await r.json();if(!r.ok){disconnectSpotify(false);return null;}storeSpotifyTokens({...d,refresh_token:d.refresh_token||refresh});return d.access_token;}
async function spotifyApi(path,opts={}){const token=await getSpotifyToken();if(!token)throw new Error('Spotify not connected');const r=await fetch(`https://api.spotify.com/v1${path}`,{...opts,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...(opts.headers||{})}});if(r.status===204)return null;const d=await r.json().catch(()=>null);if(!r.ok){if(r.status===429)throw new Error(`Rate limited. Retry after ${r.headers.get('Retry-After')||'a moment'}s`);throw new Error(d?.error?.message||`Spotify error ${r.status}`);}return d;}
function normalizeSpotifyTrack(x){const t={id:'sp_'+x.id,spotifyId:x.id,uri:x.uri,title:x.name,artist:(x.artists||[]).map(a=>a.name).join(', '),album:x.album?.name||'Spotify',artwork:x.album?.images?.[0]?.url||null,duration:formatTime((x.duration_ms||0)/1000),durationSec:(x.duration_ms||0)/1000,kind:'spotify',cover:'cover-5'};state.spotifyCache[t.id]=t;return t;}
async function spotifySearch(q){const box=$('#spotifySearch');box.innerHTML='<div class="catalog-status">Searching Spotify…</div>';try{const d=await spotifyApi(`/search?${new URLSearchParams({q,type:'track',limit:'30'})}`);const list=(d.tracks?.items||[]).filter(Boolean).map(normalizeSpotifyTrack);save();box.innerHTML=`<div class="search-subheading"><h2>Spotify catalog</h2><span class="online-badge">${list.length} results</span></div>${rowsHTML(list,{spotify:true})}`;bindTrackEvents();}catch(e){console.error(e);box.innerHTML=`<div class="catalog-status"><strong>Spotify search failed.</strong> ${esc(e.message)}</div>`;}}
function loadSpotifySDK(){return new Promise((resolve,reject)=>{if(window.Spotify)return resolve();if(!document.querySelector('script[data-spotify-sdk]')){window.onSpotifyWebPlaybackSDKReady=()=>resolve();const s=document.createElement('script');s.src='https://sdk.scdn.co/spotify-player.js';s.async=true;s.dataset.spotifySdk='1';s.onerror=()=>reject(new Error('Spotify SDK did not load'));document.head.appendChild(s);}let n=0;const t=setInterval(()=>{if(window.Spotify){clearInterval(t);resolve()}else if(++n>150){clearInterval(t);reject(new Error('Spotify SDK did not load'))}},100);});}
async function initSpotifyPlayer(){if(!isSpotifyConnected()||state.spotifyReady)return;await loadSpotifySDK();const player=new Spotify.Player({name:'Soundify Web Player',getOAuthToken:async cb=>cb(await getSpotifyToken()),volume:+$('#volumeBar').value||.75,enableMediaSession:true});state.spotifyPlayer=player;player.addListener('ready',({device_id})=>{state.spotifyDeviceId=device_id;state.spotifyReady=true;updateSpotifyButton();});player.addListener('not_ready',()=>{state.spotifyReady=false});player.addListener('initialization_error',({message})=>toast(`Spotify init: ${message}`));player.addListener('authentication_error',({message})=>toast(`Spotify auth: ${message}`));player.addListener('account_error',({message})=>toast(`Spotify Premium required: ${message}`));player.addListener('playback_error',({message})=>toast(`Spotify playback: ${message}`));player.addListener('player_state_changed',s=>{if(!s)return;state.spotifyState=s;state.currentSource='spotify';const cur=s.track_window.current_track;if(cur){const cached=normalizeSpotifyTrack({id:cur.id,uri:cur.uri,name:cur.name,duration_ms:cur.duration_ms,artists:cur.artists,album:cur.album});state.currentId=cached.id;state.recently=[cached.id,...state.recently.filter(x=>x!==cached.id)].slice(0,50);save();updatePlayerMeta();}$('#playBtn').textContent=s.paused?'▶':'❚❚';$('#currentTime').textContent=formatTime(s.position/1000);$('#duration').textContent=formatTime(s.duration/1000);$('#seekBar').value=s.duration?(s.position/s.duration)*100:0;});await player.connect();}
async function playSpotifyTrack(t){if(!isSpotifyConnected())return openSpotifySetup();audio.pause();audio.removeAttribute('src');state.currentSource='spotify';await initSpotifyPlayer();if(!state.spotifyReady||!state.spotifyDeviceId){toast('Spotify player is starting… click again in a second');return;}await state.spotifyPlayer.activateElement();await spotifyApi(`/me/player/play?device_id=${encodeURIComponent(state.spotifyDeviceId)}`,{method:'PUT',body:JSON.stringify({uris:[t.uri]})});state.currentId=t.id;state.recently=[t.id,...state.recently.filter(x=>x!==t.id)].slice(0,50);save();updatePlayerMeta();}
function disconnectSpotify(show=true){try{state.spotifyPlayer?.disconnect()}catch{}[SPOTIFY_TOKEN_KEY,SPOTIFY_REFRESH_KEY,SPOTIFY_EXPIRES_KEY].forEach(k=>localStorage.removeItem(k));state.spotifyReady=false;state.spotifyPlayer=null;state.spotifyDeviceId=null;closeModal();updateSpotifyButton();if(show)toast('Spotify disconnected');}

$('#playBtn').onclick=async()=>{if(state.currentSource==='spotify'&&state.spotifyPlayer){await state.spotifyPlayer.togglePlay();return;}if(!state.currentId)return playTrack(state.queue[0]);if(audio.paused){audio.play();$('#playBtn').textContent='❚❚'}else{audio.pause();$('#playBtn').textContent='▶'}};
$('#nextBtn').onclick=nextTrack;$('#prevBtn').onclick=prevTrack;
$('#shuffleBtn').onclick=()=>{state.shuffle=!state.shuffle;$('#shuffleBtn').classList.toggle('active',state.shuffle);toast(state.shuffle?'Shuffle on':'Shuffle off')};
$('#repeatBtn').onclick=()=>{state.repeat=!state.repeat;$('#repeatBtn').classList.toggle('active',state.repeat);toast(state.repeat?'Repeat one':'Repeat off')};
$('#likeCurrent').onclick=()=>{if(state.currentId)toggleLike(state.currentId)};
$('#volumeBar').oninput=async e=>{const v=+e.target.value;audio.volume=v;state.settings.volume=v;save();if(state.currentSource==='spotify'&&state.spotifyPlayer)try{await state.spotifyPlayer.setVolume(v)}catch{}};audio.volume=.75;
$('#seekBar').oninput=async e=>{const pct=+e.target.value/100;if(state.currentSource==='spotify'&&state.spotifyPlayer&&state.spotifyState){await state.spotifyPlayer.seek(Math.floor(state.spotifyState.duration*pct));return;}if(audio.duration)audio.currentTime=pct*audio.duration};
$('#queueBtn').onclick=()=>{$('#queuePanel').classList.toggle('open');renderQueue()};$('#closeQueue').onclick=()=>$('#queuePanel').classList.remove('open');
$('#createPlaylistBtn').onclick=openCreatePlaylist;$('#importSongsBtn').onclick=()=>$('#songPicker').click();$('#songPicker').onchange=async e=>{await importFiles(e.target.files);e.target.value=''};$('#folderPicker').onchange=async e=>{await importFiles(e.target.files);e.target.value=''};
$('#backBtn').onclick=()=>{if(state.historyIndex>0){state.historyIndex--;navigate(state.history[state.historyIndex],false)}};$('#forwardBtn').onclick=()=>{if(state.historyIndex<state.history.length-1){state.historyIndex++;navigate(state.history[state.historyIndex],false)}};
$('#profileBtn').onclick=()=>toast(isSpotifyConnected()?'Spotify + local profile':'Local profile • No login required');$('#spotifyConnectBtn').onclick=openMusicSources;document.querySelectorAll('[data-view]').forEach(el=>el.onclick=()=>navigate(el.dataset.view));
audio.ontimeupdate=()=>{if(state.currentSource==='spotify'||!audio.duration)return;$('#seekBar').value=(audio.currentTime/audio.duration)*100;$('#currentTime').textContent=formatTime(audio.currentTime);$('#duration').textContent=formatTime(audio.duration)};
audio.onended=()=>{if(state.repeat)return playTrack(state.currentId);if(state.settings.autoplay!==false)return nextTrack();$('#playBtn').textContent='▶'};audio.onplay=()=>{$('#playBtn').textContent='❚❚'};audio.onpause=()=>{if(state.currentSource!=='spotify')$('#playBtn').textContent='▶'};
window.addEventListener('beforeunload',()=>{for(const u of objectUrls.values())URL.revokeObjectURL(u)});


$('#nowPlayingBtn').onclick=openNowPlaying;$('#closeNowPlaying').onclick=closeNowPlaying;$('#editLyricsBtn').onclick=editCurrentLyrics;$('#npLike').onclick=()=>{if(state.currentId){toggleLike(state.currentId);openNowPlaying()}};$('#npAddPlaylist').onclick=()=>{if(state.currentId)openAddToPlaylist(state.currentId)};
document.addEventListener('keydown',e=>{const tag=(e.target.tagName||'').toLowerCase();if(['input','textarea','select'].includes(tag))return;if(e.code==='Space'){e.preventDefault();$('#playBtn').click()}else if(e.key==='ArrowRight'){nextTrack()}else if(e.key==='ArrowLeft'){prevTrack()}else if(e.key.toLowerCase()==='n'){openNowPlaying()}else if(e.key==='/'){e.preventDefault();navigate('search');setTimeout(()=>$('#searchInput')?.focus(),0)}else if(e.key==='Escape'){closeNowPlaying()}});
applySettings();

window.addEventListener('error',e=>{console.error('Unhandled error',e.error||e.message);const b=document.createElement('div');b.className='fatal-banner';b.textContent='Soundify recovered from an unexpected error. Reload if something looks wrong.';document.body.appendChild(b);setTimeout(()=>b.remove(),5000)});
window.addEventListener('unhandledrejection',e=>{console.error('Unhandled promise rejection',e.reason);toast('Something went wrong. Soundify kept running.');});
audio.addEventListener('error',()=>{if(audio.src)toast('This audio file could not be decoded or played.');});
(async function boot(){const splash=$('#bootSplash'),status=$('#bootStatus');try{if(status)status.textContent='Loading your library…';await loadImported();if(status)status.textContent='Restoring playback services…';await handleSpotifyCallback();render();if(isSpotifyConnected())initSpotifyPlayer().catch(console.error);}catch(e){console.error('Boot failed',e);toast('Soundify started with limited functionality.');render();}finally{setTimeout(()=>splash?.classList.add('hidden'),180);setTimeout(()=>splash?.remove(),650);}})();

/* ===== V11 experience overrides ===== */
function quickItemHTML(t){return `<button class="quick-item" data-track="${t.id}">${smallCover(t).replace('small-cover','quick-thumb')}<span>${esc(t.title)}</span></button>`}
function renderHome(){
  const known=allKnownTracks().filter(canPlayTrack);
  const recent=state.recently.map(trackById).filter(Boolean).filter(canPlayTrack);
  const locals=tracks.filter(t=>t.kind==='local');
  const liked=[...state.liked].map(trackById).filter(Boolean).filter(canPlayTrack);
  const preferred=[...locals,...liked,...recent,...known];
  const uniq=[]; const seen=new Set();
  for(const t of preferred){ if(t && !seen.has(t.id)){seen.add(t.id);uniq.push(t)} }
  const quick=(recent.length?recent:uniq).slice(0,6);
  const shelf=(recent.length?recent:uniq).slice(0,7);
  const made=getRecommendations().filter(canPlayTrack).slice(0,7);
  const popular=(locals.length?locals:uniq).slice(0,7);
  view.innerHTML=`<div class="home-head"><h1>Good ${greeting()}</h1><div class="home-chips"><button class="home-chip active">All</button><button class="home-chip">Music</button><button class="home-chip" data-view-local-chip>Local</button></div></div>
    <div class="quick-grid">${quick.map(quickItemHTML).join('')||`<button class="quick-item home-gradient-card" id="emptyQuick"><span class="quick-thumb">＋</span><span>Add your music</span></button>`}</div>
    <section class="section"><div class="section-title"><h2>${recent.length?'Recently played':'Jump back in'}</h2><button data-jump-local>Show all</button></div>${cardsHTML(shelf)}</section>
    <section class="section"><div class="section-title"><h2>Made for you</h2><button data-made>Show all</button></div>${cardsHTML(made.length?made:uniq.slice(0,7))}</section>
    <section class="section"><div class="section-title"><h2>${locals.length?'Your top mixes':'Popular picks'}</h2><button data-jump-local>Show all</button></div>${cardsHTML(popular)}</section>`;
  if($('#emptyQuick'))$('#emptyQuick').onclick=()=>$('#songPicker').click();
  document.querySelectorAll('[data-view-local-chip],[data-jump-local]').forEach(x=>x.onclick=()=>navigate('local'));
  document.querySelectorAll('[data-made]').forEach(x=>x.onclick=()=>navigate('discover'));
  bindTrackEvents();
}
function searchTopCardHTML(t){
  if(!t)return `<div class="search-top-loading"><div class="search-spinner"></div><div><strong>Searching…</strong><span>Looking across your library and connected catalogs</span></div></div>`;
  const playable=canPlayTrack(t);
  return `<article class="top-result-card ${playable?'':'not-playable'}" data-track="${t.id}">
    <div class="top-result-art ${coverClass(t)}">${coverInner(t,'top-result-img')}</div>
    <div class="top-result-copy"><span class="top-result-kicker">Top result</span><h2>${esc(t.title)}</h2><p><button class="text-link" data-artist-link="${esc(t.artist)}">${esc(t.artist)}</button> <span>•</span> ${esc(t.album||'Single')}</p>${sourceBadge(t)}</div>
    ${playable?`<button class="top-result-play" data-play="${t.id}" aria-label="Play ${esc(t.title)}">▶</button>`:''}
  </article>`;
}
function setSearchTopResult(t,q){
  const box=$('#searchTop'); if(!box)return;
  if(box.dataset.query!==String(q||''))return;
  if(t){box.dataset.hasResult='1';box.innerHTML=searchTopCardHTML(t);bindTrackEvents();}
  else if(box.dataset.hasResult!=='1')box.innerHTML=`<div class="search-no-result"><strong>No playable result yet</strong><span>Soundify will still show catalog matches below.</span></div>`;
}
let catalogTimer;
function renderSearch(){
  const connected=isSpotifyConnected();
  const top=$('#topSearchInput');
  view.innerHTML=`
    <div id="searchLanding" class="search-landing">
      <section class="section search-browse-section"><div class="section-title"><h2>Browse all</h2></div><div class="genre-grid">${['Made for you','New releases','Chill','Focus','Workout','Mood','Pop','Hip-Hop','Electronic','Rock','Indie','Classical','Gaming','Sleep','Party','Instrumental'].map((x,i)=>`<button class="genre-card genre-${(i%8)+1}" data-genre="${esc(x)}"><span>${esc(x)}</span></button>`).join('')}</div></section>
    </div>
    <div id="searchResults" class="search-results" hidden>
      <section class="search-top-section"><h2>Top result</h2><div id="searchTop"></div></section>
      <section id="localSearch" class="search-songs-section"></section>
      <section id="audiusSearch"></section>
      <section id="spotifySearch"></section>
      <details id="metadataDetails" class="metadata-details"><summary>More catalog matches</summary><div id="metadataSearch"></div></details>
    </div>`;
  clearTimeout(catalogTimer);
  const doSearch=(raw)=>{
    const q=String(raw||'').trim();
    state.pendingSearch=q;
    const landing=$('#searchLanding'), results=$('#searchResults');
    clearTimeout(catalogTimer);
    if(!q){landing.hidden=false;results.hidden=true;return;}
    landing.hidden=true;results.hidden=false;
    const low=q.toLowerCase();
    const known=allKnownTracks().filter(t=>[t.title,t.artist,t.album].some(x=>(x||'').toLowerCase().includes(low))).slice(0,80);
    const topBox=$('#searchTop');topBox.dataset.query=q;topBox.dataset.hasResult=known[0]?'1':'0';topBox.innerHTML=searchTopCardHTML(known[0]||null);
    $('#localSearch').innerHTML=known.length?`<div class="search-subheading"><h2>Songs</h2><span>${known.length} known results</span></div>${rowsHTML(known.slice(0,8))}`:`<div class="search-subheading"><h2>Songs</h2></div><div class="catalog-status">No matches in your library.</div>`;
    $('#audiusSearch').innerHTML=''; $('#spotifySearch').innerHTML=''; $('#metadataSearch').innerHTML='';
    bindTrackEvents();
    const metadata = $('#metadataDetails');
    metadata.hidden = q.length < 2;
    metadata.open = false;
    metadata.ontoggle = () => {
      if (metadata.open && metadata.isConnected && !$('#metadataSearch').hasChildNodes()) {
        musicBrainzSearch(q).catch(() => {});
      }
    };
    if(q.length>=2) catalogTimer=setTimeout(()=>{
      if(topBox.isConnected && topBox.dataset.query===q){
        federatedCatalogSearch(q);
        if(connected)spotifySearch(q);
      }
    },300);
  };
  document.querySelectorAll('[data-genre]').forEach(b=>b.onclick=()=>{const q=b.dataset.genre; if(top){top.value=q;top.focus();} doSearch(q)});
  if(top){top.placeholder='What do you want to play?'; const initial=state.pendingSearch||top.value||''; top.value=initial;doSearch(initial);}
}
function renderLibrary(){
 const local=tracks.filter(t=>t.kind==='local'), liked=[...state.liked].map(trackById).filter(Boolean);
 view.innerHTML=`<div class="hero"><h1>Your Library</h1><p>${state.playlists.length} playlists • ${liked.length} liked songs • ${local.length} local tracks</p></div>
 <section class="section"><div class="library-shortcuts"><button class="library-tile liked-tile" data-view-liked><span>♥</span><strong>Liked Songs</strong><small>${liked.length} songs</small></button><button class="library-tile" data-view-local><span>♫</span><strong>Local Songs</strong><small>${local.length} tracks</small></button></div></section>
 <section class="section"><div class="section-title"><h2>Playlists</h2><button id="libraryCreate">Create playlist</button></div><div class="grid">${state.playlists.map((p,i)=>`<article class="card" data-playlist="${p.id}"><div class="cover cover-${(i%6)+1}">♫</div><h3>${esc(p.name)}</h3><p>Playlist • ${p.tracks.length} songs</p></article>`).join('')||'<div class="empty">Create a playlist to organize your music.</div>'}</div></section>`;
 $('[data-view-local]').onclick=()=>navigate('local'); $('[data-view-liked]').onclick=()=>navigate('liked'); if($('#libraryCreate'))$('#libraryCreate').onclick=openCreatePlaylist; document.querySelectorAll('[data-playlist]').forEach(el=>el.onclick=()=>navigate('playlist:'+el.dataset.playlist));
}
function showArtist(name){
 const all=allKnownTracks(), list=all.filter(t=>t.artist===name), playable=list.filter(canPlayTrack), image=list.find(t=>t.artwork)?.artwork, albums=[...new Map(list.map(t=>[t.album,t])).values()], others=[...new Map(all.filter(t=>t.artist!==name).map(t=>[t.artist,t])).values()].slice(0,8);
 view.innerHTML=`<div class="entity-hero artist-hero">${image?`<img src="${esc(image)}" class="entity-art round" alt="">`:`<div class="entity-art round fallback-art">♪</div>`}<div><div class="eyebrow">Artist</div><h1>${esc(name)}</h1><p>${list.length} tracks in your connected catalog</p></div></div>
 <div class="playlist-actions">${playable.length?'<button class="play-btn" id="playArtist">▶</button>':''}<button class="pill secondary" id="artistLike">♡ Follow</button><button class="pill secondary">•••</button></div>
 <section class="section"><div class="section-title"><h2>Popular</h2></div>${rowsHTML(list.slice(0,10))}</section>
 <section class="section"><div class="section-title"><h2>Discography</h2></div>${cardsHTML(albums)}</section>
 ${others.length?`<section class="section"><div class="section-title"><h2>Fans also like</h2></div>${cardsHTML(others)}</section>`:''}`;
 if($('#playArtist'))$('#playArtist').onclick=()=>{state.queue=playable.map(t=>t.id);save();playTrack(playable[0].id)}; bindTrackEvents();
}
function showAlbum(artist,album){
 const all=allKnownTracks(), list=all.filter(t=>t.artist===artist&&t.album===album), playable=list.filter(canPlayTrack), image=list.find(t=>t.artwork)?.artwork, more=[...new Map(all.filter(t=>t.artist===artist&&t.album!==album).map(t=>[t.album,t])).values()].slice(0,8);
 view.innerHTML=`<div class="entity-hero">${image?`<img src="${esc(image)}" class="entity-art" alt="">`:`<div class="entity-art fallback-art">♫</div>`}<div><div class="eyebrow">Album</div><h1>${esc(album)}</h1><p><button class="text-link prominent" data-artist-link="${esc(artist)}">${esc(artist)}</button> • ${list.length} songs</p></div></div>
 <div class="playlist-actions">${playable.length?'<button class="play-btn" id="playAlbum">▶</button>':''}<button class="pill secondary" id="saveAlbum">♡</button><button class="pill secondary">•••</button></div>${rowsHTML(list)}
 ${more.length?`<section class="section"><div class="section-title"><h2>More by ${esc(artist)}</h2></div>${cardsHTML(more)}</section>`:''}`;
 if($('#playAlbum'))$('#playAlbum').onclick=()=>{state.queue=playable.map(t=>t.id);save();playTrack(playable[0].id)};bindTrackEvents();
}
function renderPlaylist(id){
 const p=state.playlists.find(x=>x.id===id);if(!p)return navigate('library');const list=p.tracks.map(trackById).filter(Boolean);
 view.innerHTML=`<div class="playlist-hero"><div class="playlist-cover cover-2">♫</div><div class="playlist-info"><div class="eyebrow">Playlist</div><h1>${esc(p.name)}</h1><p>Soundify • ${list.length} songs${list.length?' • '+esc(sourceSummary(list)):''}</p></div></div><div class="playlist-actions"><button class="play-btn" id="playPlaylist">▶</button><button class="pill secondary" id="renamePlaylist">Edit details</button><button class="pill secondary" id="deletePlaylist">•••</button></div>
 <div class="playlist-edit-list">${list.map((t,i)=>`<div class="playlist-edit-row" draggable="true" data-ptrack="${t.id}" data-pindex="${i}"><span class="drag-handle">${i+1}</span>${smallCover(t)}<div class="track-text"><strong>${esc(t.title)}</strong><span>${esc(t.artist)} • ${esc(t.album)}</span></div><button class="more-mini" data-next="${t.id}" title="Play next">⇥</button><button class="more-mini" data-add="${t.id}" title="Add to playlist">＋</button><button class="remove-mini" data-remove-from-playlist="${t.id}" title="Remove">×</button></div>`).join('')||'<div class="empty">This playlist is empty. Add songs from Search or your Library.</div>'}</div>`;
 if($('#playPlaylist'))$('#playPlaylist').onclick=()=>{if(list.length){state.queue=list.map(t=>t.id);save();playTrack(list[0].id)}};$('#renamePlaylist').onclick=()=>openRenameModal(p);$('#deletePlaylist').onclick=()=>deletePlaylist(p.id);bindPlaylistEditor(p);bindTrackEvents();
}
function renderPlaylists(){
 const root=$('#playlistList'); if(!root)return; root.innerHTML=state.playlists.map((p,i)=>`<div class="playlist-link" data-side-playlist="${p.id}" title="${esc(p.name)}">${esc(p.name)}</div>`).join(''); document.querySelectorAll('[data-side-playlist]').forEach(el=>el.onclick=()=>navigate('playlist:'+el.dataset.sidePlaylist));
 const liked=document.querySelector('.liked-side small'); if(liked)liked.textContent=`Playlist • ${state.liked.size} songs`;
}

(function setupV11Shell(){
 const top=$('#topSearchInput'); if(top){let searchTimer;top.addEventListener('focus',()=>{if(state.view!=='search')navigate('search')});top.addEventListener('input',e=>{state.pendingSearch=e.target.value;clearTimeout(searchTimer);if(state.view!=='search'){navigate('search');return;}searchTimer=setTimeout(()=>{if(state.view==="search")renderSearch()},90);});top.addEventListener('keydown',e=>{if(e.key==='Escape'){top.value='';state.pendingSearch='';if(state.view==='search')renderSearch();top.blur();}})}
 const side=$('#sideLibrarySearch'); if(side)side.addEventListener('input',e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('.playlist-link').forEach(x=>x.style.display=x.textContent.toLowerCase().includes(q)?'flex':'none')});
 const quick=$('#quickCreate'); if(quick)quick.onclick=openCreatePlaylist;
 document.querySelectorAll('.lib-chip,.library-title,.top-icon-btn').forEach(el=>{if(el.dataset.view)el.onclick=()=>navigate(el.dataset.view)});
})();

/* ===== V14 Ultra interaction layer ===== */
function rowsHTML(list,{removable=false,spotify=false}={}){
  if(!list.length)return`<div class="empty">No tracks here yet.</div>`;
  return`<div class="track-table">${list.map((t,i)=>`<div class="track-row ${spotify?'spotify-row':''} ${canPlayTrack(t)?'':'not-playable'}" data-track="${t.id}"><div class="track-index">${i+1}</div><div class="track-cell">${smallCover(t)}<div class="track-text"><strong>${esc(t.title)}${sourceBadge(t)}</strong><span><button class="text-link" data-artist-link="${esc(t.artist)}">${esc(t.artist)}</button></span></div></div><div class="album-col"><button class="text-link" data-album-link="${esc(t.artist)}|||${esc(t.album)}">${esc(t.album)}</button></div><div class="row-actions spotify-result-actions">${canPlayTrack(t)?`<button class="more-mini" data-next="${t.id}" title="Play next">⇥</button>`:''}<button class="like-mini ${state.liked.has(t.id)?'active':''}" data-like="${t.id}">${state.liked.has(t.id)?'♥':'♡'}</button><button class="more-mini more-context" data-more="${t.id}" title="More options">•••</button>${removable&&t.kind==='local'?`<button class="remove-mini" data-remove="${t.id}" title="Remove local song">×</button>`:''}<span>${t.duration||''}</span></div></div>`).join('')}</div>`;
}
function currentQueueNext(){
  if(!state.queue?.length)return null;
  const i=state.queue.indexOf(state.currentId);
  return trackById(state.queue[(i>=0?i+1:0)%state.queue.length]);
}
function updateNowSide(){
  const root=$('#nowSideBody'); if(!root)return;
  const t=trackById(state.currentId);
  if(!t){root.innerHTML='<div class="now-side-empty">Play a track to see artwork, artist details, lyrics and what\'s next.</div>';return;}
  const next=currentQueueNext();
  const lyrics=(state.lyrics?.[t.id]||'Lyrics will appear here when available or when you add them locally.').split(/\n+/).slice(0,5).join('\n');
  root.innerHTML=`<div class="now-side-art ${coverClass(t)}">${coverInner(t,'now-side-art-img')}</div>
    <div class="now-side-track"><div class="now-side-track-copy"><h2>${esc(t.title)}</h2><p><button class="text-link prominent" data-artist-link="${esc(t.artist)}">${esc(t.artist)}</button>${t.album?` • <button class="text-link" data-album-link="${esc(t.artist)}|||${esc(t.album)}">${esc(t.album)}</button>`:''}</p></div><button class="now-side-like" data-like="${t.id}">${state.liked.has(t.id)?'♥':'♡'}</button></div>
    <div class="side-module"><h3>Lyrics preview</h3><p class="lyrics-preview">${esc(lyrics).replace(/\n/g,'<br>')}</p><button class="side-action" id="sideLyricsOpen">Open lyrics</button></div>
    <div class="side-module"><h3>About the artist</h3><p>${esc(t.artist)} is in your Soundify library. Open the artist page to view popular tracks, albums and related music.</p><button class="side-action" data-artist-link="${esc(t.artist)}">Go to artist</button></div>
    ${next&&next.id!==t.id?`<div class="side-module"><h3>Next in queue</h3><div class="next-up-row" data-track="${next.id}">${smallCover(next)}<div><strong>${esc(next.title)}</strong><span>${esc(next.artist)}</span></div></div><button class="side-action" id="sideQueueOpen">Open queue</button></div>`:''}`;
  if($('#sideLyricsOpen'))$('#sideLyricsOpen').onclick=openNowPlaying;
  if($('#sideQueueOpen'))$('#sideQueueOpen').onclick=()=>{$('#queuePanel').classList.add('open');renderQueue()};
  bindTrackEvents();
}
function openTrackContext(id,x,y){
  const t=trackById(id); if(!t)return;
  const m=$('#trackContextMenu'); if(!m)return;
  const liked=state.liked.has(id);
  m.innerHTML=`${canPlayTrack(t)?`<button data-ctx="play">▶ Play</button><button data-ctx="next">Play next</button><button data-ctx="queue">Add to queue</button><div class="ctx-sep"></div>`:''}<button data-ctx="playlist">＋ Add to playlist</button><button data-ctx="like">${liked?'♥ Remove from Liked Songs':'♡ Add to Liked Songs'}</button><div class="ctx-sep"></div><button data-ctx="artist">Go to artist</button><button data-ctx="album">Go to album</button><button data-ctx="radio">Go to song radio</button><div class="ctx-sep"></div><button data-ctx="share">Share</button>${t.kind==='local'?`<button class="ctx-danger" data-ctx="remove">Remove from Soundify</button>`:''}`;
  m.hidden=false; m.style.left='0';m.style.top='0';
  const r=m.getBoundingClientRect();
  m.style.left=Math.min(x,innerWidth-r.width-8)+'px';m.style.top=Math.min(y,innerHeight-r.height-8)+'px';
  m.querySelectorAll('[data-ctx]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const a=b.dataset.ctx;m.hidden=true;if(a==='play')playTrack(id);else if(a==='next')playNext(id);else if(a==='queue')addToQueue(id);else if(a==='playlist')openAddToPlaylist(id);else if(a==='like'){toggleLike(id);updateNowSide();renderPlaylists()}else if(a==='artist')showArtist(t.artist);else if(a==='album')showAlbum(t.artist,t.album);else if(a==='radio'){state.queue=getRecommendations(30).filter(canPlayTrack).map(x=>x.id);save();renderQueue();toast('Song radio queued')}else if(a==='share'){try{await navigator.clipboard.writeText(`${t.title} — ${t.artist}`);toast('Track copied to clipboard')}catch{toast(`${t.title} — ${t.artist}`)}}else if(a==='remove')removeLocal(id)});
}
const __v14BindTrackEvents=bindTrackEvents;
bindTrackEvents=function(){
  __v14BindTrackEvents();
  document.querySelectorAll('[data-track]').forEach(el=>{el.oncontextmenu=e=>{e.preventDefault();openTrackContext(el.dataset.track,e.clientX,e.clientY)}});
  document.querySelectorAll('[data-more]').forEach(el=>el.onclick=e=>{e.preventDefault();e.stopPropagation();const r=el.getBoundingClientRect();openTrackContext(el.dataset.more,r.right,r.top)});
};
const __v14UpdatePlayerMeta=updatePlayerMeta;
updatePlayerMeta=function(){__v14UpdatePlayerMeta();updateNowSide();};
const __v14RenderQueue=renderQueue;
renderQueue=function(){__v14RenderQueue();updateNowSide();};
document.addEventListener('click',e=>{const m=$('#trackContextMenu');if(m&&!m.hidden&&!e.target.closest('#trackContextMenu')&&!e.target.closest('[data-more]'))m.hidden=true});
document.addEventListener('scroll',()=>{const m=$('#trackContextMenu');if(m)m.hidden=true},true);
const closeNowSide=$('#closeNowSide'); if(closeNowSide)closeNowSide.onclick=()=>document.documentElement.classList.toggle('hide-now-side',true);
const npBtn=$('#nowPlayingBtn'); if(npBtn)npBtn.onclick=()=>{document.documentElement.classList.toggle('hide-now-side');npBtn.classList.toggle('active',!document.documentElement.classList.contains('hide-now-side'));updateNowSide()};
const lyricsBtn=$('#lyricsBtn'); if(lyricsBtn)lyricsBtn.onclick=openNowPlaying;
(function(){
  const st=document.createElement('style');st.textContent=`html.hide-now-side .app-shell{grid-template-columns:var(--sidebar-w) minmax(560px,1fr);grid-template-areas:"side main"}html.hide-now-side .now-side-panel{display:none}@media(max-width:1180px){html.hide-now-side .app-shell{grid-template-columns:270px minmax(0,1fr)}}`;document.head.appendChild(st);
  setTimeout(updateNowSide,200);
})();
