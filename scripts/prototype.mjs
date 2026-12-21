import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import path from 'node:path'
import {mkdir} from 'node:fs/promises'
const evidence=process.env.MARGIN_EVIDENCE
if(evidence) await mkdir(evidence,{recursive:true})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox']})
try {
  const page = await browser.newPage({viewport:{width:1250,height:1200},deviceScaleFactor:Number(process.env.MARGIN_TEST_DPR ?? 1)})
  page.on('pageerror',error=>console.error(error))
  for (const zoom of [1,1.35,1]) {
    await page.goto('http://127.0.0.1:5173/prototype.html?zoom='+zoom)
    await page.waitForSelector('body[data-ready]')
    const stats = await page.evaluate(()=>{
      const canvas = document.querySelector('canvas')
      const ctx = canvas.getContext('2d')
      const {data} = ctx.getImageData(0,0,canvas.width,canvas.height)
      const count={amber:0,green:0,black:0,amberRows:new Set(),errors:0}
      for(let i=0;i<data.length;i+=4) {
        const [r,g,b]=data.subarray(i,i+3)
        if(r===170&&g===101&&b===0) {count.amber++;count.amberRows.add(Math.floor(i/4/canvas.width))}
        if(r===34&&g===101&&b===68) count.green++
        if(r===0&&g===0&&b===0) count.black++
      }
      const cssWidth=Number.parseFloat(canvas.style.width)
      const cssHeight=Number.parseFloat(canvas.style.height)
      const nativePixels=Math.abs(cssWidth*devicePixelRatio-canvas.width)<0.01 &&
        Math.abs(cssHeight*devicePixelRatio-canvas.height)<0.01
      return {...count,nativePixels,amberRows:[...count.amberRows].sort((a,b)=>a-b)}
    })
    assert(stats.nativePixels,'Expected one canvas pixel per screen pixel on the sample PDF')
    assert(stats.amber>100 && stats.green>100 && stats.black>100)
    assert(stats.amberRows.some((row,i)=>i && row-stats.amberRows[i-1]>4))
    if(evidence) await page.locator('#page').screenshot({path:path.join(evidence,'prototype-'+String(zoom)+'.png')})
    console.log(zoom,stats.amber,stats.green,stats.black)
  }
} finally {await browser.close()}
