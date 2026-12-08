(() => {
 const button = document.getElementById('toggle-theme-btn');
 const icon = button?.querySelector('i');
 const saved = localStorage.getItem('girloctox-theme');
 if (saved === 'light') document.documentElement.classList.add('light-theme');
 const updateIcon = () => { if(icon) icon.className = document.documentElement.classList.contains('light-theme') ? 'fa-solid fa-sun' : 'fa-solid fa-moon'; };
 updateIcon();
 button?.addEventListener('click', () => {
   document.documentElement.classList.toggle('light-theme');
   localStorage.setItem('girloctox-theme', document.documentElement.classList.contains('light-theme') ? 'light' : 'dark');
   updateIcon();
 });
})();






