export function addClientsLink(doc,staff){
 if(staff?.is_owner!==true||staff.role!=='admin'||staff.service||staff.must_change_password||doc.querySelector('[data-clientes-api]'))return;
 const grid=doc.querySelector('.nv-menu-group .admin-menu-grid');
 if(!grid)return;
 const link=doc.createElement('a');link.href='/admin/clientes-api/';link.className='admin-menu-btn';link.dataset.clientesApi='true';
 link.title='Clientes API';link.setAttribute('aria-label','Clientes API');
 link.innerHTML='<span class="nv-menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8.5" cy="7" r="3.5"/><path d="M2 20v-2a6.5 5 0 0 1 12-3m2-11a3.5 3.5 0 0 1 0 6m3 4 3 3-3 3m-4-6-3 3 3 3"/></svg><span class="nv-menu-label">Clientes API</span></span>';
 grid.prepend(link);
}
if(typeof document!=='undefined')window.nvPanelReady?.then(s=>addClientsLink(document,s)).catch(()=>{});
