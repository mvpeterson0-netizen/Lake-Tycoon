const { chromium, devices } = require('playwright');
(async()=>{
const b=await chromium.launch();
const ctx=await b.newContext({...devices['iPhone 13']});
const p=await ctx.newPage();
await p.goto('http://localhost:4173/#site=41.7211,-94.0523');await p.reload();
await p.waitForFunction(()=>window.__lake,null,{timeout:90000});await p.waitForTimeout(800);
const cdp=await ctx.newCDPSession(p);
const box=await p.locator('#view').boundingBox();
const cx=box.x+box.width/2, cy=box.y+box.height/2;
const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],i)=>({x,y,id:i}))});
const s0=await p.evaluate(()=>window.__site.view.s);
await touch('touchStart',[[cx-120,cy],[cx+120,cy]]);
for(let i=1;i<=10;i++) await touch('touchMove',[[cx-120+i*8,cy+i*2],[cx+120-i*8,cy+i*2]]);
await touch('touchEnd',[]);
await p.waitForTimeout(400);
const s1=await p.evaluate(()=>window.__site.view.s);
const r=await p.evaluate(()=>{
 window.__PROBE={done:false}; window.__site.redraw(); const pr=window.__PROBE.last; const {dem,view}=window.__site; const dpr=devicePixelRatio;
 const mpc=dem.cell/(40075016.686*Math.cos(dem.lat*Math.PI/180)); const bx=document.getElementById('view').getBoundingClientRect();
 const ex=(bx.width/2+((pr.mx-dem.mercX0)/mpc-view.x)*view.s)*dpr, ey=(bx.height/2+((pr.my-dem.mercY0)/mpc-view.y)*view.s)*dpr;
 return Math.round(Math.hypot(pr.dx-ex,pr.dy-ey));});
console.log('pinch scale',s0.toFixed(3),'->',s1.toFixed(3),' road error px:',r);
await b.close();})();
