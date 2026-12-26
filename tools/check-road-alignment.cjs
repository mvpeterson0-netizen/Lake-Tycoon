// Browser check (needs playwright + 'npm run preview' on :4173): roads must stay on their terrain at iPhone pixel ratio.
const { chromium, devices } = require('playwright');
const OUT=process.argv[2]||'/tmp/shots/';
(async()=>{
const b=await chromium.launch();
const ctx=await b.newContext({...devices['iPhone 13']}); // real iPhone DPR = 3
const p=await ctx.newPage();
const errs=[];p.on('pageerror',e=>errs.push(String(e)));
await p.goto('http://localhost:4173/#site=41.7211,-94.0523');await p.reload();
await p.waitForFunction(()=>window.__lake,null,{timeout:90000});await p.waitForTimeout(1000);
// error between where the road is drawn (device px) and where its terrain location is (device px)
const probe=async()=>p.evaluate(()=>{
  window.__PROBE={done:false}; window.__redraw&&window.__redraw();
  return null;});
const measure=async(label)=>{
  const r=await p.evaluate(()=>{
    window.__PROBE={done:false};
    window.__site.redraw();
    const pr=window.__PROBE.last; if(!pr) return null;
    const {dem,view}=window.__site; const dpr=window.devicePixelRatio;
    const EARTH_C=40075016.686, mpc=dem.cell/(EARTH_C*Math.cos(dem.lat*Math.PI/180));
    const cx=(pr.mx-dem.mercX0)/mpc, cy=(pr.my-dem.mercY0)/mpc;       // cell coords of the road vertex
    const box=document.getElementById('view').getBoundingClientRect();
    const ex=(box.width/2+(cx-view.x)*view.s)*dpr, ey=(box.height/2+(cy-view.y)*view.s)*dpr; // where terrain puts that cell
    return {dpr, drawn:[Math.round(pr.dx),Math.round(pr.dy)], expected:[Math.round(ex),Math.round(ey)], err:Math.round(Math.hypot(pr.dx-ex,pr.dy-ey))};
  });
  console.log(label,JSON.stringify(r));return r;
};
await measure('start');
const box=await p.locator('#view').boundingBox();
// pan
await p.mouse.move(box.x+200,box.y+200);await p.mouse.down();await p.mouse.move(box.x+120,box.y+260,{steps:8});await p.mouse.up();await p.waitForTimeout(300);
await measure('after pan');
await p.click('#zin');await p.waitForTimeout(200);await measure('after zoom in');
await p.click('#zout');await p.click('#zout');await p.click('#zout');await p.waitForTimeout(500);await p.waitForFunction(()=>document.getElementById('loading').style.display==='none',null,{timeout:120000});await p.waitForTimeout(800);await measure('after zoom out + terrain growth (survey '+await p.evaluate(()=>window.__site.dem.size)+' m)');
await p.screenshot({path:OUT+'road-test.png'});
console.log(errs);
await b.close();})();
