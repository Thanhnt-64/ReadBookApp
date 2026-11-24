import { openPdf, drawPage, makeTextLayer, pdfAnchor, showInk } from './pdf'
import type { Anchor, Thread } from './types'
const pdf = await openPdf(new Uint8Array(await (await fetch('/fixtures/reading.pdf')).arrayBuffer())).promise
const page = await pdf.getPage(1)
const root = document.querySelector<HTMLElement>('#page')!
const canvas = root.querySelector('canvas')!
const layer = root.querySelector<HTMLElement>('.textLayer')!
const zoom = Number(new URL(location.href).searchParams.get('zoom') || 1)
const draw = drawPage(page,canvas,zoom)
Object.assign(root.style,{width:draw.viewport.width+'px',height:draw.viewport.height+'px'})
await Promise.all([draw.task.promise, makeTextLayer(page,layer,draw.viewport).render()])
const spans = [...layer.querySelectorAll('span[role="presentation"]')]
const first = spans.find(s=>s.textContent?.startsWith('The first'))!.firstChild!
const second = spans.find(s=>s.textContent?.startsWith('the line'))!.firstChild!
const split = 'the line. '.length
const make = (node:Node,start:number,last:Node,end:number,color:0|1) => {
  const range = document.createRange()
  range.setStart(node,start)
  range.setEnd(last,end)
  return {...pdfAnchor(range,root,page,zoom),color}
}
const key='pdf-prototype-anchors'
const saved = localStorage.getItem(key)
const anchors:Anchor[] = saved ? JSON.parse(saved) : [
  make(first,0,second,split-1,0),
  make(second,split,second,split+'The next sentence starts here.'.length,1)
]
localStorage.setItem(key,JSON.stringify(anchors))
const threads:Thread[] = anchors.map((anchor,index)=>({anchor,id:String(index),anchorId:String(index),messages:[]}))
showInk(canvas,draw,threads)
document.body.dataset.ready = 'true'
