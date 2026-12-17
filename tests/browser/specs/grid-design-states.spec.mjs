import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import {viewPage,settleOverlayMotion} from './support.mjs';
const definition={protocol:'canopyx/2',type:'grid',id:'states',label:'Services',noun:'services',emptyReason:'The inventory has not been connected.',pageSize:10,selection:'multiple',search:true,statusBar:true,source:{kind:'inline'},columns:[
 {id:'name',title:'Service',kind:'text',width:240,sortable:true,presenter:{kind:'identifier',mono:true},section:'Identity'},
 {id:'state',title:'State',kind:'text',width:140,presenter:{kind:'state',tones:{Healthy:'success',Failed:'danger'}},section:'Health'},
 {id:'amount',title:'Amount',kind:'number',width:140,aggregatable:true,section:'Health'},
 {id:'note',title:'Note',kind:'text',width:240,hidden:true,section:'Details'}
],rows:Array.from({length:40},(_,i)=>({id:'r'+i,cells:{name:{value:'Service '+i,secondary:'Inventory record'},state:i%3?'Healthy':'Failed',amount:i,note:'Complete record '+i}}))};
async function open(page,patch={},options=''){
 let html=viewPage({...definition,...patch});if(options)html=html.replace('</head>','<script>CanopyX.configure("states",'+options+');</script></head>');
 html=html.replace('<body class="cx-page">','<body class="cx-page"><main><h1>Services</h1>').replace('</body>','</main></body>');
 await page.route('http://canopyx.test/states',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto('http://canopyx.test/states');
}
const api=(page,run)=>page.locator('[data-canopyx-host]').evaluate((host,source)=>eval(source)(host.canopyx),run.toString());
async function capture(page,name){if(process.env.CANOPYX_EVIDENCE)await page.screenshot({path:path.join(process.env.CANOPYX_EVIDENCE,name+'.png')});}
test('empty inventory and no matches have distinct reasons and a working clear action',async({page})=>{
 await open(page,{rows:[]});await api(page,api=>api.ready);await expect(page.getByRole('heading',{name:'No services',exact:true})).toBeVisible();await expect(page.getByText(definition.emptyReason,{exact:true})).toBeVisible();await capture(page,'state-empty-light');
 await open(page);await api(page,api=>api.ready);await api(page,api=>api.setQuery({search:'unavailable-name',filters:[{column:'amount',operator:'gt',values:[99]}]}));
 await expect(page.getByRole('heading',{name:'No matching services',exact:true})).toBeVisible();await expect(page.locator('.cx-state p')).toContainText('unavailable-name');await expect(page.locator('.cx-state p')).toContainText('1');await capture(page,'state-no-matches-light');
 await page.locator('.cx-state').getByRole('button',{name:'Clear all',exact:true}).click();await expect(page.locator('.cx-state')).toHaveCount(0);await expect(page.locator('.cx-row[data-cx-id]')).not.toHaveCount(0);
});
test('the no-matches reason names the search, the filters or both, and only the empty state offers to clear them',async({page})=>{
 await open(page);await api(page,api=>api.ready);const state=page.locator('.cx-state'),reason=state.locator('p'),summaryClear=page.locator('.cx-grid-query-summary [data-cx-condition="clear"]');
 await api(page,api=>api.setQuery({search:'unavailable-name'}));
 await expect(reason).toHaveText('No services match “unavailable-name”.');await expect(state.getByRole('button')).toHaveText('Clear search');
 await expect(page.locator('.cx-grid-query-summary [data-cx-condition="search"]')).toBeVisible();await expect(summaryClear).toBeHidden();
 await api(page,api=>api.setQuery({search:'unavailable-name',filters:[{column:'amount',operator:'gt',values:[99]},{column:'state',operator:'eq',values:['Healthy']}]}));
 await expect(reason).toHaveText('No services match “unavailable-name” with 2 filters.');await expect(state.getByRole('button')).toHaveText('Clear all');await expect(summaryClear).toBeHidden();
 await api(page,api=>api.setQuery({search:'',filters:[{column:'amount',operator:'gt',values:[99]}]}));
 await expect(reason).toHaveText('No services match the 1 active filter.');await expect(state.getByRole('button')).toHaveText('Clear all');await expect(summaryClear).toBeHidden();
 // With rows on screen the summary offers Clear all again.
 await api(page,api=>api.setQuery({search:'',filters:[{column:'amount',operator:'lt',values:[5]}]}));
 await expect(state).toHaveCount(0);await expect(summaryClear).toBeVisible();
 // Removing a chip that leaves no rows moves focus to a visible chip, never to the hidden link.
 await api(page,api=>api.setQuery({search:'unavailable-name',filters:[{column:'amount',operator:'lt',values:[5]}]}));await expect(summaryClear).toBeHidden();
 await page.locator('.cx-grid-query-summary [data-cx-condition="filter-0"]').focus();await page.keyboard.press('Enter');
 await expect(reason).toHaveText('No services match “unavailable-name”.');await expect(page.locator('.cx-grid-query-summary [data-cx-condition="search"]')).toBeFocused();
 await state.getByRole('button',{name:'Clear search',exact:true}).click();await expect(state).toHaveCount(0);await expect(page.locator('.cx-row[data-cx-id]')).not.toHaveCount(0);
});
test('a focused summary Clear all hidden by a no-match result hands focus to a visible chip',async({page})=>{
 await open(page);await api(page,api=>api.ready);const summaryClear=page.locator('.cx-grid-query-summary [data-cx-condition="clear"]');
 await api(page,api=>api.setQuery({filters:[{column:'amount',operator:'lt',values:[5]}]}));await expect(summaryClear).toBeVisible();await summaryClear.focus();
 await api(page,api=>api.setQuery({filters:[{column:'amount',operator:'gt',values:[99]}]}));
 await expect(page.locator('.cx-state')).toBeVisible();await expect(summaryClear).toBeHidden();await expect(page.locator('.cx-grid-query-summary [data-cx-condition="filter-0"]')).toBeFocused();
});
test('a failed query after a no-match result gives the summary its Clear all back',async({page})=>{
 const options='{source:{query(query){if(window.__fail)return Promise.reject(new Error("Connection interrupted"));const matched=query.search?0:40;return {protocol:"canopyx/2",type:"gridPage",view:"states",offset:query.offset,total:40,matched,revision:"one",items:Array.from({length:Math.max(0,Math.min(query.limit,matched-query.offset))},(_,i)=>({id:"r"+(i+query.offset),cells:{name:"Service "+(i+query.offset),state:"Healthy",amount:i+query.offset}}))};}}}';
 await open(page,{source:{kind:'host'},rows:undefined},options);await api(page,api=>api.ready);const summaryClear=page.locator('.cx-grid-query-summary [data-cx-condition="clear"]');
 await api(page,api=>api.setQuery({search:'unavailable-name'}));await expect(page.locator('.cx-state')).toBeVisible();await expect(summaryClear).toBeHidden();
 await page.evaluate(()=>{window.__fail=true;return document.querySelector('[data-canopyx-host]').canopyx.setQuery({search:'other-name'}).catch(()=>{});});
 await expect(page.getByRole('alert')).toContainText('Connection interrupted');
 // The failure replaces the no-match state in the body; the summary keeps its Clear all.
 await expect(page.locator('.cx-state:not(.cx-state-failed)')).toHaveCount(0);await expect(page.locator('.cx-state-failed')).toBeVisible();await expect(summaryClear).toBeVisible();
});
test('a document that still carries the deprecated no-matches reason mounts and shows the plain reason',async({page})=>{
 await open(page,{labels:{gridNoMatchesReason:'Legacy reason: {search}, {count}.'}});await api(page,api=>api.ready);
 await api(page,api=>api.setQuery({search:'unavailable-name'}));await expect(page.locator('.cx-state p')).toHaveText('No services match “unavailable-name”.');
});
test('initial skeletons wait 150ms, reduced motion is static, and failure keeps accepted rows',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});const time=new Date('2026-10-05T12:00:00Z');await page.clock.install({time});
 // The clock advances during protocol round trips. Pause ahead while the page is empty, before starting any view timers.
 await page.clock.pauseAt(new Date(time.getTime()+60000));
 const options='{source:{query(query){return new Promise((resolve,reject)=>{window.__reply=()=>resolve({protocol:"canopyx/2",type:"gridPage",view:"states",offset:query.offset,total:40,matched:40,revision:"one",items:Array.from({length:Math.min(query.limit,40-query.offset)},(_,i)=>({id:"r"+(i+query.offset),cells:{name:"Service "+(i+query.offset),state:"Healthy",amount:i+query.offset}}))});window.__fail=()=>reject(new Error("Connection interrupted"));});}}}';
 await open(page,{source:{kind:'host'},rows:undefined,presentation:'paged',pageLength:10},options);
 const bar=page.locator('.cx-skel i').first(),height=()=>page.locator('[data-canopyx-host]').evaluate(host=>host.getBoundingClientRect().height);
 await page.clock.runFor(50);const reserved=await height();await expect(bar).toBeHidden();await page.clock.runFor(99);await expect(bar).toBeHidden();await page.clock.runFor(2);
 await expect(bar).toBeVisible();expect(await height()).toBe(reserved);expect(reserved).toBeLessThan(320);
 await expect(page.locator('.cx-initial-skeleton .cx-skel')).toHaveCount(3);expect(await page.locator('.cx-skel i').first().evaluate(bar=>getComputedStyle(bar).animationName)).toBe('none');await capture(page,'state-loading-light');
 await page.evaluate(()=>window.__reply());await api(page,api=>api.ready);await page.clock.runFor(50);await expect(page.locator('.cx-initial-skeleton')).toHaveCount(0);
 await page.evaluate(()=>{document.querySelector('[data-canopyx-host]').canopyx.setQuery({search:'retry'}).catch(()=>{});});await page.evaluate(()=>window.__fail());await page.clock.runFor(50);
 await expect(page.getByRole('alert')).toContainText('Connection interrupted');await expect(page.locator('.cx-row[data-cx-id]')).not.toHaveCount(0);await capture(page,'state-error-light');
 await page.getByRole('button',{name:'Retry',exact:true}).click();await page.evaluate(()=>window.__reply());await page.clock.runFor(50);await expect(page.getByRole('alert')).toHaveCount(0);
});
test('paged footer offers inline All and selected aggregates describe full records',async({page})=>{
 await open(page,{presentation:'paged',pageLength:10});await api(page,api=>api.ready);
 const choice=page.getByRole('combobox',{name:'Rows per page',exact:true});await expect(choice.locator('option')).toHaveText(['10','25','50','100','All']);
 await choice.selectOption('all');await expect.poll(()=>api(page,api=>api.getPaging().pageLength)).toBe(40);expect(await api(page,api=>api.getState().paging.allRows)).toBe(true);
 await api(page,api=>api.setSelection(['r2','r7']));await expect(page.locator('.cx-grid-status .agg')).toHaveText('Amount: 9');await expect(page.locator('.cx-grid-status .agg span')).toHaveAttribute('title',/Average: 4.5/);await capture(page,'paging-status-light');
 await api(page,api=>api.clearSelection());await expect(page.locator('.cx-grid-status .agg')).toBeEmpty();
});
for(const theme of ['light','dark'])test('record drawer uses all presenters, navigation, focus return and '+theme+' contrast',async({page})=>{
 await open(page);await api(page,api=>api.ready);await page.locator('[data-canopyx-host]').evaluate((host,theme)=>host.setAttribute('data-cx-theme',theme),theme);
 const row=page.locator('.cx-row[data-cx-id="r0"]');await row.focus();await row.press('Enter');const drawer=page.locator('.cx-drawer');await expect(drawer).toBeVisible();await expect(drawer.getByRole('button',{name:'Close',exact:true})).toBeVisible();await expect(drawer.getByText('Complete record 0')).toBeVisible();await expect(drawer.locator('.p-state')).toHaveText('Failed');
 await page.keyboard.press('ArrowDown');await expect(drawer.getByRole('heading',{name:'Service 1',exact:true})).toBeVisible();await settleOverlayMotion(drawer);expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);await capture(page,'drawer-'+theme);
 await api(page,api=>api.openDetails('r0'));await expect(drawer).toHaveCount(1);await expect(drawer.getByRole('heading',{name:'Service 0',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(drawer).toHaveCount(0);await expect(row).toBeFocused();
});
test('closing a drawer during a held adjacent-record load does not reopen it on completion',async({page})=>{
 const options='{source:{query(query){const reply={protocol:"canopyx/2",type:"gridPage",view:"states",offset:query.offset,total:40,matched:40,revision:"one",items:Array.from({length:Math.min(query.limit,40-query.offset)},(_,i)=>({id:"r"+(i+query.offset),cells:{name:"Service "+(i+query.offset),state:"Healthy",amount:i+query.offset}}))};if(query.offset===10)return new Promise(resolve=>window.__nextRecord=()=>resolve(reply));return reply;}}}';
 await open(page,{source:{kind:'host'},rows:undefined},options);await api(page,api=>api.ready);
 const row=page.locator('.cx-row[data-cx-id="r9"]');await row.focus();await row.press('Enter');await expect(page.locator('.cx-drawer')).toBeVisible();
 await page.keyboard.press('ArrowDown');await expect.poll(()=>page.evaluate(()=>typeof window.__nextRecord)).toBe('function');
 await page.keyboard.press('Escape');await expect(page.locator('.cx-drawer')).toHaveCount(0);await page.evaluate(()=>window.__nextRecord());
 await expect(page.locator('.cx-row[data-cx-id="r10"]')).toBeVisible();await expect(page.locator('.cx-drawer')).toHaveCount(0);
});

test('phone hidden fields open a full-screen drawer and overflow remains usable',async({page})=>{
 await page.setViewportSize({width:390,height:844});await open(page,{columns:[...definition.columns,{id:'region',title:'Region',kind:'text',priority:'optional'},{id:'source',title:'Source',kind:'text',priority:'optional'}],rows:definition.rows.map(row=>({...row,cells:{...row.cells,region:'North',source:'Snapshot'}}))});await api(page,api=>api.ready);const row=page.locator('.cx-row[data-cx-id="r0"]');
 await expect(row.locator('.cx-hidden-fields')).toBeVisible();
 const shown=await page.locator('.cx-hcell[data-cx-column]').evaluateAll(cells=>cells.map(cell=>cell.getAttribute('data-cx-column')));
 const hidden=definition.columns.filter(column=>!shown.includes(column.id)).map(column=>column.id);
 expect(hidden).toContain('note');await expect(row.locator('.cx-phone-field')).toHaveCount(2);await expect(row.locator('.cx-hidden-fields')).toHaveText('+2 columns');
 await row.locator('.p-mono').click();const drawer=page.locator('.cx-drawer');await expect(drawer).toBeVisible();expect(await drawer.evaluate(element=>Math.round(element.getBoundingClientRect().width))).toBe(390);await capture(page,'drawer-phone-light');await page.keyboard.press('Escape');await expect(drawer).toHaveCount(0);
 await row.locator('.cx-hidden-fields').click();await expect(drawer).toBeVisible();
 for(const id of hidden){await expect(drawer.locator('dd[data-cx-field="'+id+'"]').locator('xpath=preceding-sibling::dt[1]')).toHaveText(definition.columns.find(column=>column.id===id).title);}
 await expect(drawer.getByText('Complete record 0',{exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(drawer).toHaveCount(0);
 await page.getByRole('button',{name:'More',exact:true}).click();await expect(page.locator('.cx-grid-overflow > .cx-grid-panel')).toBeVisible();await capture(page,'phone-toolbar-overflow-light');
});
test('URL-backed inline grids reserve the skeleton height before the first response',async({page})=>{
 const time=new Date('2026-10-05T12:00:00Z');await page.clock.install({time});
 await page.clock.pauseAt(new Date(time.getTime()+60000));
 let release;const pending=new Promise(resolve=>{release=resolve;});
 await page.route('http://canopyx.test/data.json',async route=>{await pending;await route.fulfill({json:[]});});
 try{
  await open(page,{source:{kind:'inline',url:'data.json'},rows:[],presentation:'paged',pageLength:10});
  const height=()=>page.locator('[data-canopyx-host]').evaluate(host=>host.getBoundingClientRect().height);
  await page.clock.runFor(50);const reserved=await height();
  await page.clock.runFor(110);await expect(page.locator('.cx-skel i').first()).toBeVisible();
  expect(await height()).toBe(reserved);expect(reserved).toBeLessThan(320);
 }finally{release();}
});
