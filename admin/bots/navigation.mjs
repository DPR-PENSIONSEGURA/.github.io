export function addBotsNavigation(document,staff){
 if(staff?.is_owner!==true||staff.role==='proveedor'||staff.service||document.querySelector('[data-bots-admin-link]'))return null;
 const group=document.querySelector('.nv-menu-group .admin-menu-grid');if(!group)return null;
 const link=document.createElement('a');link.href='/admin/bots/';link.className='admin-menu-btn';link.dataset.botsAdminLink='true';link.title='Control de bots';link.setAttribute('aria-label','Control de bots');
 const item=document.createElement('span');item.className='nv-menu-item';
 item.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 7V3M10 3h4M1 12v4m22-4v4M8 16h8"/><circle cx="8.5" cy="12" r=".7" fill="currentColor"/><circle cx="15.5" cy="12" r=".7" fill="currentColor"/></svg>';
 const label=document.createElement('span');label.className='nv-menu-label';label.textContent='Control de bots';item.append(label);link.append(item);group.prepend(link);return link;
}
if(typeof document!=='undefined')void(async()=>{try{addBotsNavigation(document,await window.nvPanelReady);}catch{}})();
export function addNovaNavigation(doc,staff) {
 if(staff?.is_owner!==true||staff.role!=='admin'||staff.service||staff.must_change_password||doc.querySelector('[data-nova-menu]'))return;
 const grid=doc.querySelector('.nv-menu-group .admin-menu-grid');if(!grid)return;
 const link=doc.createElement('a');link.href='/admin/nova/';link.className='admin-menu-btn';link.dataset.novaMenu='true';
 link.title='NOVA · Memoria y ahorro';link.setAttribute('aria-label',link.title);
 link.innerHTML='<span class="nv-menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9ZM19 2v6m-3-3h6m-2 12v4m-2-2h4"/></svg><span class="nv-menu-label">NOVA · Memoria y ahorro</span></span>';
 grid.prepend(link);return link;
}
if(typeof document!=='undefined')window.nvPanelReady?.then(s=>addNovaNavigation(document,s)).catch(()=>{});
