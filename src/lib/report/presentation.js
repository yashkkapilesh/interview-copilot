// Script-free report navigation. This module also runs in the browser.
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain = value => value.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
const CSS = `.report-index{position:sticky;top:0;z-index:20;background:var(--sheet,var(--paper,var(--ground,#fff)));color:var(--ink,#18251e);border-bottom:1px solid var(--rule,#dce2da);padding:12px max(5vw,16px);font:400 14px/1.45 var(--sans,system-ui,sans-serif)}h2[id]{scroll-margin-top:110px}.report-index summary{cursor:pointer;font-size:13px;min-height:36px;align-items:center}.report-index-links{display:flex;gap:8px 24px;flex-wrap:wrap;padding:5px 0}.report-index-links a{text-decoration:none;border-bottom:1px solid transparent;padding:7px 0;min-height:34px}.report-index-links a:hover{border-color:currentColor}.report-index a:focus-visible,.report-skip:focus-visible{outline:2px solid currentColor;outline-offset:4px}.report-skip{position:fixed;top:-100px;left:16px;z-index:100;background:white;color:#15261c;padding:14px 18px}.report-skip:focus{top:12px}@media(min-width:800px){.report-index summary{display:none}.report-index:not([open]) .report-index-links{display:flex}}@media(max-width:799px){.report-index-links{max-height:190px;overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:4px 20px}.report-index summary{display:flex}.report-index a{overflow-wrap:anywhere}}@media print{.report-index,.report-skip{display:none!important}thead{display:table-header-group}tr,figure{break-inside:avoid}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto!important}}`;
export function enhanceHtml(markup) {
 if(markup.includes('class="report-index"'))return markup;
 const used=new Set([...markup.matchAll(/\bid=["']([^"']+)/g)].map(m=>m[1])),links=[];
 markup=markup.replace(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/gi,(_all,attrs,content)=>{
  const existing=attrs.match(/\bid=["']([^"']+)/);let anchor=existing?.[1];
  if(!anchor){let n=links.length+1;anchor=`report-section-${n}`;while(used.has(anchor))anchor=`report-section-${++n}`;used.add(anchor);attrs+=` id="${anchor}"`;}
  const label=plain(content);if(label)links.push([anchor,label]);
  return `<h2${attrs}>${content}</h2>`;
 });
 if(!links.length)return markup;
 const nav=`<a class="report-skip" href="#${escape(links[0][0])}">Skip to results</a><details class="report-index" open><summary>On this page</summary><nav class="report-index-links" aria-label="Report sections">${links.map(([id,label])=>`<a href="#${escape(id)}">${escape(label)}</a>`).join('')}</nav></details>`;
 return markup.replace(/(<body\b[^>]*>)/i,(_all,body)=>body+nav).replace('</head>',`<style>${CSS}</style></head>`).replace(/<th(?!ead)\b([^>]*)>/g,(_all,attrs)=>`<th${attrs}${attrs.includes('scope=')?'':' scope="col"'}>`);
}
