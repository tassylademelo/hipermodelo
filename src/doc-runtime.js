(function(){
var root=document.documentElement,body=document.body;
function store(k,v){try{localStorage.setItem(k,v)}catch(e){}}function load(k){try{return localStorage.getItem(k)}catch(e){return null}}
/* altura do cabeçalho -> offsets dos elementos fixos */
var hdr=document.getElementById('hdr');
function hh(){root.style.setProperty('--hh',hdr.offsetHeight+'px')}hh();
if(window.ResizeObserver)new ResizeObserver(hh).observe(hdr);else window.addEventListener('resize',hh);
/* tema */
var tb=document.getElementById('theme'),tl=tb.querySelector('.lbl');
function setT(t){root.setAttribute('data-theme',t);tl.textContent=t==='dark'?'Tema claro':'Tema escuro';store('pbi-doc-theme',t)}
if(load('pbi-doc-theme'))setT(load('pbi-doc-theme'));
tb.onclick=function(){setT(root.getAttribute('data-theme')==='dark'?'light':'dark')};
/* menu recolhível: desktop = encaixado/recolhido; telas menores = gaveta */
var mb=document.getElementById('menuBtn'),mq=window.matchMedia('(min-width:1200px)');
function docked(){return mq.matches}
function sync(){var open=docked()?!body.classList.contains('menu-collapsed'):body.classList.contains('menu-open');mb.setAttribute('aria-expanded',open)}
if(load('pbi-doc-menu')==='collapsed')body.classList.add('menu-collapsed');
function toggleMenu(force){
 if(docked()){var c=force===undefined?!body.classList.contains('menu-collapsed'):!force;body.classList.toggle('menu-collapsed',c);store('pbi-doc-menu',c?'collapsed':'open')}
 else body.classList.toggle('menu-open',force===undefined?!body.classList.contains('menu-open'):force);
 sync()}
mb.onclick=function(){toggleMenu()};
document.getElementById('menuClose').onclick=function(){toggleMenu(false)};
document.getElementById('scrim').onclick=function(){toggleMenu(false)};
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&body.classList.contains('menu-open'))toggleMenu(false)});
(mq.addEventListener?mq.addEventListener('change',function(){body.classList.remove('menu-open');sync()}):0);sync();
document.querySelectorAll('.br-menu a').forEach(function(a){a.addEventListener('click',function(){if(!docked())toggleMenu(false)})});
document.querySelectorAll('.menu-toggle').forEach(function(b){b.onclick=function(){var s=b.parentElement.nextElementSibling,o=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',o);s.hidden=!o}});
/* expandir/recolher blocos */
var ex=document.getElementById('expand'),el=ex.querySelector('.lbl'),open=false;
ex.onclick=function(){open=!open;document.querySelectorAll('main details.sec, main details.tcard').forEach(function(d){d.open=open});el.textContent=open?'Recolher seções':'Expandir seções'};
window.addEventListener('beforeprint',function(){document.querySelectorAll('details').forEach(function(d){d.open=true})});
function openTarget(){var id=decodeURIComponent(location.hash.slice(1));if(!id)return;var t=document.getElementById(id);if(!t)return;var p=t;while(p){if(p.tagName==='DETAILS')p.open=true;p=p.parentElement}}
window.addEventListener('hashchange',openTarget);openTarget();
document.addEventListener('click',function(e){var a=e.target.closest('a[href^="#"]');if(!a)return;var id=decodeURIComponent(a.getAttribute('href').slice(1)),t=document.getElementById(id);if(!t)return;
 e.preventDefault();var p=t;while(p){if(p.tagName==='DETAILS')p.open=true;p=p.parentElement}
 try{history.replaceState(null,'','#'+id)}catch(_){}requestAnimationFrame(function(){t.scrollIntoView({block:'start'})})});
/* filtro de medidas */
var q=document.getElementById('q'),qe=document.getElementById('qexpr'),qc=document.getElementById('qcount');
var ms=[].slice.call(document.querySelectorAll('details.measure'));
function norm(s){return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')}
ms.forEach(function(m){m._s=norm(m.dataset.s);m._e=null});
function f(){var v=norm(q.value.trim()),n=0;ms.forEach(function(m){var hit=!v||m._s.indexOf(v)>-1;if(!hit&&qe.checked){if(m._e===null)m._e=norm(m.querySelector('pre').textContent);hit=m._e.indexOf(v)>-1}m.classList.toggle('hidden',!hit);if(hit)n++});
document.querySelectorAll('.mcat').forEach(function(c){c.classList.toggle('hidden',!c.querySelector('details.measure:not(.hidden)'))});qc.textContent=v?n+' de '+ms.length+' medidas':''}
q.addEventListener('input',f);qe.addEventListener('change',f);
/* item ativo no menu */
var items=[].slice.call(document.querySelectorAll('.br-menu > .menu-item'));
var secs=items.map(function(i){return document.querySelector(i.querySelector('a').getAttribute('href'))});
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){var k=secs.indexOf(e.target);items.forEach(function(it,j){it.classList.toggle('on',k===j)})}})},{rootMargin:'-90px 0px -70% 0px'});
secs.forEach(function(s){s&&io.observe(s)});
})();
