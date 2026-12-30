import {escapeHtml,toast} from './app.mjs';
import {t} from './i18n.mjs';
const templates=[
 {name:'Gece okuması',font:'noto',size:22,line:1.72,width:680,paper:'night',tracking:.01,wordSpace:.04,layout:'single'},
 {name:'Dil çalışması',font:'sans',size:24,line:1.95,width:670,paper:'sepia',tracking:.025,wordSpace:.1,layout:'single'},
];
const keys=['font','size','line','width','paper','tracking','wordSpace','layout'];
export function presetForm(settings){
 if(!settings.advanced)return '';
 return `<details class="type-presets"><summary>${escapeHtml(t('Okuma profilleri'))}</summary>
 <div class="org-tools"><select aria-label="${escapeHtml(t('Okuma profilleri'))}" class="type-preset-choice"></select><button type="button" class="action" data-preset="apply">${escapeHtml(t('Uygula'))}</button><button type="button" class="action" data-preset="remove">${escapeHtml(t('Sil'))}</button></div>
 <div class="org-tools"><input maxlength="60" class="type-preset-name" aria-label="${escapeHtml(t('Yeni profil adı'))}" placeholder="${escapeHtml(t('Yeni profil adı'))}"><button type="button" class="action" data-preset="save">${escapeHtml(t('Geçerli ayarları kaydet'))}</button></div></details>`;
}
export function bindPresets(root,getSettings,update){
 const el=root.querySelector('.type-presets');if(!el)return;
 const select=el.querySelector('select'),field=el.querySelector('input');
 function populate(id){
  const custom=getSettings().typePresets||[];
  select.replaceChildren();
  for(const [i,p] of templates.entries())select.add(new Option(t(p.name),'base-'+i));
  for(const p of custom)select.add(new Option(p.name,p.id));
  if(id)select.value=id;
  el.querySelector('[data-preset=remove]').disabled=select.value.startsWith('base-');
 }
 select.onchange=()=>{el.querySelector('[data-preset=remove]').disabled=select.value.startsWith('base-');};
 populate();
 el.onclick=e=>{
  const action=e.target.closest('[data-preset]')?.dataset.preset;if(!action)return;
  const settings=getSettings(),custom=settings.typePresets||[];
  if(action==='save'){
   const name=field.value.trim();if(!name){field.focus();return;}
   const index=custom.findIndex(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase());
   const profile={id:index>=0?custom[index].id:crypto.randomUUID(),name};
   for(const k of keys)profile[k]=settings[k]??0;
   const next=[...custom];if(index>=0)next[index]=profile;else next.push(profile);
   update({typePresets:next});field.value='';populate(profile.id);toast(t('Profil kaydedildi.'));return;
  }
  if(action==='remove'){update({typePresets:custom.filter(x=>x.id!==select.value)});populate();return;}
  const preset=select.value.startsWith('base-')?templates[Number(select.value.slice(5))]:custom.find(x=>x.id===select.value);
  if(!preset)return;
  update(Object.fromEntries(keys.map(k=>[k,preset[k]])));
 };
}
