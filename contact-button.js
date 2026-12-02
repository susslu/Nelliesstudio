(function(){
  if(document.querySelector('.nellies-contact')) return;
  const style=document.createElement('style');
  style.textContent='.nellies-contact{position:fixed;right:16px;bottom:16px;z-index:9999;display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 18px;border:1px solid #fff;border-radius:4px;background:#fff;color:#090909!important;font:800 13px/1 Arial,Helvetica,sans-serif;letter-spacing:.8px;text-decoration:none;box-shadow:0 5px 22px rgba(0,0,0,.38)}.nellies-contact:focus-visible{outline:3px solid #8ab4f8;outline-offset:3px}';
  document.head.appendChild(style);
  const link=document.createElement('a');
  link.className='nellies-contact';
  link.href='mailto:nelliesstudiolanta@gmail.com?subject=Nellies%20Studio%20question';
  link.textContent='CONTACT US';
  link.setAttribute('aria-label','Contact Nellies Studio by email');
  document.body.appendChild(link);
})();