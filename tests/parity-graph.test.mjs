import assert from "node:assert/strict";
import test from "node:test";
import {expect} from "@playwright/test";
import {graphLayout} from "../dist/application/graph/index.js";
import { parseGraphViewport } from "../dist/workbench/graph/interactions/geometry.js";
import {withParityGraph} from "./helpers/parity-graph-browser.mjs";

test("viewport parsing accepts detached finite transforms with positive scales", () => {
  for (const scale of [0.1, 0.45, 1, 1.8, 2]) {
    const viewport = { x: -91.5, y: 280, scale };
    const parsed = parseGraphViewport(viewport);
    assert.deepEqual(parsed, viewport);
    assert.notEqual(parsed, viewport);
  }

  const invalid = [
    null,
    [],
    {},
    "viewport",
    { x: 0, y: 0, scale: 0 },
    { x: 0, y: 0, scale: -1 },
    { x: 0, y: 0, scale: Infinity },
    { x: Infinity, y: 0, scale: 1 },
    { x: 0, y: NaN, scale: 1 },
    { x: "0", y: 0, scale: 1 },
    Object.create({ x: 0, y: 0, scale: 1 }),
  ];
  for (const value of invalid) {
    assert.equal(parseGraphViewport(value), null);
  }
});

test("layered Grid placement is stable for routes, isolated nodes and cycles",()=>{
 const document={nodes:[{id:'a'},{id:'b'},{id:'isolated'},{id:'loop'}],connections:[{source:{nodeId:'a'},target:{nodeId:'b'}},{source:{nodeId:'loop'},target:{nodeId:'loop'}}]};
 assert.deepEqual([...graphLayout(document)],[['a',{x:120,y:140}],['b',{x:440,y:140}],['isolated',{x:120,y:320}],['loop',{x:120,y:500}]]);
 assert.deepEqual([...graphLayout({nodes:[{id:'a'},{id:'b'}],connections:[{source:{nodeId:'a'},target:{nodeId:'b'}},{source:{nodeId:'b'},target:{nodeId:'a'}}]})],[['a',{x:120,y:140}],['b',{x:440,y:140}]]);
});

test("execution feedback keeps compact block rows inline without introducing scroll controls",async()=>withParityGraph(async(page,errors)=>{
 await page.evaluate(()=>{
  graph.createBlock({kind:'node',id:'a'},'notes','note');graph.createBlock({kind:'node',id:'a'},'notes','note');
  window.beforeFeedback=JSON.stringify(model.snapshot.document);
 });
 const slots=page.locator('[data-graph-node][data-node-id="a"] .fg-block-slots');
 const measure=()=>slots.evaluate(element=>({height:element.clientHeight,scrollHeight:element.scrollHeight}));
 const before=await measure();
 await page.evaluate(()=>graph.setAnnotations([
  {target:{kind:'node',id:'a'},tone:'info',label:'Running'},
  ...model.snapshot.document.nodes[0].blocks.notes.map((block,index)=>({target:{kind:'block',id:block.id},tone:index?'success':'info',label:index?'Completed #2':'Running #3'}))
 ]));
 assert.deepEqual(await measure(),before);
 assert.ok(before.scrollHeight<=before.height,'two summary rows fit without a scrollbar');
 const rows=slots.locator('.fg-block-row');
 await expect(rows.first()).toHaveAttribute('title','Running #3');
 await expect(rows.first().locator('.fg-block-label')).toHaveAttribute('aria-description','Running #3');
 await expect(rows.last()).toHaveAttribute('title','Completed #2');
 await expect(page.locator('[data-node-id="a"] .fg-node-feedback-dot')).toBeVisible();
 await rows.first().hover();await rows.first().locator('.fg-block-label').focus();
 for(const arrow of await slots.locator('.fg-block-action').all())await expect(arrow).toBeHidden();
 const dots=await rows.evaluateAll(rows=>rows.map(row=>getComputedStyle(row,'::before').backgroundColor));
 assert.notEqual(dots[0],dots[1],'running and completed dots retain their state colors');
 assert.equal(await page.evaluate(()=>JSON.stringify(model.snapshot.document)===beforeFeedback),true);
 assert.deepEqual(errors,[]);
}));

test("compact graph preserves initial coordinates and restores a declared viewport without authoring edits",async()=>withParityGraph(async(page,errors)=>{
 const initial=await page.evaluate(()=>({snapshot:graph.snapshot,document:model.snapshot.document,history:model.canUndo}));
 assert.deepEqual(initial.snapshot.viewport,{x:0,y:0,scale:1});assert.deepEqual(initial.document,await page.evaluate(()=>source));assert.equal(initial.history,false);
 await expect(page.locator('[data-node-id="a"] .fg-node-identity')).toHaveText('a-public');
 assert.ok(Math.abs(await page.locator('[data-graph-node][data-node-id="a"]').evaluate(element=>element.getBoundingClientRect().width)-102.4)<.02);
 await page.evaluate(()=>{graph.setViewport({x:90,y:-50,scale:1.2});graph.resize();});
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.viewport),{x:90,y:-50,scale:1.2});assert.equal(await page.evaluate(()=>model.canUndo),false);
 assert.equal(await page.locator('#navigation [data-graph-action="fit-all"]').count(),1);
 await page.locator('#navigation [data-graph-action="fit-all"]').click();assert.notDeepEqual(await page.evaluate(()=>graph.snapshot.viewport),{x:90,y:-50,scale:1.2});
 assert.deepEqual(errors,[]);
}));

test("M toggles independent marks and Shift+M preserves the primary inspector selection",async()=>withParityGraph(async(page,errors)=>{
 await page.locator('[data-graph-node][data-node-id="b"]').click();
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['b']);
 await page.keyboard.press('m');assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),[]);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.selection.primary),{kind:'node',id:'b'});
 await page.keyboard.press('m');assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['b']);
 await page.keyboard.press('Shift+m');assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),[]);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.selection.primary),{kind:'node',id:'b'});
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document),await page.evaluate(()=>source));assert.equal(await page.evaluate(()=>model.canUndo),false);
 assert.deepEqual(errors,[]);
}));

test("an ordinary marked-node click selects one node while dragging retains and moves the marked group",async()=>withParityGraph(async(page,errors)=>{
 const a=page.locator('[data-graph-node][data-node-id="a"] [data-node-title]'),b=page.locator('[data-graph-node][data-node-id="b"] [data-node-title]');
 await a.click();await b.click({modifiers:['Control']});
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['a','b']);
 await a.click();
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['a']);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.selection.targets),[{kind:'node',id:'a'}]);
 await b.click({modifiers:['Control']});
 const box=await a.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+45,box.y+box.height/2+25,{steps:6});await page.mouse.up();
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['a','b']);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document.nodes.slice(0,2).map(node=>node.position)),[{x:62,y:44},{x:455,y:168}]);
 assert.equal(await page.evaluate(()=>model.undo()),true);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document),await page.evaluate(()=>source));
 assert.deepEqual(errors,[]);
}));

test("selecting a compact block summary retains its owning card outline",async()=>withParityGraph(async(page,errors)=>{
 await page.evaluate(()=>{model.transact('Add note',draft=>draft.createBlock({kind:'node',id:'c'},'notes','note'));graph.refresh();});
 await page.getByRole('button',{name:'Select block Note',exact:true}).click();
 await expect(page.locator('[data-graph-node][data-node-id="c"]')).toHaveClass(/is-selected/);
 assert.equal(await page.evaluate(()=>model.snapshot.selection.primary.kind),'block');
 assert.deepEqual(errors,[]);
}));

test("relocating navigation controls retains the instance viewport, marks and clipboard",async()=>withParityGraph(async(page,errors)=>{
 await page.locator('[data-graph-node][data-node-id="a"]').click();
 await page.evaluate(()=>{graph.copySelection();graph.setViewport({x:30,y:20,scale:1});window.retainedFit=document.querySelector('[data-graph-action="fit-all"]');graph.setToolbar();});
 assert.equal(await page.locator('#navigation [data-graph-action]').count(),0);
 assert.equal(await page.evaluate(()=>document.querySelector('#graph [data-graph-action="fit-all"]')===retainedFit),true);
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['a']);
 await page.locator('#graph [data-graph-action="fit-all"]').click();
 await page.locator('#graph [data-graph-action="back"]').click();
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.viewport),{x:30,y:20,scale:1});
 await page.evaluate(()=>{graph.setToolbar(document.querySelector('#navigation'));graph.pasteSelection();});
 assert.equal(await page.evaluate(()=>model.snapshot.document.nodes.length),4);
 assert.equal(await page.evaluate(()=>document.querySelector('#navigation [data-graph-action="fit-all"]')===retainedFit),true);
 assert.deepEqual(errors,[]);
}));

test("viewport notifications are detached and cover actual navigation without authored edits",async()=>withParityGraph(async(page,errors)=>{
 assert.deepEqual(await page.evaluate(()=>viewportEvents),[]);
 await page.evaluate(()=>{graph.setViewport({x:25,y:-40,scale:1.25});graph.setViewport({x:25,y:-40,scale:1.25});graph.refresh();});
 assert.deepEqual(await page.evaluate(()=>viewportEvents),[{x:25,y:-40,scale:1.25}]);
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.viewport),{x:25,y:-40,scale:1.25});
 const surface=await page.locator('[data-graph-surface]').boundingBox();const point={x:surface.x+surface.width-80,y:surface.y+surface.height-80};
 await page.mouse.move(point.x,point.y);await page.mouse.down({button:'middle'});await page.mouse.move(point.x+20,point.y-15);await page.mouse.up({button:'middle'});
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.viewport),{x:45,y:-55,scale:1.25});
 await page.mouse.wheel(0,-120);await expect.poll(()=>page.evaluate(()=>graph.snapshot.viewport.scale)).toBeGreaterThan(1.25);
 const beforeFit=await page.evaluate(()=>graph.snapshot.viewport);
 await page.locator('#navigation [data-graph-action="fit-all"]').click();await page.locator('#navigation [data-graph-action="back"]').click();
 assert.deepEqual(await page.evaluate(()=>graph.snapshot.viewport),beforeFit);
 assert.deepEqual(await page.evaluate(()=>viewportEvents.at(-1)),beforeFit);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document),await page.evaluate(()=>source));assert.equal(await page.evaluate(()=>model.canUndo),false);
 assert.deepEqual(errors,[]);
}));

test("catalog filters affect display while retaining the full schema for slot permissions",async()=>withParityGraph(async(page,errors)=>{
 await page.evaluate(()=>{model.select({targets:[{kind:'node',id:'a'}],primary:{kind:'node',id:'a'}});catalog.refresh(model.snapshot,{nodes:[],blocks:['note']});});
 assert.equal(await page.locator('[data-catalog-kind="node"]').count(),0);
 const block=page.locator('[data-catalog-kind="block"][data-catalog-type="note"]');await expect(block).toBeEnabled();
 await block.click();assert.equal(await page.evaluate(()=>model.snapshot.document.nodes[0].blocks.notes.length),1);
 await page.evaluate(()=>catalog.refresh(model.snapshot,{nodes:['task'],blocks:[]}));
 assert.equal(await page.locator('[data-catalog-kind="node"]').count(),1);assert.equal(await page.locator('[data-catalog-kind="block"]').count(),0);
 assert.deepEqual(errors,[]);
}));

test("copy and Delete use marked nodes independently of the primary node",async()=>withParityGraph(async(page,errors)=>{
 await page.locator('[data-graph-node][data-node-id="a"]').click();
 await page.locator('[data-graph-node][data-node-id="b"]').click({modifiers:['Control']});
 await page.keyboard.press('m');assert.deepEqual(await page.evaluate(()=>graph.snapshot.markedNodeIds),['a']);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.selection.primary),{kind:'node',id:'b'});
 await page.evaluate(()=>{graph.copySelection();graph.pasteSelection();});
 const copied=await page.evaluate(()=>model.snapshot.document.nodes.filter(node=>!source.nodes.some(original=>original.id===node.id)));
 assert.equal(copied.length,1);assert.equal(copied[0].label,'A');
 await page.evaluate(()=>{model.undo();graph.refresh();});
 await page.locator('[data-graph-node][data-node-id="a"]').click();
 await page.locator('[data-graph-node][data-node-id="b"]').click({modifiers:['Control']});await page.keyboard.press('m');
 await page.keyboard.press('Delete');
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document.nodes.map(node=>node.id)),['b','c']);
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document.connections),[]);assert.deepEqual(errors,[]);
}));

test("Grid layout is one undoable edit and recent additions clear within the owned storage scope",async()=>withParityGraph(async(page,errors)=>{
 await page.evaluate(()=>graph.layoutGraph());
 assert.deepEqual(await page.evaluate(()=>model.snapshot.document.nodes.map(node=>node.position)),[{x:120,y:140},{x:440,y:140},{x:120,y:320}]);
 assert.equal(await page.evaluate(()=>model.undo()),true);assert.deepEqual(await page.evaluate(()=>model.snapshot.document),await page.evaluate(()=>source));
 await page.evaluate(()=>{graph.refresh();graph.createNode('task');});
 assert.deepEqual(await page.evaluate(()=>JSON.parse(storageData.get('flowgraph.graph.v1:parity')).nodes),['task']);
 await page.evaluate(()=>graph.clearRecentAdditions());assert.deepEqual(await page.evaluate(()=>JSON.parse(storageData.get('flowgraph.graph.v1:parity'))),{nodes:[],blocks:[]});
 assert.deepEqual(errors,[]);
}));
