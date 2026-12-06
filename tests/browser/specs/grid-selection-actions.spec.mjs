import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

const record = i => ({id:'r'+String(i).padStart(4,'0'),cells:{name:i%2?'Archive':'Source',amount:i}});
const definition = (extra={}) => ({protocol:'canopyx/2',type:'grid',id:'jobs',label:'Jobs',source:{kind:'inline'},rowHeight:28,
  pageSize:10,selection:'multiple',search:true,
  columns:[{id:'name',title:'Name',kind:'text',width:210,sortable:true},{id:'amount',title:'Amount',kind:'number',width:140,sortable:true}],
  rows:Array.from({length:120},(_,i)=>record(i)),...extra});
const reporting = extra => definition({reporting:{selectionControls:true},...extra});
const api="document.querySelector('[data-canopyx-host]').canopyx";
// Each action records what run received, with the signal and API reduced to checkable facts.
const actions=(options='')=>`window.runs=[];CanopyX.configure('jobs',{${options}selectionActions:[{label:'Pause',icon:'pause',run(event){
  runs.push({rows:event.rows,selection:event.selection,query:event.query,signal:event.signal instanceof AbortSignal,
    api:event.api===document.querySelector('[data-canopyx-host]').canopyx});}}]});`;
async function open(page,view,setup) {
  await page.route('http://canopyx.test/jobs',route=>route.fulfill({contentType:'text/html',body:viewPage(view)
    .replace('</head>','<script>'+setup+'</script></head>')}));
  await page.goto('http://canopyx.test/jobs');await page.waitForSelector('[data-cx-ready]');await nextFrames(page);
}
const pause = page => page.getByRole('button',{name:'Pause',exact:true});

test('selection actions show only with a selection and wait for a pending query',async({page})=>{
  await page.setViewportSize({width:900,height:500});
  await open(page,definition({source:{kind:'host'},rows:undefined}),`window.held=null;`+actions(`source:{async query(q){if(held)await held;
    return {protocol:'canopyx/2',type:'gridPage',view:q.view,revision:'v1',offset:q.offset,total:120,matched:120,
      items:Array.from({length:Math.min(q.limit,120-q.offset)},(_,i)=>({id:'h'+(q.offset+i),cells:{name:'Job',amount:q.offset+i}}))};}},`));
  await expect(pause(page)).toBeHidden();
  await page.evaluate(api+".setSelection(['h1'])");
  await expect(pause(page)).toBeEnabled();
  await page.evaluate(`(()=>{window.held=new Promise(resolve=>window.release=resolve);void ${api}.setQuery({search:'Job'});})()`);
  await expect(pause(page)).toBeDisabled();
  await page.evaluate('release()');
  await expect(pause(page)).toBeEnabled();
  await page.getByRole('button',{name:'Clear selection',exact:true}).click();
  await expect(pause(page)).toBeHidden();
});

// Compact row data: the same records as one inline chunk of [id, name, amount] tuples, decoded by the data part.
const compact = () => definition({rows:undefined,rowData:{version:1,columns:['name','amount'],count:120,ordered:true,
  chunks:[Array.from({length:120},(_,i)=>{const row=record(i);return [row.id,row.cells.name,row.cells.amount];})]}});

for (const [name,view] of [['inline rows',definition],['compact row data',compact]])
test('run receives the explicitly selected rows by key with their values, the selection, query, signal and grid: '+name,async({page})=>{
  await page.setViewportSize({width:900,height:500});await open(page,view(),actions());
  // r0110 is outside the loaded pages, so it comes from the inline rows.
  await page.evaluate(api+".setSelection(['r0003','r0110'])");
  await pause(page).click();await page.waitForFunction('runs.length===1');
  const run=await page.evaluate('runs[0]');
  expect(run.rows).toEqual([{key:'r0003',values:{name:'Archive',amount:3}},{key:'r0110',values:{name:'Source',amount:110}}]);
  expect(run.selection).toMatchObject({kind:'ids',ids:['r0003','r0110']});
  expect(run.query).toEqual(await page.evaluate(api+'.getQuery()'));
  expect(run).toMatchObject({signal:true,api:true});
});

test('a matching-records selection resolves to the matched inline rows minus exclusions, and to null over a host source',async({page})=>{
  await page.setViewportSize({width:900,height:500});await open(page,reporting(),actions());
  await page.evaluate(async()=>{const grid=document.querySelector('[data-canopyx-host]').canopyx;
    await grid.setQuery({search:'Archive',sort:[{column:'amount',direction:'desc'}]});
    grid.selectAllMatching();grid.setRowSelected('r0119',false);});
  await pause(page).click();await page.waitForFunction('runs.length===1');
  const run=await page.evaluate('runs[0]');
  expect(run.rows.map(row=>row.key)).toEqual(Array.from({length:59},(_,i)=>record(117-i*2).id));
  expect(run.rows[0]).toEqual({key:'r0117',values:{name:'Archive',amount:117}});
  expect(run.selection).toMatchObject({kind:'query',matched:60,excludedIds:['r0119']});

  await open(page,reporting({source:{kind:'host'},rows:undefined}),actions(`source:{query(q){return {protocol:'canopyx/2',type:'gridPage',
    view:q.view,revision:'v1',offset:q.offset,total:1000000,matched:1000000,
    items:Array.from({length:q.limit},(_,i)=>({id:'host-'+(q.offset+i),cells:{name:'Job',amount:q.offset+i}}))};}},`));
  await page.evaluate(api+'.selectAllMatching()');
  await pause(page).click();await page.waitForFunction('runs.length===1');
  expect(await page.evaluate('runs[0].rows')).toBeNull();
  expect(await page.evaluate('runs[0].selection')).toMatchObject({kind:'query',matched:1000000,excludedIds:[]});
});

test('an inline shared dataset resolves a selected record that is not loaded',async({page})=>{
  await page.setViewportSize({width:900,height:500});
  await open(page,definition({source:{kind:'inline',dataset:'jobs-data'},rows:undefined}),`CanopyX.defineDataset({id:'jobs-data',
    columns:[{id:'name',kind:'text'},{id:'amount',kind:'number'}],rows:${JSON.stringify(Array.from({length:120},(_,i)=>record(i)))}});`+actions());
  await page.evaluate(api+".setSelection(['r0110'])");
  await pause(page).click();await page.waitForFunction('runs.length===1');
  expect(await page.evaluate('runs[0].rows')).toEqual([{key:'r0110',values:{name:'Source',amount:110}}]);
});

test('an action whose query changes while compact rows decode never runs',async({page})=>{
  await page.setViewportSize({width:900,height:500});
  // Decoding pauses after the first chunk until the test releases it.
  await page.addInitScript(()=>{let release;const hold=new Promise(resolve=>{release=resolve;});window.releaseDecode=release;
    const decoded=()=>document.querySelector('[data-canopyx-host]')?.canopyx?.view.rows.length>=60;
    Object.defineProperty(globalThis,'scheduler',{configurable:true,value:{yield:()=>decoded()?hold:Promise.resolve()}});});
  const tuples=Array.from({length:120},(_,i)=>{const row=record(i);return [row.id,row.cells.name,row.cells.amount];});
  await open(page,definition({rows:undefined,rowData:{version:1,columns:['name','amount'],count:120,ordered:true,
    chunks:[tuples.slice(0,60),tuples.slice(60)]}}),actions());
  await page.evaluate(api+".setSelection(['r0003'])");
  await pause(page).click();
  await page.evaluate(`window.query=${api}.setQuery({search:'Archive'});0`);
  await page.evaluate(async()=>{window.releaseDecode();await window.query;});await nextFrames(page);
  expect(await page.evaluate('runs.length')).toBe(0);
});

test('the reporting Chart button follows Copy, before the selection actions and Clear selection',async({page})=>{
  await page.setViewportSize({width:900,height:500});
  await open(page,definition({reporting:{selectionControls:true,chartable:true}}),actions());
  await page.evaluate(api+".setSelection(['r0001'])");
  expect(await page.locator('.cx-selbar button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')||button.textContent.trim())))
    .toEqual(['Copy','Chart','Pause','Clear selection']);
});
