import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { getFirestore, doc, getDocFromServer, onSnapshot, runTransaction, collection, getDocs } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js';

const config = {
  apiKey: 'AIzaSyB4HMDoS1Yp-zoJdRzEHGUviUjL_qZkDX8',
  authDomain: 'portfolio-epitacio-souza.firebaseapp.com',
  projectId: 'portfolio-epitacio-souza',
  storageBucket: 'portfolio-epitacio-souza.firebasestorage.app',
  messagingSenderId: '119105746880',
  appId: '1:119105746880:web:9a08670c35654205a93a25'
};
const ADMIN_UID = 'UqoyXdtVl9W3q1HYcYk6tuMeBmq1';
const VISITOR_UID = 'jo0MHuJl3zbdh4DzONZ54uwJpgs2';
const emails = { DUT8: 'epitacioeu0001@gmail.com', VIEW: 'view@portfolio-epitacio.invalid' };
const app = initializeApp(config), auth = getAuth(app), db = getFirestore(app);
const portfolio = doc(db, 'portfolio', 'dados');
const gate = document.getElementById('authGate');
const form = document.getElementById('authForm');
const error = document.getElementById('authError');
const button = document.getElementById('authSubmit');
const actions = document.querySelector('.global-actions');
const logout = document.getElementById('authLogout');
let unsubscribe = null, reportUnsubscribe = null, generation = 0, cloudPayload = null;

// Records excluded from the project dashboards are packed losslessly in one JSON entry.
// Older versions preserve this entry as an archived record instead of deleting it.
async function transformPortfolioBytes(input, kind) {
 const stream=kind==='compress'?new CompressionStream('gzip'):new DecompressionStream('gzip');
 const writer=stream.writable.getWriter();const result=new Response(stream.readable).arrayBuffer();
 await writer.write(input);await writer.close();return new Uint8Array(await result);
}
async function packPortfolioRecords(records) {
 const packed=[], visible=[];
 records.forEach((item,index)=>{if(item.archivedFromPreviousUpload||item.equipmentOnly)packed.push([index,item]);else visible.push(item)});
 if(!packed.length)return records;
 if(typeof CompressionStream==='undefined')throw new Error('Atualize o navegador para permitir a importação com muitos registros.');
 const bytes=new TextEncoder().encode(JSON.stringify(packed));const zipped=await transformPortfolioBytes(bytes,'compress');
 let encoded='';for(let i=0;i<zipped.length;i+=32768)encoded+=String.fromCharCode(...zipped.subarray(i,i+32768));
 return [...visible,{archivedFromPreviousUpload:true,portfolioPackedVersion:1,portfolioPackedData:btoa(encoded)}];
}
async function unpackPortfolioRecords(records) {
 const result=[];
 for(const item of records){
  if(item?.portfolioPackedVersion!==1){result.push(item);continue;}
  if(typeof DecompressionStream==='undefined')throw new Error('Atualize o navegador para abrir os dados do portfólio.');
  const binary=atob(item.portfolioPackedData),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
  const unpacked=JSON.parse(new TextDecoder().decode(await transformPortfolioBytes(bytes,'decompress')));
  if(!Array.isArray(unpacked)||unpacked.some(pair=>!Array.isArray(pair)||pair.length!==2||!Number.isInteger(pair[0])||pair[0]<0||!pair[1]||typeof pair[1]!=='object'||pair[1].portfolioPackedVersion))throw new Error('Dados compactados inválidos.');
  for(const [index,record] of unpacked)result.splice(index,0,record);
 }
 return result;
}
function lock(message = '') {
  document.body.classList.remove('signed-in');
  gate.hidden = false;
  actions.hidden = true;
  logout.hidden = true;
  window.portfolioIsAdmin = false;
  cloudPayload = null;
  window.portfolioApplyReports([]);
  window.portfolioApplyCloud([]);
  window.portfolioApplyPhoto(null);
  window.portfolioApplyUpdatedAt(null);
  error.textContent = message;
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const username = document.getElementById('authUser').value.trim().toUpperCase();
  const email = emails[username];
  if (!email) { error.textContent = 'Usuário ou senha inválidos.'; return; }
  button.disabled = true; error.textContent = '';
  try { await signInWithEmailAndPassword(auth, email, document.getElementById('authPassword').value); }
  catch { error.textContent = 'Não foi possível entrar. Confira usuário, senha e conexão.'; }
  finally { document.getElementById('authPassword').value = ''; button.disabled = false; }
});
logout.addEventListener('click', () => signOut(auth));
window.portfolioCloudVersion = () => cloudPayload;
window.portfolioCloudSave = async (records, expectedPayload, options = {}) => {
  if (!auth.currentUser || auth.currentUser.uid !== ADMIN_UID) throw new Error('Apenas o administrador pode alterar os dados.');
  const payload = JSON.stringify(await packPortfolioRecords(records));
  if (new TextEncoder().encode(payload).length > 950000) throw new Error('A planilha excede o limite de armazenamento desta versão.');
  await runTransaction(db, async transaction => {
    const current = await transaction.get(portfolio);
    const currentPayload = current.exists() ? current.data().payload : null;
    if (currentPayload !== expectedPayload) throw new Error('Os dados na nuvem foram alterados durante a importação. Recarregue e tente novamente.');
    const photo = current.exists() ? (current.data().fotoPerfil || '') : '';
    if (new TextEncoder().encode(payload).length + new TextEncoder().encode(photo).length > 950000) throw new Error('Os dados e a foto excedem o limite de armazenamento desta versão.');
    const changes = { payload };
    if (options.updateUploadTime !== false) changes.atualizadoEm = new Date().toISOString();
    transaction.set(portfolio, changes, { merge: true });
  });
};
window.portfolioSavePhoto = async (photo, onlyIfMissing = false) => {
  if (!auth.currentUser || auth.currentUser.uid !== ADMIN_UID) throw new Error('Apenas o administrador pode alterar a foto.');
  await runTransaction(db, async transaction => {
    const current = await transaction.get(portfolio);
    if (!current.exists()) throw new Error('Importe os dados do portfólio antes de adicionar a foto.');
    if (onlyIfMissing && current.data().fotoPerfil) return;
    const payload = current.data().payload || '';
    if (new TextEncoder().encode(payload).length + new TextEncoder().encode(photo).length > 950000) throw new Error('Os dados e a foto excedem o limite de armazenamento desta versão.');
    transaction.update(portfolio, { fotoPerfil: photo });
  });
};
const reports = collection(db, 'portfolioReports');
window.portfolioSaveReport = async (key, dataUrl) => {
 if(!auth.currentUser || auth.currentUser.uid !== ADMIN_UID) throw new Error('Apenas DUT8 pode anexar imagens.');
 if(!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) throw new Error('Selecione uma imagem PNG, JPEG ou WebP.');
 if(dataUrl.length > 7500000) throw new Error('A imagem excede o limite de 5 MB desta versão.');
 const target=doc(reports,key), pieces=dataUrl.match(/[\s\S]{1,500000}/g) || [];
 await runTransaction(db,async tx=>{
  const old=await tx.get(target), previous=old.exists()?old.data().parts:0;
  if(!Number.isInteger(previous)||previous<0||previous>20)throw new Error('O report existente está em formato inválido.');
  pieces.forEach((piece,index)=>tx.set(doc(target,'chunks',String(index)),{data:piece}));
  for(let index=pieces.length;index<previous;index++)tx.delete(doc(target,'chunks',String(index)));
  tx.set(target,{parts:pieces.length,updatedAt:new Date().toISOString()});
 });
};
window.portfolioRemoveReport = async key => {
 if(!auth.currentUser || auth.currentUser.uid !== ADMIN_UID)throw new Error('Apenas DUT8 pode remover imagens.');
 const target=doc(reports,key);
 await runTransaction(db,async tx=>{
  const old=await tx.get(target);if(!old.exists())return;
  const previous=old.data().parts;if(!Number.isInteger(previous)||previous<0||previous>20)throw new Error('O report existente está em formato inválido.');
  for(let index=0;index<previous;index++)tx.delete(doc(target,'chunks',String(index)));
  tx.set(target,{parts:0,updatedAt:new Date().toISOString()});
 });
};
window.portfolioLoadReport = async key => {
 if(!auth.currentUser || ![ADMIN_UID,VISITOR_UID].includes(auth.currentUser.uid))throw new Error('Entre no portfólio para visualizar.');
 const target=doc(reports,key),snapshot=await getDocFromServer(target);
 if(!snapshot.exists())throw new Error('Report não encontrado.');
 const count=snapshot.data().parts;if(!Number.isInteger(count)||count<1||count>20)throw new Error('Report inválido.');
 const chunks=await Promise.all(Array.from({length:count},(_,i)=>getDocFromServer(doc(target,'chunks',String(i)))));
 if(chunks.some(c=>!c.exists()||typeof c.data().data!=='string'))throw new Error('O report está incompleto.');
 const result=chunks.map(c=>c.data().data).join('');if(!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(result))throw new Error('Imagem inválida.');return result;
};
onAuthStateChanged(auth, async user => {
  const thisGeneration = ++generation;
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  if (reportUnsubscribe) { reportUnsubscribe(); reportUnsubscribe = null; }
  lock();
  if (!user) return;
  if (![ADMIN_UID, VISITOR_UID].includes(user.uid)) { await signOut(auth); lock('Usuário sem acesso ao portfólio.'); return; }
  try {
    const snapshot = await getDocFromServer(portfolio);
    if (thisGeneration !== generation) return;
    cloudPayload = snapshot.exists() ? snapshot.data().payload : null;
    const rawRecords = snapshot.exists() ? JSON.parse(cloudPayload) : [];
    if (!Array.isArray(rawRecords)) throw new Error('Dados inválidos');
    const records=await unpackPortfolioRecords(rawRecords);
    if (thisGeneration !== generation) return;
    window.portfolioIsAdmin = user.uid === ADMIN_UID;
    window.portfolioApplyCloud(records);
    window.portfolioApplyPhoto(snapshot.exists() ? snapshot.data().fotoPerfil : null);
    window.portfolioApplyUpdatedAt(snapshot.exists() ? snapshot.data().atualizadoEm : null);
    if (window.portfolioIsAdmin && snapshot.exists() && !snapshot.data().fotoPerfil) {
      try {
        const localPhoto = localStorage.getItem('portfolio-profile-photo');
        if (localPhoto && /^data:image\/jpeg;base64,/.test(localPhoto)) await window.portfolioSavePhoto(localPhoto, true);
      } catch { console.warn('Não foi possível sincronizar a foto local. Selecione-a novamente.'); }
      if (thisGeneration !== generation) return;
    }
    reportUnsubscribe=onSnapshot(reports, snap=>{if(thisGeneration===generation)window.portfolioApplyReports(snap.docs.filter(item=>Number.isInteger(item.data().parts)&&item.data().parts>0).map(item=>item.id));},()=>console.error('Falha ao carregar reports.'));
    actions.hidden = !window.portfolioIsAdmin;
    document.getElementById('profilePhoto').disabled = !window.portfolioIsAdmin;
    document.body.classList.add('signed-in'); gate.hidden = true; logout.hidden = false;
    let snapshotSequence=0;
    unsubscribe = onSnapshot(portfolio, async next => {
      const sequence=++snapshotSequence;if (thisGeneration !== generation) return;
      try { const payload = next.exists() ? next.data().payload : null; const raw = next.exists() ? JSON.parse(payload) : []; if (!Array.isArray(raw)) throw new Error('Dados inválidos'); const value=await unpackPortfolioRecords(raw);if(thisGeneration!==generation||sequence!==snapshotSequence)return;cloudPayload = payload; window.portfolioApplyCloud(value); window.portfolioApplyPhoto(next.exists() ? next.data().fotoPerfil : null); window.portfolioApplyUpdatedAt(next.exists() ? next.data().atualizadoEm : null); }
      catch { if(thisGeneration===generation&&sequence===snapshotSequence)alert('Não foi possível ler os dados atualizados.'); }
    }, () => alert('A conexão com os dados foi interrompida.'));
  } catch {
    if (thisGeneration === generation) { await signOut(auth); lock('Não foi possível carregar o portfólio. Verifique a conexão ou tente novamente.'); }
  }
});
