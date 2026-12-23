import {initializeApp} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {getAuth,onAuthStateChanged,getIdToken} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {mount} from './vista.mjs?v=16';
const firebaseConfig = {
            apiKey: "AIzaSyAEDygVfkQbJgMuEmm_We-OlQFTKzQ1raM",
            authDomain: "pensionsegura-9c817.firebaseapp.com",
            projectId: "pensionsegura-9c817"
        };
const auth=getAuth(initializeApp(firebaseConfig));
const load=mount(async body=>{
 const user=auth.currentUser;
 const check=()=>{
  const age=Date.now()-Number(localStorage.getItem("dpr_login_inicio_ms"));
  if(!user||user!==auth.currentUser||localStorage.getItem("dpr_login_activo")!=="1"||!(age>=-60000&&age<43200000))throw Error("SESSION");
 };
 check();
 const token=await getIdToken(user);
 check();
 const response=await fetch("https://api-326bly7kmq-uc.a.run.app/api/v1/cliente/alta-api",{
  method:"POST",credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",
  headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body),signal:AbortSignal.timeout(18000)
 });
 check();
 if(body.op==='package'&&response.ok){
  if(response.headers.get('content-type')?.split(';')[0]!=='application/zip')throw Error('OFFLINE');
  const bytes=new Uint8Array(await response.arrayBuffer());
  check();
  if(bytes.length<32||bytes.length>4194304||bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4)throw Error('OFFLINE');
  return new Blob([bytes],{type:'application/zip'});
 }
 const json=await response.json();
 check();
 if(!response.ok||!json?.success||!json.data?.ok)throw Error(json.error||"OFFLINE");
 return json.data;
});
onAuthStateChanged(auth,load);
