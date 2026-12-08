/* SmartStore frontend. Supabase is the source of truth for signed-in store data. */
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const rupiah = n => new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Number(n)||0);
const today = () => {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
};
const dateLabel = value => value ? new Date(value+'T00:00:00').toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'}) : '-';
const seedProducts = [
 {id:1,code:'BR001',name:'Indomie Goreng',category:'Makanan',buy:2500,sell:3500,stock:50,min:10,emoji:'🍜',expiry:'2027-06-30'},
 {id:2,code:'BR002',name:'Susu UHT 250ml',category:'Minuman',buy:5000,sell:7000,stock:20,min:8,emoji:'🥛',expiry:'2026-12-20'},
 {id:3,code:'BR003',name:'Air Mineral 600ml',category:'Minuman',buy:2000,sell:3000,stock:35,min:10,emoji:'💧',expiry:'2027-08-01'},
 {id:4,code:'BR004',name:'Roti Cokelat',category:'Makanan',buy:3500,sell:5000,stock:6,min:10,emoji:'🍞',expiry:'2026-12-08'},
 {id:5,code:'BR005',name:'Sabun Mandi',category:'Kebutuhan Rumah',buy:4000,sell:5500,stock:24,min:5,emoji:'🧼',expiry:''},
 {id:6,code:'BR006',name:'Kopi Sachet',category:'Minuman',buy:1000,sell:1500,stock:80,min:15,emoji:'☕',expiry:'2027-03-01'}
];
const load = (key, fallback) => {try{return JSON.parse(localStorage.getItem('smartstore_'+key)) ?? fallback}catch{return fallback}};
let products = load('products',seedProducts), transactions = load('transactions',[]), movements = load('movements',[]), losses = load('losses',[]), cart=[];
let authSession=null, authInitialized=false, guestCatalogMode=false;
let avatarSignedPath='', avatarSignedUrl='', avatarSignedUntil=0, avatarRequestId=0;
let cloudStoreReady=false, cloudStoreOwnerId=null, cloudStoreRevision=0, lastSavedStoreState=null, cloudLoadSequence=0, cloudLoadPromise=null, cloudLoadUserId=null, cloudSaveQueue=Promise.resolve(), cloudSaveSequence=0, cloudSaveGeneration=0;
const emptyStoreState=()=>({products:[],transactions:[],movements:[],losses:[]});
const cloneStoreState=state=>JSON.parse(JSON.stringify(state));
const currentStoreState=()=>({products,transactions,movements,losses});
function applyStoreState(state){products=state.products;transactions=state.transactions;movements=state.movements;losses=state.losses}
function cacheStoreState(state){try{localStorage.setItem('smartstore_products',JSON.stringify(state.products));localStorage.setItem('smartstore_transactions',JSON.stringify(state.transactions));localStorage.setItem('smartstore_movements',JSON.stringify(state.movements));localStorage.setItem('smartstore_losses',JSON.stringify(state.losses));return true}catch(error){toast(`Data tersimpan di Supabase, tetapi cache browser gagal diperbarui: ${describeError(error)}`);return false}}
function setCloudOwnerMarker(userId){try{localStorage.setItem('smartstore_cloud_owner',userId)}catch(error){toast(`Data tersimpan di Supabase, tetapi penanda akun browser gagal diperbarui: ${describeError(error)}`)}}
function preserveLocalStoreState(ownerId,state){const key=ownerId?`smartstore_local_backup_${ownerId}`:'smartstore_local_backup_legacy';try{localStorage.setItem(key,JSON.stringify(state))}catch(error){throw new Error(`Data lokal tidak dapat dicadangkan sebelum beralih: ${describeError(error)}`)}}
function save(){
  const userId=authSession?.user?.id;
  if(!cloudStoreReady||!userId||userId!==cloudStoreOwnerId){
    toast('Data toko belum tersambung ke Supabase. Perubahan tidak disimpan.');
    if(lastSavedStoreState){applyStoreState(cloneStoreState(lastSavedStoreState));renderAll()}
    return Promise.resolve(false);
  }
  const snapshot=cloneStoreState(currentStoreState()),requestId=++cloudSaveSequence,generation=cloudSaveGeneration;
  const operation=cloudSaveQueue.then(async()=>{
    if(!cloudStoreReady||authSession?.user?.id!==userId||generation!==cloudSaveGeneration)return false;
    try{
      const revision=await window.smartStoreDataService.save(cloudStoreRevision,snapshot);
      if(generation!==cloudSaveGeneration||authSession?.user?.id!==userId)return false;
      cloudStoreRevision=revision;
      lastSavedStoreState=cloneStoreState(snapshot);
      setCloudOwnerMarker(userId);
      cacheStoreState(snapshot);
      return true;
    }catch(error){
      if(requestId===cloudSaveSequence&&generation===cloudSaveGeneration&&authSession?.user?.id===userId){
        if(error?.code==='40001'){
          cloudSaveGeneration++;
          cloudStoreReady=false;
          try{
            const remote=await window.smartStoreDataService.load(userId);
            if(!remote.state)throw new Error('Data toko Supabase tidak ditemukan.');
            applyStoreState(remote.state);
            cloudStoreRevision=remote.revision;
            lastSavedStoreState=cloneStoreState(remote.state);
            cacheStoreState(remote.state);
            cloudStoreReady=true;
            renderAll();
            toast('Data berubah di sesi lain. Data terbaru dimuat; ulangi perubahan Anda.');
          }catch(reloadError){
            showCloudStatus(reloadError);
            toast(`Konflik data tidak dapat dimuat ulang: ${describeError(reloadError)}`);
          }
        }else{
          if(lastSavedStoreState){applyStoreState(cloneStoreState(lastSavedStoreState));cacheStoreState(lastSavedStoreState);renderAll()}
          toast(`Gagal menyimpan ke Supabase: ${describeError(error)}. Perubahan dibatalkan.`);
        }
      }
      return false;
    }
  });
  cloudSaveQueue=operation;
  return operation;
}
const toast = message => {const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2400)};
const productById = id => products.find(p=>p.id===Number(id));
function totalPaid(transaction){const total=Math.max(0,Number(transaction.total)||0),received=transaction.cash===undefined||transaction.cash===null?total:Number(transaction.cash),initialPayment=Number.isFinite(received)?Math.min(total,Math.max(0,received)):0,laterPayments=Array.isArray(transaction.payments)?transaction.payments.reduce((sum,payment)=>{const amount=Number(payment.amount);return sum+(Number.isFinite(amount)?Math.max(0,amount):0)},0):0;return Math.min(total,initialPayment+laterPayments)}
function outstandingBalance(transaction){if(transaction.balanceDue!==undefined){const stored=Number(transaction.balanceDue);return Number.isFinite(stored)?Math.max(0,stored):0}return Math.max(0,(Number(transaction.total)||0)-totalPaid(transaction))}
const statusStock = p => p.stock<=0?'<span class="badge badge-red">Habis</span>':p.stock<=p.min?'<span class="badge badge-orange">Stok menipis</span>':'<span class="badge badge-green">Tersedia</span>';
const empty = msg => `<div class="empty-state">${msg}</div>`;
function syncSidebarToggle(){const guestMode=document.body.classList.contains('guest-mode'),expanded=!guestMode&&(window.matchMedia('(max-width: 760px)').matches?$('#sidebar').classList.contains('open'):!document.body.classList.contains('sidebar-collapsed'));const button=$('#mobileMenu'),sidebar=$('#sidebar');button.setAttribute('aria-expanded',String(expanded));button.setAttribute('aria-label',expanded?'Sembunyikan navigasi':'Tampilkan navigasi');button.title=button.getAttribute('aria-label');sidebar.inert=!expanded;sidebar.setAttribute('aria-hidden',String(!expanded))}
function toggleSidebar(){if(window.matchMedia('(max-width: 760px)').matches){$('#sidebar').classList.toggle('open')}else{const collapsed=document.body.classList.toggle('sidebar-collapsed');localStorage.setItem('smartstore_sidebarCollapsed',String(collapsed))}syncSidebarToggle()}
function showSignIn(message=''){guestCatalogMode=false;document.body.classList.add('auth-view');document.body.classList.remove('guest-mode');$('#appShell').hidden=true;$('#cloudStatusScreen').hidden=true;$('#authScreen').hidden=false;$('#authError').textContent=message;$('#adminPassword').value='';$('#adminLoginSubmit').disabled=!window.supabaseClient;syncSidebarToggle()}
function showCloudStatus(error){guestCatalogMode=false;document.body.classList.add('auth-view');document.body.classList.remove('guest-mode');$('#appShell').hidden=true;$('#authScreen').hidden=true;$('#cloudStatusScreen').hidden=false;$('#cloudStatusTitle').textContent=error?'Data toko belum bisa dimuat':'Menghubungkan data toko';$('#cloudStatusMessage').textContent=error?`Supabase: ${describeError(error)}. Periksa setup di README, lalu coba lagi.`:'Memuat data tersimpan dari Supabase...';$('#retryCloudLoadButton').hidden=!error;syncSidebarToggle()}
function setActivePage(name){$$('.page').forEach(p=>p.classList.toggle('active',p.id==='page-'+name));$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===name));$('#pageCrumb').textContent=({dashboard:'Dashboard',alerts:'Peringatan',products:'Data Produk',inventory:'Inventaris',pos:'Kasir / POS',transactions:'Transaksi',reports:'Laporan',profile:'Profil & Pengaturan',store:'Lihat Toko'})[name]||name;$('#sidebar').classList.remove('open');syncSidebarToggle();renderAll();if(name==='profile'){renderProfile();if(authSession?.user)refreshProfileAvatar(authSession.user)}window.scrollTo(0,0)}
function showPage(name){if(!authSession&&name!=='store'){showSignIn();return}if(authSession&&(!cloudStoreReady||cloudStoreOwnerId!==authSession.user.id)){showCloudStatus();return}if(!authSession){guestCatalogMode=true;document.body.classList.add('guest-mode')}else{guestCatalogMode=false;document.body.classList.remove('guest-mode')}document.body.classList.remove('auth-view');$('#cloudStatusScreen').hidden=true;$('#authScreen').hidden=true;$('#appShell').hidden=false;setActivePage(name)}
function loadStoreData(user){
  if(cloudStoreReady&&cloudStoreOwnerId===user.id){showPage('dashboard');return Promise.resolve()}
  if(cloudLoadPromise&&cloudLoadUserId===user.id)return cloudLoadPromise;
  const requestId=++cloudLoadSequence;
  cloudLoadUserId=user.id;
  showCloudStatus();
  const promise=(async()=>{
    try{
      const localState=cloneStoreState(currentStoreState());
      const hasLocalData=Object.values(localState).some(collection=>collection.length>0);
      const previousOwner=localStorage.getItem('smartstore_cloud_owner');
      const remote=await window.smartStoreDataService.load(user.id);
      if(requestId!==cloudLoadSequence||authSession?.user?.id!==user.id)return;
      if(remote.state){
        if(hasLocalData&&previousOwner!==user.id)preserveLocalStoreState(previousOwner,localState);
        applyStoreState(remote.state);
        cloudStoreRevision=remote.revision;
        lastSavedStoreState=cloneStoreState(remote.state);
        setCloudOwnerMarker(user.id);
        cacheStoreState(remote.state);
        if(hasLocalData&&previousOwner!==user.id)toast('Data cloud dimuat; salinan lokal lama tetap dicadangkan.');
      }else{
        const shouldImport=hasLocalData&&(!previousOwner||previousOwner===user.id);
        const initialState=shouldImport?localState:emptyStoreState();
        let migrationConflict=false;
        if(hasLocalData&&!shouldImport)preserveLocalStoreState(previousOwner,localState);
        applyStoreState(initialState);
        cloudStoreRevision=remote.revision;
        try{
          const migratedRevision=await window.smartStoreDataService.save(remote.revision,initialState);
          if(requestId!==cloudLoadSequence||authSession?.user?.id!==user.id)return;
          cloudStoreRevision=migratedRevision;
        }catch(error){
          if(error?.code!=='40001')throw error;
          migrationConflict=true;
          const latest=await window.smartStoreDataService.load(user.id);
          if(requestId!==cloudLoadSequence||authSession?.user?.id!==user.id)return;
          if(!latest.state)throw error;
          if(hasLocalData&&(previousOwner!==user.id||JSON.stringify(localState)!==JSON.stringify(latest.state)))preserveLocalStoreState(previousOwner,localState);
          applyStoreState(latest.state);
          cloudStoreRevision=latest.revision;
          lastSavedStoreState=cloneStoreState(latest.state);
          setCloudOwnerMarker(user.id);
          cacheStoreState(latest.state);
        }
        if(requestId!==cloudLoadSequence||authSession?.user?.id!==user.id)return;
        lastSavedStoreState=cloneStoreState(currentStoreState());
        setCloudOwnerMarker(user.id);
        cacheStoreState(currentStoreState());
        if(migrationConflict)toast('Data cloud dibuat di sesi lain; data terbaru dimuat.');
        else if(shouldImport)toast('Data browser berhasil dipindahkan ke Supabase.');
        else if(hasLocalData)toast('Akun cloud ini dimulai tanpa data lokal; salinan browser lama tetap dicadangkan.');
      }
      if(requestId!==cloudLoadSequence||authSession?.user?.id!==user.id)return;
      cloudStoreOwnerId=user.id;
      cloudStoreReady=true;
      showPage('dashboard');
    }catch(error){
      if(requestId!==cloudLoadSequence||authSession?.user?.id!==user.id)return;
      cloudStoreReady=false;
      showCloudStatus(error);
    }
  })();
  cloudLoadPromise=promise.finally(()=>{
    if(requestId===cloudLoadSequence){cloudLoadPromise=null;cloudLoadUserId=null}
  });
  return cloudLoadPromise;
}
function applyAuthSession(session){const previousUserId=authSession?.user?.id;authSession=session;if(session?.user){if(previousUserId!==session.user.id){cloudSaveGeneration++;cloudStoreReady=false;cloudStoreOwnerId=null}guestCatalogMode=false;renderProfile();refreshProfileAvatar(session.user);if(previousUserId===session.user.id&&cloudStoreReady&&cloudStoreOwnerId===session.user.id)return;loadStoreData(session.user)}else{cloudSaveGeneration++;cloudLoadSequence++;cloudStoreReady=false;cloudStoreOwnerId=null;lastSavedStoreState=null;if(guestCatalogMode)showPage('store');else showSignIn()}}
async function initializeAuthentication(){const client=window.supabaseClient;if(!client){showSignIn('Layanan login tidak tersedia. Periksa koneksi, lalu muat ulang halaman.');return}client.auth.onAuthStateChange((_event,session)=>{if(authInitialized)applyAuthSession(session)});try{const {data,error}=await client.auth.getSession();authInitialized=true;if(error){showSignIn(`Tidak dapat memeriksa sesi login: ${error.message}`);return}applyAuthSession(data.session)}catch(error){authInitialized=true;showSignIn(`Tidak dapat menghubungi layanan login: ${error instanceof Error?error.message:'Kesalahan tidak diketahui.'}`)}}
async function handleAdminLogin(event){event.preventDefault();const button=$('#adminLoginSubmit'),errorMessage=$('#authError'),formData=new FormData(event.currentTarget);button.disabled=true;button.textContent='Memeriksa...';errorMessage.textContent='';try{const {data,error}=await window.supabaseClient.auth.signInWithPassword({email:String(formData.get('email')).trim(),password:String(formData.get('password'))});if(error){errorMessage.textContent=error.code==='invalid_credentials'?'Email atau kata sandi tidak cocok.':`Gagal masuk: ${error.message}`;return}if(!data.session){errorMessage.textContent='Login tidak menghasilkan sesi. Coba lagi.';return}applyAuthSession(data.session)}catch(error){errorMessage.textContent=`Tidak dapat menghubungi layanan login: ${error instanceof Error?error.message:'Kesalahan tidak diketahui.'}`}finally{button.disabled=false;button.textContent='Masuk'}}
async function handleAdminSignOut(){try{const {error}=await window.supabaseClient.auth.signOut();if(error){toast(`Gagal keluar: ${error.message}`);return}authSession=null;cloudLoadSequence++;cloudStoreReady=false;cloudStoreOwnerId=null;lastSavedStoreState=null;showSignIn()}catch(error){toast(`Gagal keluar: ${error instanceof Error?error.message:'Kesalahan tidak diketahui.'}`)}}
function profileInitials(name){return name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'A'}
function setProfileAvatar(url){const hasPhoto=Boolean(url);for(const [imageSelector,initialsSelector] of [['#profileAvatarImage','#profileInitials'],['#sidebarAvatarImage','#sidebarInitials'],['#topAvatarImage','#topAvatarInitials']]){const image=$(imageSelector),initials=$(initialsSelector);image.hidden=!hasPhoto;if(hasPhoto)image.src=url;else image.removeAttribute('src');initials.hidden=hasPhoto}$('#removeAvatarButton').hidden=!authSession?.user?.user_metadata?.avatar_path}
function setAvatarMessage(text,isError=false){const message=$('#avatarMessage');message.textContent=text;message.classList.toggle('is-error',isError)}
function describeError(error){if(error instanceof Error)return error.message;if(error&&typeof error==='object'&&'message' in error)return String(error.message);return 'Kesalahan tidak diketahui.'}
async function refreshProfileAvatar(user,force=false){const path=typeof user.user_metadata?.avatar_path==='string'?user.user_metadata.avatar_path:'';if(!path){avatarRequestId++;avatarSignedPath='';avatarSignedUrl='';avatarSignedUntil=0;setProfileAvatar('');setAvatarMessage('PNG, JPG, atau WebP · maks. 2 MB');return}if(!force&&avatarSignedPath===path&&avatarSignedUntil>Date.now()+60000){setProfileAvatar(avatarSignedUrl);return}const requestId=++avatarRequestId;try{const {data,error}=await window.supabaseClient.storage.from('avatars').createSignedUrl(path,3600);if(error)throw error;if(!data?.signedUrl)throw new Error('Supabase tidak memberikan tautan foto.');if(requestId!==avatarRequestId||authSession?.user?.id!==user.id||authSession.user.user_metadata?.avatar_path!==path)return;avatarSignedPath=path;avatarSignedUrl=data.signedUrl+(data.signedUrl.includes('?')?'&':'?')+'v='+Date.now();avatarSignedUntil=Date.now()+50*60*1000;setProfileAvatar(avatarSignedUrl)}catch(error){if(requestId!==avatarRequestId)return;avatarSignedPath='';avatarSignedUrl='';avatarSignedUntil=0;setProfileAvatar('');setAvatarMessage(`Foto profil gagal dimuat: ${describeError(error)}`,true)}}
function renderProfile(){const user=authSession?.user;if(!user)return;const metadata=user.user_metadata||{},name=String(metadata.full_name||metadata.name||user.email?.split('@')[0]||'Admin').trim()||'Admin',role=user.app_metadata?.role;$('#profileDisplayName').textContent=name;$('#profileEmailDisplay').textContent=user.email||'';$('#profileRole').textContent=role==='admin'?'Administrator':typeof role==='string'?role:'Role belum ditetapkan';$('#profileName').value=String(metadata.full_name||metadata.name||'');$('#profileEmail').value=user.email||'';$('#profilePhone').value=String(metadata.phone||'');$('#profileStoreName').value=String(metadata.store_name||'');$('#adminDisplayName').textContent=name;$('#adminEmailLabel').textContent=user.email||'';const initials=profileInitials(name);$('#profileInitials').textContent=initials;$('#sidebarInitials').textContent=initials;$('#topAvatarInitials').textContent=initials;$('#removeAvatarButton').hidden=!metadata.avatar_path}
async function uploadProfileAvatar(event){const input=event.currentTarget,file=input.files?.[0],user=authSession?.user;if(!file)return;if(!user){setAvatarMessage('Silakan masuk kembali untuk mengubah foto.',true);input.value='';return}const allowedTypes=['image/png','image/jpeg','image/webp'];if(!allowedTypes.includes(file.type)){setAvatarMessage('Pilih file PNG, JPG, atau WebP.',true);input.value='';return}if(file.size>2*1024*1024){setAvatarMessage('Ukuran foto maksimal 2 MB.',true);input.value='';return}const button=$('#chooseAvatarButton');button.disabled=true;button.textContent='Mengunggah...';setAvatarMessage('Foto sedang diunggah...');try{const path=`${user.id}/profile-avatar`,{error:uploadError}=await window.supabaseClient.storage.from('avatars').upload(path,file,{cacheControl:'60',contentType:file.type,upsert:true});if(uploadError)throw uploadError;const {data,error}=await window.supabaseClient.auth.updateUser({data:{...user.user_metadata,avatar_path:path}});if(error)throw error;if(!data.user)throw new Error('Supabase tidak mengembalikan profil yang diperbarui.');authSession={...authSession,user:data.user};renderProfile();await refreshProfileAvatar(data.user,true);setAvatarMessage('Foto profil berhasil diperbarui.')}catch(error){setAvatarMessage(`Foto gagal disimpan: ${describeError(error)}`,true)}finally{button.disabled=false;button.textContent='Pilih foto';input.value=''}}
async function removeProfileAvatar(){const user=authSession?.user,path=user?.user_metadata?.avatar_path;if(!user||!path)return;const button=$('#removeAvatarButton');button.disabled=true;setAvatarMessage('Menghapus foto...');try{const {data,error}=await window.supabaseClient.auth.updateUser({data:{...user.user_metadata,avatar_path:null}});if(error)throw error;if(!data.user)throw new Error('Supabase tidak mengembalikan profil yang diperbarui.');authSession={...authSession,user:data.user};renderProfile();await refreshProfileAvatar(data.user,true);const {error:removeError}=await window.supabaseClient.storage.from('avatars').remove([path]);if(removeError){setAvatarMessage(`Foto dihapus dari profil, tetapi file lama gagal dibersihkan: ${removeError.message}`,true);return}setAvatarMessage('Foto profil berhasil dihapus.')}catch(error){setAvatarMessage(`Foto gagal dihapus: ${describeError(error)}`,true)}finally{button.disabled=false}}
async function saveProfile(event){event.preventDefault();const button=$('#saveProfileButton'),message=$('#profileSaveMessage'),formData=new FormData(event.currentTarget);button.disabled=true;button.textContent='Menyimpan...';message.textContent='';message.classList.remove('is-error');try{const {data,error}=await window.supabaseClient.auth.updateUser({data:{...authSession.user.user_metadata,full_name:String(formData.get('full_name')).trim(),phone:String(formData.get('phone')).trim(),store_name:String(formData.get('store_name')).trim()}});if(error){message.textContent=`Profil gagal disimpan: ${error.message}`;message.classList.add('is-error');return}if(!data.user){message.textContent='Supabase tidak mengembalikan profil yang diperbarui.';message.classList.add('is-error');return}authSession={...authSession,user:data.user};renderProfile();message.textContent='Profil berhasil disimpan.'}catch(error){message.textContent=`Profil gagal disimpan: ${error instanceof Error?error.message:'Kesalahan tidak diketahui.'}`;message.classList.add('is-error')}finally{button.disabled=false;button.textContent='Simpan profil'}}
async function updatePassword(event){event.preventDefault();const form=event.currentTarget,data=new FormData(form),password=String(data.get('new_password')),confirmation=String(data.get('confirm_password')),button=$('#savePasswordButton'),message=$('#passwordSaveMessage');message.textContent='';message.classList.remove('is-error');if(password!==confirmation){message.textContent='Kata sandi tidak cocok.';message.classList.add('is-error');return}button.disabled=true;button.textContent='Memperbarui...';try{const {error}=await window.supabaseClient.auth.updateUser({password});if(error){message.textContent=`Kata sandi gagal diperbarui: ${error.message}`;message.classList.add('is-error');return}form.reset();message.textContent='Kata sandi berhasil diperbarui.'}catch(error){message.textContent=`Kata sandi gagal diperbarui: ${error instanceof Error?error.message:'Kesalahan tidak diketahui.'}`;message.classList.add('is-error')}finally{button.disabled=false;button.textContent='Perbarui kata sandi'}}
function getInventoryAlerts(){
  const alerts=[];
  products.forEach(product=>{
    const stock=Number(product.stock)||0,minimum=Number(product.min)||0;
    if(stock<=minimum)alerts.push({
      type:'stock',
      severity:stock<=0?'critical':'warning',
      label:stock<=0?'Stok habis':'Stok menipis',
      title:product.name,
      description:stock<=0?`Stok habis · batas minimum ${minimum} unit`:`Tersisa ${stock} unit · batas minimum ${minimum} unit`
    });
    if(product.expiry){
      const days=daysUntil(product.expiry);
      if(days<=30)alerts.push({
        type:'expiry',
        severity:days<=0?'critical':'warning',
        label:days<0?'Sudah kedaluwarsa':days===0?'Kedaluwarsa hari ini':'Segera kedaluwarsa',
        title:product.name,
        description:days<0?`Kedaluwarsa ${dateLabel(product.expiry)} · ${Math.abs(days)} hari lalu`:days===0?`Kedaluwarsa hari ini · ${dateLabel(product.expiry)}`:`Kedaluwarsa dalam ${days} hari · ${dateLabel(product.expiry)}`,
        days
      });
    }
  });
  return alerts;
}
function renderAlerts(){
  const alerts=getInventoryAlerts(),stockAlerts=alerts.filter(alert=>alert.type==='stock'),expiryAlerts=alerts.filter(alert=>alert.type==='expiry');
  const expiring=expiryAlerts.filter(alert=>alert.days>0),expired=expiryAlerts.filter(alert=>alert.days<=0);
  const badge=$('#notificationBadge'),button=$('#notificationButton'),list=$('#alertsPageList');
  badge.hidden=alerts.length===0;
  badge.textContent=alerts.length>99?'99+':String(alerts.length);
  button.setAttribute('aria-label',alerts.length?`Lihat peringatan, ${alerts.length} item`:'Lihat peringatan, tidak ada peringatan');
  $('#alertSummary').textContent=alerts.length?`${alerts.length} hal perlu diperiksa pada inventaris.`:'Semua stok dan tanggal kedaluwarsa dalam kondisi aman.';
  $('#lowStockAlertCount').textContent=stockAlerts.length;
  $('#expiringAlertCount').textContent=expiring.length;
  $('#expiredAlertCount').textContent=expired.length;
  list.replaceChildren();
  if(!alerts.length){
    const emptyState=document.createElement('div');
    emptyState.className='alerts-empty';
    const mark=document.createElement('span');
    mark.className='alerts-empty-mark';
    mark.setAttribute('aria-hidden','true');
    mark.textContent='✓';
    const message=document.createElement('p');
    message.textContent='Tidak ada peringatan untuk saat ini.';
    emptyState.append(mark,message);
    list.append(emptyState);
    return;
  }
  alerts.forEach(alert=>{
    const item=document.createElement('article');
    item.className=`inventory-alert is-${alert.severity}`;
    const mark=document.createElement('span');
    mark.className='inventory-alert-mark';
    mark.setAttribute('aria-hidden','true');
    mark.textContent=alert.type==='stock'?'!':'◷';
    const content=document.createElement('div');
    content.className='inventory-alert-content';
    const label=document.createElement('span');
    label.className='inventory-alert-label';
    label.textContent=alert.label;
    const title=document.createElement('h2');
    title.textContent=alert.title;
    const description=document.createElement('p');
    description.textContent=alert.description;
    content.append(label,title,description);
    const action=document.createElement('button');
    action.className='action-btn';
    action.type='button';
    action.dataset.goto='inventory';
    action.textContent='Lihat inventaris';
    item.append(mark,content,action);
    list.append(item);
  });
}
function renderDashboard(){const sales=transactions.filter(t=>t.date===today());const revenue=sales.reduce((s,t)=>s+t.total,0),profit=sales.reduce((s,t)=>s+t.profit,0);$('#statProducts').textContent=products.length;$('#statStock').textContent=products.reduce((s,p)=>s+p.stock,0).toLocaleString('id-ID');$('#statSales').textContent=rupiah(revenue);$('#statProfit').textContent=rupiah(profit);$('#statTransactions').textContent=sales.length+' transaksi hari ini';const recent=[...transactions].reverse().slice(0,5);$('#recentTransactions').innerHTML=recent.length?table(['NO. TRANSAKSI','TANGGAL','ITEM','TOTAL'],recent.map(t=>[`<b class="product-name">${t.id}</b>`,dateLabel(t.date),t.items.reduce((s,i)=>s+i.qty,0)+' item',`<b>${rupiah(t.total)}</b>`])):empty('Belum ada transaksi.')}
function table(headers,rows){return `<table class="data-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??'-'}</td>`).join('')}</tr>`).join('')}</tbody></table>`}
function renderProducts(){const q=($('#productSearch')?.value||'').toLowerCase(),cat=$('#categoryFilter')?.value||'all';const cats=[...new Set(products.map(p=>p.category))];$('#categoryFilter').innerHTML='<option value="all">Semua kategori</option>'+cats.map(c=>`<option ${cat===c?'selected':''}>${c}</option>`).join('');const list=products.filter(p=>(p.name.toLowerCase().includes(q)||p.code.toLowerCase().includes(q))&&(cat==='all'||p.category===cat));$('#productsTable').innerHTML=list.length?table(['PRODUK','KATEGORI','HARGA BELI','HARGA JUAL','STOK','STATUS','AKSI'],list.map(p=>[`<span class="product-name">${p.emoji} ${p.name}</span><span class="sub-cell">${p.code}</span>`,p.category,rupiah(p.buy),rupiah(p.sell),p.stock,statusStock(p),`<button class="action-btn" data-edit="${p.id}">Edit</button> <button class="action-btn" data-delete="${p.id}">Hapus</button>`])):empty('Produk tidak ditemukan.')}
function renderInventory(){const low=products.filter(p=>p.stock<=p.min),exp=products.filter(p=>p.expiry&&daysUntil(p.expiry)<=30);$('#lowStockCount').textContent=low.length;$('#expiringCount').textContent=exp.length;$('#movementCount').textContent=movements.length;const ms=[...movements].reverse();$('#movementsTable').innerHTML=ms.length?table(['TANGGAL','PRODUK','JENIS','JUMLAH','KETERANGAN'],ms.map(m=>[dateLabel(m.date),productById(m.productId)?.name||'Produk dihapus',m.type==='in'?'<span class="badge badge-green">Barang masuk</span>':'<span class="badge badge-orange">Barang keluar</span>',m.qty,m.note||'-'])):empty('Belum ada pergerakan stok.');$('#expiryTable').innerHTML=products.filter(p=>p.expiry).length?table(['PRODUK','STOK','TANGGAL EXPIRED','STATUS'],products.filter(p=>p.expiry).sort((a,b)=>a.expiry.localeCompare(b.expiry)).map(p=>[p.name,p.stock,dateLabel(p.expiry),daysUntil(p.expiry)<0?'<span class="badge badge-red">Expired</span>':daysUntil(p.expiry)<=30?'<span class="badge badge-orange">Segera expired</span>':'<span class="badge badge-green">Aman</span>'])):empty('Belum ada data expired.')}
function daysUntil(date){return Math.ceil((new Date(date+'T00:00:00')-new Date(today()+'T00:00:00'))/86400000)}
function renderPos(){const q=($('#posSearch')?.value||'').toLowerCase();const list=products.filter(p=>p.name.toLowerCase().includes(q)||p.code.toLowerCase().includes(q));$('#posProducts').innerHTML=list.map(p=>`<button class="pos-product" data-addcart="${p.id}" ${p.stock<=0?'disabled':''}><span class="product-emoji">${p.emoji}</span><strong>${p.name}</strong><small>${p.stock} tersedia · ${p.code}</small><b>${rupiah(p.sell)}</b></button>`).join('')||empty('Produk tidak ditemukan.');renderCart()}
function renderCart(){const count=cart.reduce((s,i)=>s+i.qty,0),total=cart.reduce((s,i)=>s+i.qty*i.price,0),received=Number($('#cashReceived').value)||0,difference=received-total;$('#cartCount').textContent=count+' item';$('#cartItems').innerHTML=cart.length?cart.map(i=>`<div class="cart-line"><div class="cart-line-info"><strong>${i.name}</strong><small>${rupiah(i.price)} / unit</small></div><div class="qty-control"><button data-cartminus="${i.id}">−</button><span>${i.qty}</span><button data-cartplus="${i.id}">+</button></div><strong>${rupiah(i.qty*i.price)}</strong></div>`).join(''):empty('Keranjang masih kosong.');$('#cartSubtotal').textContent=rupiah(total);$('#cartTotal').textContent=rupiah(total);$('#cashDifferenceLabel').textContent=difference<0?'Kurang bayar':'Kembalian';$('#cashChange').textContent=rupiah(Math.abs(difference));$('#cashChange').classList.toggle('is-shortfall',difference<0)}
function renderTransactions(){
  const q=($('#transactionSearch')?.value||'').toLowerCase(),list=[...transactions].reverse().filter(t=>t.id.toLowerCase().includes(q));
  $('#transactionsTable').innerHTML=list.length?table(['NO. TRANSAKSI','TANGGAL','JUMLAH ITEM','TOTAL','STATUS BAYAR','LABA KOTOR','AKSI'],list.map(t=>{
    const due=outstandingBalance(t),actions=[due?`<button class="action-btn" data-collect-payment="${t.id}">Terima Pembayaran</button>`:'',`<button class="action-btn" data-receipt="${t.id}">Cetak Nota</button>`].filter(Boolean).join(' ');
    return[t.id,dateLabel(t.date),t.items.reduce((s,i)=>s+i.qty,0),rupiah(t.total),due?`<span class="badge badge-orange">Belum lunas · ${rupiah(due)}</span>`:'<span class="badge badge-green">Lunas</span>',rupiah(t.profit),actions];
  })):empty('Belum ada transaksi.')
}
function collectPayment(transactionId){
  const transaction=transactions.find(item=>item.id===transactionId),due=transaction?outstandingBalance(transaction):0;
  if(!transaction||due<=0)return toast('Transaksi ini tidak memiliki tagihan tersisa.');
  openModal('Terima pembayaran',`<form id="modalForm"><p class="muted">Sisa tagihan: <strong>${rupiah(due)}</strong></p><div class="form-field"><label for="paymentAmount">Jumlah pembayaran</label><input class="input" id="paymentAmount" name="amount" type="number" min="1" max="${due}" step="1" required autofocus></div><div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelModal">Batal</button><button class="btn btn-primary" type="submit">Simpan pembayaran</button></div></form>`,async formData=>{
    const amount=Number(formData.get('amount')),current=transactions.find(item=>item.id===transactionId),currentDue=current?outstandingBalance(current):0;
    if(!current||currentDue<=0){closeModal();renderAll();toast('Transaksi ini sudah lunas.');return}
    if(!Number.isSafeInteger(amount)||amount<=0||amount>currentDue){toast(`Masukkan jumlah dari Rp1 sampai ${rupiah(currentDue)}.`);return}
    if(!Array.isArray(current.payments))current.payments=[];
    current.payments.push({amount,date:today(),createdAt:new Date().toISOString()});
    current.balanceDue=currentDue-amount;
    const submitButton=$('#modalForm button[type="submit"]');
    submitButton.disabled=true;
    try{
      if(!await save())return;
      closeModal();
      renderAll();
      printReceipt(current);
      toast(current.balanceDue?'Pembayaran dicatat; tagihan masih tersisa.':'Pembayaran diterima; transaksi lunas.');
    }finally{
      submitButton.disabled=false;
    }
  });
  $('#cancelModal').onclick=closeModal;
}
function renderReports(){const revenue=transactions.reduce((s,t)=>s+t.total,0),cost=transactions.reduce((s,t)=>s+t.cost,0),profit=revenue-cost,loss=losses.reduce((s,l)=>s+l.amount,0),outstanding=transactions.reduce((sum,t)=>sum+outstandingBalance(t),0),unpaidCount=transactions.filter(t=>outstandingBalance(t)>0).length;$('#reportRevenue').textContent=rupiah(revenue);$('#reportCost').textContent=rupiah(cost);$('#reportProfit').textContent=rupiah(profit);$('#reportLoss').textContent=rupiah(loss);$('#reportSummary').innerHTML=`<div><span>Total Transaksi</span><strong>${transactions.length}</strong></div><div><span>Rata-rata Nilai Transaksi</span><strong>${rupiah(transactions.length?revenue/transactions.length:0)}</strong></div><div><span>Tagihan Belum Lunas</span><strong>${rupiah(outstanding)}</strong></div><div><span>Transaksi Belum Lunas</span><strong>${unpaidCount}</strong></div><div><span>Estimasi Laba Setelah Kerugian</span><strong>${rupiah(profit-loss)}</strong></div><div><span>Produk Terdaftar</span><strong>${products.length} jenis</strong></div>`}
function renderStore(){const q=($('#storeSearch')?.value||'').toLowerCase();const list=products.filter(p=>p.name.toLowerCase().includes(q));$('#storeProducts').innerHTML=list.map(p=>`<article class="store-card"><div class="product-emoji">${p.emoji}</div><h3>${p.name}</h3><p>${p.category}</p><div class="store-card-bottom"><strong>${rupiah(p.sell)}</strong>${p.stock<=0?'<span class="badge badge-red">Habis</span>':p.stock<=p.min?'<span class="badge badge-orange">Terbatas</span>':'<span class="badge badge-green">Tersedia</span>'}</div></article>`).join('')||empty('Produk tidak ditemukan.')}
function dateOffsetKey(offset){const date=new Date(`${today()}T00:00:00`);date.setDate(date.getDate()+offset);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`}
function growthAxisLabel(value){const format=new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});if(value>=1_000_000_000)return `Rp${format.format(value/1_000_000_000)} M`;if(value>=1_000_000)return `Rp${format.format(value/1_000_000)} jt`;if(value>=1_000)return `Rp${format.format(value/1_000)} rb`;return rupiah(value)}
function renderSalesGrowthChart(){
 const dates=Array.from({length:7},(_,index)=>dateOffsetKey(index-6));
 const revenueForRange=(start,end)=>transactions.reduce((sum,transaction)=>{const amount=Number(transaction.total);return sum+(transaction.date>=start&&transaction.date<=end&&Number.isFinite(amount)?Math.max(0,amount):0)},0);
 const dailyRevenue=dates.map(date=>revenueForRange(date,date)),currentTotal=dailyRevenue.reduce((sum,value)=>sum+value,0),previousTotal=revenueForRange(dateOffsetKey(-13),dateOffsetKey(-7)),comparison=$('#salesGrowthComparison');
 $('#salesGrowthTotal').textContent=rupiah(currentTotal);
 comparison.className='growth-comparison';
 if(previousTotal===0){comparison.classList.add('is-neutral');comparison.textContent=currentTotal>0?'Transaksi mulai tercatat':'Belum ada data untuk dibandingkan'}
 else{const change=(currentTotal-previousTotal)/previousTotal*100;if(Math.abs(change)<0.5){comparison.classList.add('is-neutral');comparison.textContent='Stabil dibanding 7 hari sebelumnya'}else{comparison.classList.add(change>0?'is-positive':'is-negative');const amount=Math.round(Math.abs(change));comparison.textContent=`${change>0?'Naik':'Turun'} ${amount||'<1'}% dari 7 hari sebelumnya`}}
 $('#salesGrowthEmpty').hidden=dailyRevenue.some(value=>value>0);
 const container=$('#salesGrowthChart'),width=Math.max(320,Math.round(container.clientWidth||760)),height=220,left=width<440?44:62,right=14,top=14,bottom=37,plotWidth=width-left-right,plotHeight=height-top-bottom,peak=Math.max(...dailyRevenue),rawMax=peak||10000,magnitude=10**Math.floor(Math.log10(rawMax)),step=[1,2,5,10].find(value=>rawMax/magnitude<=value)||10,chartMax=step*magnitude;
 const points=dailyRevenue.map((value,index)=>({x:left+plotWidth*index/6,y:top+plotHeight*(1-value/chartMax)})),linePath=points.map((point,index)=>`${index?'L':'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '),areaPath=`${linePath} L ${points[6].x.toFixed(1)} ${(top+plotHeight).toFixed(1)} L ${points[0].x.toFixed(1)} ${(top+plotHeight).toFixed(1)} Z`;
 const grid=[0,.5,1].map(value=>{const y=top+plotHeight*(1-value);return `<g><line class="growth-grid-line" x1="${left}" y1="${y.toFixed(1)}" x2="${width-right}" y2="${y.toFixed(1)}"></line><text class="growth-axis-label growth-y-label" x="${left-8}" y="${(y+3).toFixed(1)}" text-anchor="end">${growthAxisLabel(chartMax*value)}</text></g>`}).join('');
 const labels=dates.map((date,index)=>{const label=new Date(`${date}T00:00:00`).toLocaleDateString('id-ID',{day:'numeric',month:'short'});return `<text class="growth-axis-label growth-x-label" x="${points[index].x.toFixed(1)}" y="${height-10}" text-anchor="middle">${label}</text>`}).join('');
 const markers=points.map((point,index)=>{
  const x=point.x.toFixed(1),y=point.y.toFixed(1);
  return `<g class="growth-santa" transform="translate(${x} ${y})" role="img" aria-label="${dates[index]}: ${rupiah(dailyRevenue[index])}">
   <title>${dates[index]}: ${rupiah(dailyRevenue[index])}</title>
   <circle class="growth-santa-shadow" cx="0" cy="1" r="11"></circle>
   <circle class="growth-santa-face" cx="0" cy="3" r="6.5"></circle>
   <path class="growth-santa-beard" d="M-7 3 C-8 10 -3 14 0 15 C4 14 8 10 7 3 C5 8 3 9 0 10 C-3 9 -5 8 -7 3Z"></path>
   <path class="growth-santa-hat" d="M-7 0 C-6 -7 3 -10 7 -5 C9 -3 8 1 6 2 L-7 2Z"></path>
   <circle class="growth-santa-pom" cx="8" cy="-6" r="3"></circle>
   <circle class="growth-santa-eye" cx="-2.2" cy="2.5" r=".75"></circle>
   <circle class="growth-santa-eye" cx="2.2" cy="2.5" r=".75"></circle>
   <circle class="growth-santa-nose" cx="0" cy="5" r="1.35"></circle>
  </g>`;
 }).join('');
 container.innerHTML=`<svg class="growth-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Pendapatan harian selama 7 hari terakhir"><defs><linearGradient id="growthArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#b45738" stop-opacity=".2"></stop><stop offset="100%" stop-color="#b45738" stop-opacity="0"></stop></linearGradient></defs>${grid}<path class="growth-area" d="${areaPath}"></path><path class="growth-line" d="${linePath}"></path>${markers}${labels}</svg>`;
}
function renderAll(){renderDashboard();renderAlerts();renderSalesGrowthChart();renderProducts();renderInventory();renderPos();renderTransactions();renderReports();renderStore()}
function openModal(title,html,onSubmit){$('#modalTitle').textContent=title;$('#modalBody').innerHTML=html;$('#modalBackdrop').classList.add('show');$('#modalForm')?.addEventListener('submit',e=>{e.preventDefault();onSubmit(new FormData(e.target))})}
function closeModal(){$('#modalBackdrop').classList.remove('show')}
function productForm(p={}){openModal(p.id?'Edit Produk':'Tambah Produk',`<form id="modalForm"><div class="form-grid"><div class="form-field"><label>Kode Produk</label><input class="input" name="code" required value="${p.code||'BR'+String(Date.now()).slice(-4)}"></div><div class="form-field"><label>Nama Produk</label><input class="input" name="name" required value="${p.name||''}"></div><div class="form-field"><label>Kategori</label><input class="input" name="category" required value="${p.category||''}" placeholder="Contoh: Makanan"></div><div class="form-field"><label>Ikon / Emoji</label><input class="input" name="emoji" value="${p.emoji||'📦'}"></div><div class="form-field"><label>Harga Modal</label><input class="input" type="number" min="0" name="buy" required value="${p.buy??''}"></div><div class="form-field"><label>Harga Jual</label><input class="input" type="number" min="0" name="sell" required value="${p.sell??''}"></div><div class="form-field"><label>Stok Awal</label><input class="input" type="number" min="0" name="stock" required value="${p.stock??0}" ${p.id?'disabled':''}></div><div class="form-field"><label>Batas Minimum Stok</label><input class="input" type="number" min="0" name="min" value="${p.min??5}"></div><div class="form-field full"><label>Tanggal Expired (opsional)</label><input class="input" type="date" name="expiry" value="${p.expiry||''}"></div></div><div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelModal">Batal</button><button class="btn btn-primary">Simpan Produk</button></div></form>`,async fd=>{const data=Object.fromEntries(fd);const item={...p,...data,id:p.id||Date.now(),buy:Number(data.buy),sell:Number(data.sell),stock:p.id?p.stock:Number(data.stock),min:Number(data.min)};if(p.id)products=products.map(x=>x.id===p.id?item:x);else{products.push(item);if(item.stock)movements.push({date:today(),productId:item.id,type:'in',qty:item.stock,note:'Stok awal produk'})}if(!await save())return;closeModal();renderAll();toast('Data produk berhasil disimpan.')});$('#cancelModal').onclick=closeModal}
function stockForm(){const options=products.map(p=>`<option value="${p.id}">${p.name} (stok: ${p.stock})</option>`).join('');openModal('Catat Pergerakan Stok',`<form id="modalForm"><div class="form-grid"><div class="form-field full"><label>Produk</label><select class="input" name="productId" required>${options}</select></div><div class="form-field"><label>Jenis Pergerakan</label><select class="input" name="type"><option value="in">Barang masuk</option><option value="out">Barang keluar / rusak</option></select></div><div class="form-field"><label>Jumlah</label><input class="input" name="qty" type="number" min="1" required></div><div class="form-field full"><label>Keterangan</label><input class="input" name="note" placeholder="Contoh: Pembelian dari supplier"></div><div class="form-field full"><label>Tanggal Expired batch (jika barang masuk)</label><input class="input" type="date" name="expiry"></div></div><div class="modal-actions"><button type="button" class="btn btn-secondary" id="cancelModal">Batal</button><button class="btn btn-primary">Simpan</button></div></form>`,async fd=>{const d=Object.fromEntries(fd),p=productById(d.productId),qty=Number(d.qty);if(d.type==='out'&&qty>p.stock){toast('Jumlah keluar melebihi stok tersedia.');return}p.stock+=d.type==='in'?qty:-qty;if(d.type==='in'&&d.expiry)p.expiry=d.expiry;movements.push({date:today(),productId:p.id,type:d.type,qty,note:d.note});if(d.type==='out'&&d.note.toLowerCase().match(/rusak|expired|kedaluwarsa/))losses.push({amount:p.buy*qty,productId:p.id,date:today(),note:d.note});if(!await save())return;closeModal();renderAll();toast('Pergerakan stok berhasil dicatat.')});$('#cancelModal').onclick=closeModal}
function addToCart(id){const p=productById(id),line=cart.find(i=>i.id===p.id);if(!p||p.stock<=0)return toast('Stok produk habis.');if(line){if(line.qty>=p.stock)return toast('Jumlah melebihi stok tersedia.');line.qty++}else cart.push({id:p.id,name:p.name,price:p.sell,cost:p.buy,qty:1});renderCart()}
async function finishCheckout(){
  if(!cart.length)return toast('Keranjang masih kosong.');
  const cashInput=$('#cashReceived').value.trim();
  if(cashInput==='')return toast('Masukkan jumlah uang yang diterima.');
  const cash=Number(cashInput);
  if(!Number.isFinite(cash)||cash<0)return toast('Jumlah pembayaran tidak valid.');
  const total=cart.reduce((sum,item)=>sum+item.qty*item.price,0);
  for(const item of cart){const product=productById(item.id);if(!product||product.stock<item.qty)return toast(`Stok ${item.name} tidak mencukupi.`)}
  const tx={
    id:'TRX-'+Date.now().toString().slice(-8),
    date:today(),
    createdAt:new Date().toISOString(),
    items:cart.map(item=>({...item})),
    total,
    cost:cart.reduce((sum,item)=>sum+item.qty*item.cost,0),
    profit:cart.reduce((sum,item)=>sum+item.qty*(item.price-item.cost),0),
    cash,
    change:Math.max(0,cash-total),
    balanceDue:Math.max(0,total-cash),
    payments:[]
  };
  cart.forEach(item=>{const product=productById(item.id);product.stock-=item.qty;movements.push({date:today(),productId:product.id,type:'out',qty:item.qty,note:'Penjualan '+tx.id})});
  transactions.push(tx);
  const checkoutButton=$('#checkoutBtn');
  checkoutButton.disabled=true;
  try{
    if(!await save())return;
    cart=[];
    $('#cashReceived').value='';
    renderAll();
    printReceipt(tx);
    toast(tx.balanceDue?'Transaksi tercatat dengan sisa tagihan.':'Transaksi berhasil disimpan.');
  }finally{
    checkoutButton.disabled=false;
  }
}
function printReceipt(tx){
  const due=outstandingBalance(tx),received=tx.cash===undefined||tx.cash===null?Number(tx.total)||0:Number(tx.cash)||0,change=Math.max(0,Number(tx.change)||0),payments=Array.isArray(tx.payments)?tx.payments:[],paymentRows=payments.map((payment,index)=>`<div class="receipt-line"><span>Pembayaran lanjutan ${index+1} (${dateLabel(payment.date)})</span><span>${rupiah(payment.amount)}</span></div>`).join('');
  $('#receiptArea').innerHTML=`<h2>SMARTSTORE</h2><hr><p>No: ${tx.id}</p><p>Tanggal: ${dateLabel(tx.date)}</p><hr>${tx.items.map(i=>`<div><div>${i.name} x${i.qty}</div><div class="receipt-line"><span>${rupiah(i.price)} / unit</span><b>${rupiah(i.qty*i.price)}</b></div></div>`).join('')}<hr><div class="receipt-line"><b>TOTAL TAGIHAN</b><b>${rupiah(tx.total)}</b></div><div class="receipt-line"><span>Uang diterima saat checkout</span><span>${rupiah(received)}</span></div><div class="receipt-line"><span>Kembalian saat checkout</span><span>${rupiah(change)}</span></div>${paymentRows}<div class="receipt-line"><b>Total dibayar</b><b>${rupiah(totalPaid(tx))}</b></div><div class="receipt-line"><b>Status</b><b>${due?'BELUM LUNAS':'LUNAS'}</b></div>${due?`<div class="receipt-line"><b>Sisa tagihan</b><b>${rupiah(due)}</b></div><p class="receipt-warning">PEMBAYARAN BELUM LUNAS. SISA TAGIHAN HARUS DIBAYAR.</p>`:''}<hr><p class="receipt-center">Terima kasih!</p>`;
  window.print();
}
function applyTheme(theme){
  const dark=theme==='dark';
  document.body.classList.toggle('dark-theme',dark);
  const toggle=$('#themeToggle'),meta=document.querySelector('meta[name="theme-color"]');
  if(toggle){
    toggle.setAttribute('aria-pressed',String(dark));
    toggle.setAttribute('aria-label',dark?'Aktifkan mode terang':'Aktifkan mode gelap');
    toggle.setAttribute('title',dark?'Aktifkan mode terang':'Aktifkan mode gelap');
    toggle.querySelector('.theme-toggle-icon').textContent=dark?'☀':'☾';
  }
  const authToggle=$('#authThemeToggle');
  if(authToggle){
    authToggle.setAttribute('aria-pressed',String(dark));
    authToggle.setAttribute('aria-label',dark?'Aktifkan mode terang':'Aktifkan mode gelap');
    authToggle.setAttribute('title',dark?'Aktifkan mode terang':'Aktifkan mode gelap');
    authToggle.querySelector('span').textContent=dark?'☀':'☾';
  }
  if(meta)meta.setAttribute('content',dark?'#101914':'#17352b');
}
function bindEvents(){
  document.addEventListener('click',async e=>{
    const nav=e.target.closest('[data-page]');
    if(nav)showPage(nav.dataset.page);
    const go=e.target.closest('[data-goto]');
    if(go)showPage(go.dataset.goto);
    const add=e.target.closest('[data-addcart]');
    if(add)addToCart(add.dataset.addcart);
    const edit=e.target.closest('[data-edit]');
    if(edit)productForm(productById(edit.dataset.edit));
    const del=e.target.closest('[data-delete]');
    if(del&&confirm('Hapus produk ini?')){
      products=products.filter(p=>p.id!==Number(del.dataset.delete));
      if(await save()){renderAll();toast('Produk dihapus.')}
    }
    const plus=e.target.closest('[data-cartplus]');
    if(plus){const l=cart.find(i=>i.id===Number(plus.dataset.cartplus)),p=productById(l.id);if(l.qty<p.stock)l.qty++;else toast('Stok tidak mencukupi.');renderCart()}
    const minus=e.target.closest('[data-cartminus]');
    if(minus){const l=cart.find(i=>i.id===Number(minus.dataset.cartminus));l.qty--;if(l.qty<=0)cart=cart.filter(i=>i!==l);renderCart()}
    const collect=e.target.closest('[data-collect-payment]');
    if(collect)collectPayment(collect.dataset.collectPayment);
    const receipt=e.target.closest('[data-receipt]');
    if(receipt){const tx=transactions.find(t=>t.id===receipt.dataset.receipt);if(tx)printReceipt(tx)}
  });
  $('#addProductBtn').onclick=()=>productForm();
  $('#stockActionBtn').onclick=()=>products.length?stockForm():toast('Tambahkan produk terlebih dahulu.');
  $('#closeModal').onclick=closeModal;
  $('#modalBackdrop').addEventListener('click',e=>{if(e.target.id==='modalBackdrop')closeModal()});
  $('#checkoutBtn').onclick=finishCheckout;
  $('#cashReceived').addEventListener('input',renderCart);
  $('#clearCart').onclick=()=>{cart=[];renderCart()};
  $('#productSearch').addEventListener('input',renderProducts);
  $('#categoryFilter').addEventListener('change',renderProducts);
  $('#posSearch').addEventListener('input',renderPos);
  $('#transactionSearch').addEventListener('input',renderTransactions);
  $('#storeSearch').addEventListener('input',renderStore);
  $('#mobileMenu').onclick=toggleSidebar;
  window.addEventListener('resize',syncSidebarToggle);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&authSession?.user)refreshProfileAvatar(authSession.user)});
  $('#notificationButton').onclick=()=>showPage('alerts');
  $('#themeToggle').onclick=()=>{
    const next=document.body.classList.contains('dark-theme')?'light':'dark';
    localStorage.setItem('smartstore_theme',next);
    applyTheme(next);
  };
  $('#authThemeToggle').onclick=()=>{
    const next=document.body.classList.contains('dark-theme')?'light':'dark';
    localStorage.setItem('smartstore_theme',next);
    applyTheme(next);
  };
  $('#adminLoginForm').addEventListener('submit',handleAdminLogin);
  $('#openGuestCatalog').onclick=()=>showPage('store');
  $('#adminLoginFromCatalog').onclick=()=>showSignIn();
  $('#signOutButton').onclick=handleAdminSignOut;
  $('#signOutButtonProfile').onclick=handleAdminSignOut;
  $('#signOutDuringSync').onclick=handleAdminSignOut;
  $('#retryCloudLoadButton').onclick=()=>{if(authSession?.user)loadStoreData(authSession.user)};
  $('#profileForm').addEventListener('submit',saveProfile);
  $('#passwordForm').addEventListener('submit',updatePassword);
  $('#chooseAvatarButton').onclick=()=>$('#profileAvatarInput').click();
  $('#profileAvatarInput').addEventListener('change',uploadProfileAvatar);
  $('#removeAvatarButton').onclick=removeProfileAvatar;
}
document.body.classList.add('auth-view');
applyTheme(localStorage.getItem('smartstore_theme')==='dark'?'dark':'light');
if(localStorage.getItem('smartstore_sidebarCollapsed')==='true')document.body.classList.add('sidebar-collapsed');bindEvents();syncSidebarToggle();initializeAuthentication();
