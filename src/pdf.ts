import { getDocument, GlobalWorkerOptions, TextLayer, type PDFPageProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'pdfjs-dist/web/pdf_viewer.css'
import { tint } from './ink.js'
import type { Anchor, Rect, Thread } from './types'

GlobalWorkerOptions.workerSrc = worker
export const openPdf = (data: Uint8Array) => getDocument({
  data, isEvalSupported: false,
  standardFontDataUrl: new URL('./pdf/fonts/', document.baseURI).href,
  cMapUrl: new URL('./pdf/cmaps/', document.baseURI).href,
  cMapPacked: true
})

export function drawPage(page: PDFPageProxy, canvas: HTMLCanvasElement, zoom: number, density = window.devicePixelRatio || 1) {
  const viewport = page.getViewport({scale: zoom})
  const maxPixels = 12_000_000
  const maxSide = 8192
  const ratio = Math.min(density, Math.sqrt(maxPixels / viewport.width / viewport.height),
    maxSide / Math.max(viewport.width, viewport.height))
  canvas.width = Math.max(1, Math.ceil(viewport.width * ratio))
  canvas.height = Math.max(1, Math.ceil(viewport.height * ratio))
  // Match the canvas display size to its backing pixels. Fractional zooms
  // otherwise scale the bitmap a second time when the browser paints it.
  canvas.style.width = canvas.width / ratio + 'px'
  canvas.style.height = canvas.height / ratio + 'px'
  const context = canvas.getContext('2d', {willReadFrequently: true})!
  const task = page.render({canvasContext: context, viewport, transform: [ratio,0,0,ratio,0,0]})
  return { viewport, ratio, context, task }
}

export function makeTextLayer(page: PDFPageProxy, container: HTMLElement, viewport: ReturnType<PDFPageProxy['getViewport']>) {
  container.style.setProperty('--scale-factor', String(viewport.scale))
  const layer = new TextLayer({textContentSource: page.streamTextContent(), container, viewport})
  return layer
}

export function toPdfRect(rect: DOMRect, parent: DOMRect, viewport: ReturnType<PDFPageProxy['getViewport']>): Rect {
  const corners = [viewport.convertToPdfPoint(rect.left-parent.left, rect.top-parent.top),
    viewport.convertToPdfPoint(rect.right-parent.left, rect.bottom-parent.top)]
  return [Math.min(corners[0][0], corners[1][0]), Math.min(corners[0][1], corners[1][1]),
    Math.max(corners[0][0], corners[1][0]), Math.max(corners[0][1], corners[1][1])]
}

export function showInk(draw: ReturnType<typeof drawPage>, threads: Thread[], original?:ImageData) {
  const overlay = threads.flatMap(thread => (thread.anchor.rects ?? []).map(rect => {
    const [x1,y1,x2,y2] = draw.viewport.convertToViewportRectangle(rect)
    const bounds: Rect = [Math.min(x1,x2),Math.min(y1,y2),Math.max(x1,x2),Math.max(y1,y2)]
    return {rect:bounds, thread}
  }))
  if (overlay.length) {
    const {canvas}=draw.context
    const source=original ?? draw.context.getImageData(0,0,canvas.width,canvas.height)
    draw.context.putImageData(tint(source,overlay.map(item=>item.rect),draw.ratio),0,0)
  } else if (original) draw.context.putImageData(original,0,0)
  return overlay
}

// TextLayer inserts BR nodes for line endings. Include these as spaces in
// the searchable stream and in the selected text sent to the translator.
function pdfTokens(root: Node) {
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
    acceptNode:node=>node.nodeType===Node.TEXT_NODE || node.nodeName==='BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
  })
  const tokens:{node:Node;text:string}[]=[]
  while(walker.nextNode()) {
    const node=walker.currentNode
    const text=node.nodeName==='BR' ? ' ' : node.nodeValue ?? ''
    if(text) tokens.push({node,text})
  }
  return tokens
}

export const pdfText = (root: Node) => pdfTokens(root).map(token=>token.text).join('')

export function pdfRangeAt(root: HTMLElement,start:number,end:number) {
  let offset=0, started=false
  const range=document.createRange()
  for(const {node,text} of pdfTokens(root)) {
    const limit=offset+text.length
    if(!started && start<limit) {
      if(node.nodeName==='BR') range.setStartBefore(node)
      else range.setStart(node,start-offset)
      started=true
    }
    if(started && end<=limit) {
      if(node.nodeName==='BR') range.setEndAfter(node)
      else range.setEnd(node,end-offset)
      return range
    }
    offset=limit
  }
  return null
}

export function pdfAnchor(range: Range, root: HTMLElement, page: PDFPageProxy, zoom: number): Anchor {
  const parent = root.getBoundingClientRect()
  const viewport = page.getViewport({scale: zoom})
  const layer = root.querySelector('.textLayer')!
  const context = document.createRange()
  context.selectNodeContents(layer)
  context.setEnd(range.startContainer,range.startOffset)
  const before = pdfText(context.cloneContents()).slice(-80)
  context.selectNodeContents(layer)
  context.setStart(range.endContainer,range.endOffset)
  const rects = pdfTokens(layer).flatMap(({node,text})=>{
    if (node.nodeType!==Node.TEXT_NODE || !range.intersectsNode(node)) return []
    const partial=document.createRange()
    partial.setStart(node,node===range.startContainer ? range.startOffset : 0)
    partial.setEnd(node,node===range.endContainer ? range.endOffset : text.length)
    return Array.from(partial.getClientRects()).filter(r=>r.width>.1&&r.height>.1).map(rect=>toPdfRect(rect,parent,viewport))
  })
  return {kind:'pdf', version:1, quote:pdfText(range.cloneContents()), before,
    after:pdfText(context.cloneContents()).slice(0,80), page:page.pageNumber, rects, color:0}
}
