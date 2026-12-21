import GithubSlugger from 'github-slugger'
import type {pdfLayout} from './pdf-layout'
import type {PdfPageMeasurement} from './types'
import {Children,useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {PDFDocumentProxy, PDFPageProxy} from 'pdfjs-dist'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {drawPage,makeTextLayer,pdfAnchor,pdfRangeAt,pdfText,showInk} from './pdf'
import {interval,mdAnchor,rangeAt,uniqueMatches} from './text'
import type {Anchor,Rect,Thread} from './types'

export type Heading = {key:string; title:string; depth:number; target?:number}
export type Capture = (anchor:Anchor, rect:DOMRect)=>void
type Common = {threads:Thread[]; capture:Capture; activate:(thread:Thread)=>void}
export function messageOf(error:unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error: /,'')
}

function useCapture(root:React.RefObject<HTMLElement|null>,anchor:(range:Range)=>Anchor,capture:Capture,enabled=true) {
  useEffect(()=>{
    const element=root.current
    if (!element || !enabled) return
    const select=()=>{
      const selection=window.getSelection()
      if (!selection || selection.isCollapsed || !selection.rangeCount) return
      const range=selection.getRangeAt(0)
      if (!element.contains(range.startContainer) || !element.contains(range.endContainer) ||
          !range.toString().trim() || range.toString().length>16000) return
      const saved=anchor(range)
      if (!saved.quote.trim() || (saved.kind==='pdf'&&!saved.rects?.length)) return
      capture(saved,range.getBoundingClientRect())
    }
    const onKey=(event:KeyboardEvent)=>{if(event.shiftKey) select()}
    element.addEventListener('mouseup',select)
    element.addEventListener('keyup',onKey)
    return ()=>{
      element.removeEventListener('mouseup',select)
      element.removeEventListener('keyup',onKey)
    }
  },[root,anchor,capture,enabled])
}

// Keep technical identifiers intact without changing the text used by note anchors.
const tableIdentifier=/(\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+(?:\/[A-Z0-9]+)*\b)/

export function MdReader({source,zoom,threads,capture,activate,headings,navigate}:{source:string;zoom:number;headings:(items:Heading[])=>void;navigate:(href:string)=>void}&Common) {
  const root=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const elements=[...root.current!.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')]
    const slugger=new GithubSlugger()
    headings(elements.map((heading,index)=>{
      heading.id='heading-'+index
      heading.dataset.markdownSlug=slugger.slug((heading.textContent ?? '').normalize('NFC'))
      return {key:'md:'+index,title:heading.textContent ?? '',depth:Number(heading.tagName[1])-1,target:index}
    }))
  },[source,headings])
  useLayoutEffect(()=>{
    for(const color of [0,1]) {
      const ranges=threads.filter(t=>!t.anchor.detached&&t.anchor.color===color).flatMap(t=>{
        const a=t.anchor
        const range=rangeAt(root.current!,a.start!,a.end!)
        return range?.toString()===a.quote ? [range] : []
      })
      CSS.highlights.set('margin-'+color,new Highlight(...ranges))
    }
    return ()=>{CSS.highlights.delete('margin-0');CSS.highlights.delete('margin-1')}
  },[source,threads])
  useCapture(root,range=>mdAnchor(root.current!,range),capture)
  return <article className="markdown paper" style={{fontSize:18*zoom}} ref={root} onClick={event=>{
    const selection=window.getSelection()
    if (selection && !selection.isCollapsed) return
    const textRoot=root.current!
    const hit=document.caretRangeFromPoint(event.clientX,event.clientY)
    if (!hit || !textRoot.contains(hit.startContainer)) return
    const {start}=interval(textRoot,hit)
    const thread=threads.find(t=>{
      const a=t.anchor
      if (a.detached || start<a.start! || start>a.end!) return false
      const range=rangeAt(textRoot,a.start!,a.end!)
      return range?.toString()===a.quote && [...range.getClientRects()].some(r=>r.left<=event.clientX&&r.right>=event.clientX&&r.top<=event.clientY&&r.bottom>=event.clientY)
    })
    if (thread) activate(thread)
  }}>
    <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
      table:({node:_,...props})=><div className="md-table-scroll" role="region" aria-label="Bảng Markdown" tabIndex={0}>
        <table {...props}/>
      </div>,
      td:({node:_,children,...props})=><td {...props}>{Children.map(children,child=>
        typeof child==='string' ? child.split(tableIdentifier).map((part,index)=>
          index%2===1 ? <span className="md-table-id" key={index}>{part}</span> : part
        ) : child
      )}</td>,
      a:({children,href})=>href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)
        ? <a className="md-link" href="#" onClick={event=>{
          event.preventDefault()
          if(window.getSelection()?.isCollapsed===false) return
          event.stopPropagation()
          navigate(href)
        }}>{children}</a>
        : <span className="md-link">{children}</span>,
      img:({src,alt})=>typeof src==='string' && /^data:image\/(png|jpeg|webp);base64,/i.test(src) ? <img src={src} alt={alt}/> : <span>{alt}</span>
    }}>{source}</Markdown>
  </article>
}

export function PdfDocument({pdf,layout,scroll,viewportHeight,zoom,onMeasure,threads,capture,activate}:{
  pdf:PDFDocumentProxy; layout:ReturnType<typeof pdfLayout>; scroll:number; viewportHeight:number; zoom:number
  onMeasure:(size:PdfPageMeasurement)=>void
}&Common) {
  const logical=scroll*layout.scale
  const first=layout.pageAt(Math.max(0,logical-600))
  const last=layout.pageAt(logical+viewportHeight+600)
  return <div className="pdf-document" style={{height:layout.height,minWidth:`max(100%, ${layout.width}px)`}}>
    {Array.from({length:last-first+1},(_,index)=>{
      const number=first+index
      const {width,height}=layout.size(number)
      return <div className="pdf-slot" key={number} data-pdf-page={number} aria-label={'Trang '+number}
        style={{width:width*zoom,height:height*zoom,top:layout.top(number)+scroll-logical}}>
        <PdfReader pdf={pdf} number={number} zoom={zoom} onMeasure={onMeasure} threads={threads} capture={capture} activate={activate}/>
      </div>
    })}
  </div>
}

function usePixelDensity() {
  const [density,setDensity]=useState(()=>window.devicePixelRatio || 1)
  useEffect(()=>{
    const resolution=window.matchMedia(`(resolution: ${density}dppx)`)
    const update=()=>setDensity(window.devicePixelRatio || 1)
    resolution.addEventListener('change',update)
    window.addEventListener('resize',update)
    update()
    return ()=>{
      resolution.removeEventListener('change',update)
      window.removeEventListener('resize',update)
    }
  },[density])
  return density
}

function PdfReader({pdf,number,zoom,onMeasure,threads,capture,activate}:{pdf:PDFDocumentProxy;number:number;zoom:number;onMeasure:(size:PdfPageMeasurement)=>void}&Common) {
  const root=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const density=usePixelDensity()
  const layer=useRef<HTMLDivElement>(null)
  const drawing=useRef<ReturnType<typeof drawPage>|null>(null)
  const original=useRef<ImageData|null>(null)
  const [page,setPage]=useState<PDFPageProxy|null>(null)
  const [hasText,setHasText]=useState<boolean|null>(null)
  const [error,setError]=useState('')
  const [links,setLinks]=useState<{rect:Rect;thread:Thread}[]>([])

  useLayoutEffect(()=>{
    if(!page) return
    const {width,height}=page.getViewport({scale:1})
    onMeasure({page:number,width,height})
  },[page,number,onMeasure])

  useEffect(()=>{
    let disposed=false
    let paint:ReturnType<typeof drawPage>|undefined
    let text:ReturnType<typeof makeTextLayer>|undefined
    const target=canvas.current!
    const layerRoot=layer.current!
    setPage(null);setHasText(null);setError('');setLinks([])
    layerRoot.replaceChildren()
    void (async ()=>{
      try {
        const next=await pdf.getPage(number)
        if (disposed) return
        paint=drawPage(next,target,zoom,density)
        root.current!.style.width=paint.viewport.width+'px'
        root.current!.style.height=paint.viewport.height+'px'
        text=makeTextLayer(next,layerRoot,paint.viewport)
        await Promise.all([paint.task.promise,text.render()])
        if (disposed) return
        drawing.current=paint
        original.current=paint.context.getImageData(0,0,target.width,target.height)
        setHasText(Boolean(layerRoot.textContent?.trim()))
        setPage(next)
      } catch (cause) {if(!disposed) setError(messageOf(cause))}
    })()
    return ()=>{disposed=true;paint?.task.cancel();text?.cancel();drawing.current=null;original.current=null}
  },[pdf,number,zoom,density])
  useLayoutEffect(()=>{
    if (!page || !drawing.current || !original.current) return
    drawing.current.context.putImageData(original.current,0,0)
    setLinks(showInk(canvas.current!,drawing.current,threads.filter(t=>!t.anchor.detached&&t.anchor.page===number)))
  },[page,threads,number])
  useCapture(layer,range=>pdfAnchor(range,root.current!,page!,zoom),capture,Boolean(page&&hasText))
  return <div className="pdf-stack">
    <div className="pdf-paper paper" ref={root} aria-busy={!page&&!error} onClick={event=>{
      if (!window.getSelection()?.isCollapsed) return
      const parent=root.current!.getBoundingClientRect()
      const x=event.clientX-parent.left,y=event.clientY-parent.top
      const found=links.find(({rect:[l,t,r,b]})=>x>=l&&x<=r&&y>=t&&y<=b)
      if (found) activate(found.thread)
    }}>
      <canvas ref={canvas}/><div className="textLayer" ref={layer}/>
      <div className="pdf-thread-buttons">
        {links.filter((item,index)=>index===links.findIndex(other=>other.thread.id===item.thread.id)).map(({rect,thread})=>
          <button key={thread.id} data-note-anchor={thread.id} aria-label={'Mở ghi chú: '+thread.anchor.quote} onClick={e=>{e.stopPropagation();activate(thread)}}
            style={{left:rect[0],top:rect[1],width:rect[2]-rect[0],height:rect[3]-rect[1]}}/>)}
      </div>
    </div>
    {hasText===false&&<div className="scan-warning">Trang này không có lớp chữ. Cần OCR để chọn chữ, dịch và ghi chú theo đoạn.</div>}
    {error&&<div className="scan-warning" role="alert">{error}</div>}
  </div>
}

export function Thumbnail({pdf,number}:{pdf:PDFDocumentProxy;number:number}) {
  const density=usePixelDensity()
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    let disposed=false
    let draw:ReturnType<typeof drawPage>|undefined
    void pdf.getPage(number).then(page=>{
      if (!disposed) {draw=drawPage(page,ref.current!,112/page.getViewport({scale:1}).width,density);return draw.task.promise}
    }).catch(()=>{})
    return ()=>{disposed=true;draw?.task.cancel()}
  },[pdf,number,density])
  return <canvas ref={ref} aria-hidden="true"/>
}

export async function findPdfAnchor(pdf:PDFDocumentProxy,anchor:Anchor) {
  let candidate:Anchor|undefined
  const root=document.createElement('div')
  const container=document.createElement('div')
  root.className='search-layer'
  container.className='textLayer'
  root.append(container)
  document.body.append(root)
  try {
    for(let number=1;number<=pdf.numPages;number++) {
      const page=await pdf.getPage(number)
      const viewport=page.getViewport({scale:1})
      root.style.width=viewport.width+'px';root.style.height=viewport.height+'px'
      container.replaceChildren()
      await makeTextLayer(page,container,viewport).render()
      const matches=uniqueMatches(pdfText(container),anchor)
      if (matches.length>1 || (candidate && matches.length)) return undefined
      if (matches.length) {
        const range=pdfRangeAt(container,matches[0],matches[0]+anchor.quote.length)
        if (range) candidate={...pdfAnchor(range,root,page,1),color:anchor.color}
      }
    }
    return candidate
  } finally {root.remove()}
}

export async function outline(pdf:PDFDocumentProxy) {
  const entries:Heading[]=[]
  type Item=NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>[number]
  async function add(items:Item[],depth:number,parentPath:string) {
    for(const [index,item] of items.entries()) {
      const itemPath=parentPath ? parentPath+'.'+index : String(index)
      let target:number|undefined
      try {
        const dest=typeof item.dest==='string' ? await pdf.getDestination(item.dest) : item.dest
        if (dest?.length) {
          const ref=dest[0]
          const page=typeof ref==='number' ? ref+1 : (await pdf.getPageIndex(ref))+1
          if(page>=1 && page<=pdf.numPages) target=page
        }
      } catch { /* An invalid bookmark should not hide its children. */ }
      if(target!==undefined || item.items?.length) entries.push({key:'pdf:'+itemPath,title:item.title,depth,target})
      if(item.items?.length) await add(item.items,depth+1,itemPath)
    }
  }
  await add(await pdf.getOutline() ?? [],0,'')
  return entries
}
