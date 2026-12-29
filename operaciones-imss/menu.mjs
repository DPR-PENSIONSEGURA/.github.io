window.nvPanelReady?.then(staff=>{
 if(!staff?.is_owner||staff.service||staff.must_change_password)return;
 const group=document.querySelector('.nv-menu-group .admin-menu-grid');
 if(!group||group.querySelector('[data-operaciones-imss]'))return;
 const a=document.createElement('a');
 a.className='admin-menu-btn';a.href='/operaciones-imss/?vista=control';a.dataset.operacionesImss='1';
 a.innerHTML='<span class="nv-menu-item"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 20V4h18v16H3Zm0-11h18m-9 0v11M7 14h2m6 0h3m-3 3h3"/></svg><span>Operaciones IMSS</span></span>';
 group.prepend(a);
}).catch(()=>{});
