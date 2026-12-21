import {initializeApp} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {getAuth,onAuthStateChanged,getIdToken} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {mount} from './vista.mjs?v=15';
const firebaseConfig = {
            apiKey: "AIzaSyAEDygVfkQbJgMuEmm_We-OlQFTKzQ1raM",
            authDomain: "pensionsegura-9c817.firebaseapp.com",
            projectId: "pensionsegura-9c817"
        };
const auth=getAuth(initializeApp(firebaseConfig));
const load=mount(async body=>{
 const user=auth.currentUser;
 if(!user||localStorage.getItem("dpr_login_activo")!=="1"||!(Date.now()-Number(localStorage.getItem("dpr_login_inicio_ms"))<43200000))throw Error("SESSION");
 const token=await getIdToken(user);
 if(user!==auth.currentUser)throw Error("SESSION");
 const response=await fetch("https://api-326bly7kmq-uc.a.run.app/api/v1/cliente/alta-api",{
  method:"POST",credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",
  headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body),signal:AbortSignal.timeout(18000)
 });
 if(user!==auth.currentUser)throw Error("SESSION");
 const json=await response.json();
 if(!response.ok||!json?.success||!json.data?.ok)throw Error(json.error||"OFFLINE");
 return json.data;
});
onAuthStateChanged(auth,load);
