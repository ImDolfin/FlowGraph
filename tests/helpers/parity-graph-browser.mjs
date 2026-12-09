import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "@playwright/test";

const root=fileURLToPath(new URL("../../",import.meta.url));
const html=`<!doctype html><html><head><style>body{margin:0}#graph{width:1200px;height:800px}#navigation{width:300px}</style></head><body><div id="navigation"></div><div id="graph"></div><div id="catalog"></div><script type="module">
import {DocumentModel} from '/dist/model/editing/document-model.js';
import {GraphController} from '/dist/workbench/graph/interaction-controller.js';
import {GraphCatalog} from '/dist/workbench/graph/catalog.js';
const ports=[{id:'in',label:'Input',direction:'input',connectionTypes:['route']},{id:'out',label:'Next',direction:'output',connectionTypes:['route']}];
const schema={kind:'schema',formatVersion:'1.0',id:'parity',fields:[],nodes:[{type:'task',label:'Task',fields:[],rules:{ports,blockSlots:[{id:'notes',label:'Notes',allowedTypes:['note']}]},appearance:{identity:['values','publicId']}}],blocks:[{type:'note',label:'Note',fields:[]}],connections:[{type:'route',label:'Route',fields:[],blockSlots:[]}],panels:[],operations:[]};
const node=(id,x,y)=>({id,type:'task',label:id.toUpperCase(),position:{x,y},values:{publicId:id+'-public'},blocks:{}});
window.source={kind:'document',formatVersion:'1.0',id:'draft',schemaId:'parity',values:{},nodes:[node('a',17,19),node('b',410,143),node('c',90,400)],connections:[{id:'ab',type:'route',source:{nodeId:'a',portId:'out'},target:{nodeId:'b',portId:'in'},values:{},blocks:{}}]};
window.model=new DocumentModel(schema,source);
window.storageData=new Map();const storage={getItem:key=>storageData.get(key)??null,setItem:(key,value)=>storageData.set(key,value)};
window.viewportEvents=[];
window.graph=new GraphController(document.querySelector('#graph'),model,{getPreferences:()=>({snapNodesToGrid:false,graphGridSize:28,reduceMotion:true}),onChange:()=>{},onViewportChange:viewport=>{viewportEvents.push({...viewport});viewport.x=999;},storage,storageKey:'parity',toolbar:document.querySelector('#navigation')});
window.catalog=new GraphCatalog(document.querySelector('#catalog'),{createNode:type=>graph.createNode(type),createBlock:(owner,slot,type)=>graph.createBlock(owner,slot,type)});
catalog.refresh(model.snapshot);graph.resize();window.ready=true;
</script></body></html>`;

/** Runs a graph-controller scenario with neutral data and no application/bootstrap dependency. */
export async function withParityGraph(verify){
 const server=createServer(async(request,response)=>{
  try{
   const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
   if(pathname==='/'){response.writeHead(200,{'Content-Type':'text/html'}).end(html);return;}
   const filename=path.resolve(root,'.'+pathname);
   if(!filename.startsWith(path.resolve(root)+path.sep)){response.writeHead(403).end();return;}
   const body=await readFile(filename);response.writeHead(200,{'Content-Type':'text/javascript'}).end(body);
  }catch{response.writeHead(404).end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForFunction(()=>window.ready===true);
  await verify(page,errors);
 }finally{
  await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
}
