import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowDownToLine,ArrowUpFromLine,Bookmark as BookmarkIcon,BookmarkPlus,BookOpen,Columns2,ChevronDown,ChevronLeft,ChevronRight,FileText,FolderOpen,ImagePlus,Languages,ListTree,NotebookTabs,MessageCircle,Minus,Moon,PanelLeft,Plus,Search,Send,Star,Sun,Trash2,X} from 'lucide-react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import {openPdf,pdfRangeAt,pdfText} from './pdf'
import {pdfLayout} from './pdf-layout'
import {findPdfAnchor,MdReader,messageOf,outline,PdfDocument,Thumbnail,type Heading} from './reader'
import {interval,nextColor,rangeAt,sameAnchor,uniqueMatches} from './text'
import type {Anchor,Book,Bookmark,Draft,PdfPageMeasurement,PdfPageSize,ReadingPosition,Thread,WorkspaceMatch} from './types'
import {MarkdownTree} from './markdown-tree'
import {findText,ReaderSearch,type SearchHit} from './reader-search'
import {StudyNotebookPane} from './study-notebook'
import {ResizablePane} from './resizable-pane'
import './style.css'

type ReadingMode=Book['kind']
type OpenLocation={id:string;path?:string}
type ReadingVisit=OpenLocation&{kind:ReadingMode;position:ReadingPosition;width:number}
type Selection={anchor:Anchor;x:number;y:number;above:number}
const api=()=>window.margin
const cap=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value))
const date=(value:string)=>new Intl.DateTimeFormat('vi-VN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))

function markdownOffset(view:HTMLDivElement) {
  const markdown=view.querySelector<HTMLElement>('.markdown')
  if(!markdown) return
  const viewport=view.getBoundingClientRect()
  const paper=markdown.getBoundingClientRect()
  const hit=document.caretRangeFromPoint(paper.left+Math.min(95,paper.width/3),Math.max(viewport.top+12,paper.top+30))
  if(hit && markdown.contains(hit.startContainer)) return interval(markdown,hit).start
}

function App() {
  const [book,setBook]=useState<Book|null>(null)
  const [study,setStudy]=useState(false)
  const [dark,setDark]=useState(()=>localStorage.getItem('margin-theme')==='dark')
  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=dark?'dark':'light'
    localStorage.setItem('margin-theme',dark?'dark':'light')
  },[dark])
  const [mode,setMode]=useState<ReadingMode>('pdf')
  const [folder,setFolder]=useState<{name:string;revision:number}|null>(null)
  const [activePath,setActivePath]=useState<string|undefined>()
  const [history,setHistory]=useState<ReadingVisit[]>([])
  const [mdJump,setMdJump]=useState<{fragment?:string;scroll?:number;offset?:number}|null>(null)
  const modeRecent=useRef<Partial<Record<ReadingMode,OpenLocation>>>({})
  const [pdf,setPdf]=useState<PDFDocumentProxy|null>(null)
  const [pdfFallback,setPdfFallback]=useState<PdfPageSize|null>(null)
  const [pdfSizes,setPdfSizes]=useState(new Map<number,PdfPageSize>())
  const [pdfScroll,setPdfScroll]=useState(0)
  const [viewportHeight,setViewportHeight]=useState(0)
  const [source,setSource]=useState('')
  const [headings,setHeadings]=useState<Heading[]>([])
  const [collapsedHeadings,setCollapsedHeadings]=useState(new Set<string>())
  const visibleHeadings=useMemo(()=>{
    const visible:{heading:Heading;hasChildren:boolean}[]=[]
    let collapsedDepth:number|undefined
    for(const [index,heading] of headings.entries()) {
      if(collapsedDepth!==undefined && heading.depth>collapsedDepth) continue
      const next=headings[index+1]
      const hasChildren=Boolean(next && next.depth>heading.depth)
      visible.push({heading,hasChildren})
      collapsedDepth=hasChildren && collapsedHeadings.has(heading.key) ? heading.depth : undefined
    }
    return visible
  },[headings,collapsedHeadings])
  const [outlineMarks,setOutlineMarks]=useState(new Set<string>())
  const pendingOutlineMarks=useRef(new Set<string>())
  const [recent,setRecent]=useState<{id:string;name:string;kind:ReadingMode}[]>([])
  const [tab,setTab]=useState<'toc'|'pages'>('toc')
  const [nav,setNav]=useState(true)
  const [page,setPage]=useState(1)
  const [zoom,setZoom]=useState(1)
  const [threads,setThreads]=useState<Thread[]>([])
  const [active,setActive]=useState<Thread|null>(null)
  const [draft,setDraft]=useState<Anchor|null>(null)
  const [relocating,setRelocating]=useState<Thread|null>(null)
  const [selection,setSelection]=useState<Selection|null>(null)
  const [translation,setTranslation]=useState<{status:'pending'|'ok'|'error';text:string}|null>(null)
  const translateEpoch=useRef(0)
  const [body,setBody]=useState('')
  const [reply,setReply]=useState<string|undefined>()
  const [image,setImage]=useState<Draft|null>(null)
  const [busy,setBusy]=useState(false)
  const [saving,setSaving]=useState(false)
  const [notice,setNotice]=useState('')
  const [shelf,setShelf]=useState(false)
  const [findOpen,setFindOpen]=useState(false)
  const [findRequest,setFindRequest]=useState<{hit:SearchHit;query:string}|null>(null)
  const [gotoOpen,setGotoOpen]=useState(false)
  const [gotoValue,setGotoValue]=useState('')
  const [bookmarks,setBookmarks]=useState<Bookmark[]>([])
  const [bookmarksOpen,setBookmarksOpen]=useState(false)
  const [noteQuery,setNoteQuery]=useState('')
  const [noteMessage,setNoteMessage]=useState<string|null>(null)
  const [edit,setEdit]=useState<{message:string;body:string}|null>(null)
  const [notesOpen,setNotesOpen]=useState(false)
  const [noteJump,setNoteJump]=useState<Thread|null>(null)
  const area=useRef<HTMLDivElement>(null)
  const pdfRef=useRef<ReturnType<typeof openPdf>|null>(null)
  const restore=useRef<Book['position']|null>(null)
  const positionTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const lastWrite=useRef<{id:string; value:Book['position']}|null>(null)
  const editor=useRef<HTMLTextAreaElement>(null)
  const notesEnd=useRef<HTMLDivElement>(null)
  const bookRef=useRef<Book|null>(null)
  const measured=useRef(new Map<number,PdfPageSize>())
  const adjustedScroll=useRef<{top:number;left:number}|null>(null)
  const layout=useMemo(()=>pdf && pdfFallback ? pdfLayout(pdf.numPages,pdfFallback,pdfSizes,zoom,viewportHeight) : null,
    [pdf,pdfFallback,pdfSizes,zoom,viewportHeight])
  const layoutRef=useRef({layout,zoom})
  useLayoutEffect(()=>{layoutRef.current={layout,zoom}},[layout,zoom])
  useLayoutEffect(()=>{
    const view=area.current
    if(!view) return
    let height=0
    const observer=new ResizeObserver(([entry])=>{
      if(entry.contentRect.height===height) return
      height=entry.contentRect.height
      const current=layoutRef.current
      if(current.layout && !restore.current) restore.current={...current.layout.position(view.scrollTop),zoom:current.zoom}
      setViewportHeight(height)
    })
    observer.observe(view)
    return ()=>observer.disconnect()
  },[])

  const recordSizes=useCallback((rows:PdfPageMeasurement[])=>{
    if(!book || !layout) return
    const fresh=rows.filter(row=>!measured.current.has(row.page))
    if(!fresh.length) return
    for(const row of fresh) measured.current.set(row.page,row)
    void api().savePdfSizes(book.id,fresh).catch(()=>{})
    const changed=fresh.filter(row=>{
      const size=layout.size(row.page)
      return row.width!==size.width || row.height!==size.height
    })
    if(changed.length) {
      if(area.current && !restore.current) restore.current={...layout.position(area.current.scrollTop),zoom}
      setPdfSizes(previous=>{
        const next=new Map(previous)
        for(const row of changed) next.set(row.page,row)
        return next
      })
    }
  },[book,layout,zoom])
  const recordSizesRef=useRef(recordSizes)
  useLayoutEffect(()=>{recordSizesRef.current=recordSizes},[recordSizes])
  const onMeasure=useCallback((size:PdfPageMeasurement)=>recordSizesRef.current([size]),[])

  useEffect(()=>{
    if(!pdf || !book) return
    const known=measured.current
    let cursor=1
    let cancelled=false
    let timer:ReturnType<typeof setTimeout>
    let idle:number
    function schedule(delay:number) {
      timer=setTimeout(()=>{
        idle=window.requestIdleCallback(()=>void indexBatch(),{timeout:500})
      },delay)
    }
    const indexBatch=async()=>{
      const pages:number[]=[]
      while(cursor<=pdf.numPages && pages.length<16) {
        if(!known.has(cursor)) pages.push(cursor)
        cursor++
      }
      const batch=await Promise.allSettled(pages.map(async page=>{
        const {width,height}=(await pdf.getPage(page)).getViewport({scale:1})
        return {page,width,height}
      }))
      if(cancelled || bookRef.current!==book) return
      recordSizesRef.current(batch.flatMap(result=>result.status==='fulfilled'?[result.value]:[]))
      if(cursor<=pdf.numPages) schedule(50)
    }
    if(known.size<pdf.numPages) schedule(300)
    return ()=>{cancelled=true;clearTimeout(timer);window.cancelIdleCallback(idle)}
  },[book,pdf])

  const refresh=()=>{if(api()) void api().recent().then(setRecent).catch(e=>setNotice(messageOf(e)))}
  useEffect(()=>{refresh()},[])
  const clearSelection=useCallback(()=>{
    translateEpoch.current++
    setSelection(null);setTranslation(null)
  },[])
  const closeNotes=()=>{
    setEdit(null);setNoteMessage(null);setActive(null);setDraft(null);setRelocating(null);setBody('');setReply(undefined);setImage(null)
  }
  const activate=useCallback((thread:Thread)=>{
    setStudy(false);setEdit(null);setNoteMessage(null);setActive(thread);setDraft(null);setReply(undefined);setBody('');setImage(null)
    setRelocating(null)
    clearSelection()
  },[clearSelection])
  const merge=(thread:Thread)=>{
    setThreads(items=>items.some(t=>t.id===thread.id)?items.map(t=>t.id===thread.id?thread:t):[...items,thread])
  }

  function flushPosition(sync=false) {
    clearTimeout(positionTimer.current)
    const write=lastWrite.current
    lastWrite.current=null
    if (write && sync) api().flushPosition(write.id,write.value)
    else if(write) return api().position(write.id,write.value).catch(()=>{})
  }
  useEffect(()=>{
    const flushOnClose=()=>{
      const current=layoutRef.current
      const openBook=bookRef.current
      if(openBook?.kind==='pdf' && current.layout && area.current) {
        const position=current.layout.position(area.current.scrollTop)
        lastWrite.current={id:openBook.id,value:{page:position.page,scroll:Math.round(position.scroll),zoom:current.zoom}}
      }
      flushPosition(true)
    }
    window.addEventListener('beforeunload',flushOnClose)
    return ()=>window.removeEventListener('beforeunload',flushOnClose)
  },[])
  function persist(nextPage=page,nextZoom=zoom,scroll=area.current?.scrollTop ?? 0) {
    if (!book || restore.current) return
    const offset=area.current ? markdownOffset(area.current) : undefined
    lastWrite.current={id:book.id,value:{page:nextPage,zoom:nextZoom,scroll:Math.max(0,Math.round(scroll)),offset}}
    clearTimeout(positionTimer.current)
    positionTimer.current=setTimeout(()=>void flushPosition(),150)
  }

  async function open(id?:string,load?:()=>Promise<Book|null>,kind=mode) {
    if (!api()) {setNotice('Hãy chạy Margin trong Electron bằng npm start.');return}
    if (busy || saving) return
    setNotice('');setBusy(true);setShelf(false);setNotesOpen(false);setNoteJump(null)
    setFindOpen(false);setFindRequest(null);setGotoOpen(false);setBookmarksOpen(false);setNoteQuery('')
    let loading:ReturnType<typeof openPdf>|null=null
    try {
      await flushPosition()
      const next=await (load ? load() : api().open(id,kind))
      if (!next) return
      let doc:PDFDocumentProxy|null=null
      let fallback:PdfPageSize|null=null
      const sizes=new Map<number,PdfPageSize>()
      let firstMeasurement:PdfPageMeasurement|undefined
      let target=1
      if (next.kind==='pdf') {
        loading=openPdf(next.data)
        doc=await loading.promise
        target=cap(next.position.page,1,doc.numPages)
        for(const {page,width,height} of next.pdfSizes ?? []) {
          if(page<=doc.numPages) sizes.set(page,{width,height})
        }
        fallback=sizes.get(target) ?? null
        if(!fallback) {
          const {width,height}=(await doc.getPage(target)).getViewport({scale:1})
          firstMeasurement={page:target,width,height}
          fallback=firstMeasurement
          sizes.set(target,fallback)
        }
      }
      if(next.kind==='md') {
        // Resolve local fonts before restoring the saved Markdown text position.
        await Promise.allSettled([
          document.fonts.load('18px "Margin Reading"'),
          document.fonts.load('italic 18px "Margin Reading"')
        ])
      }
      await flushPosition()
      if (pdfRef.current) void pdfRef.current.destroy().catch(()=>{})
      pdfRef.current=loading
      if(bookRef.current?.id!==next.id) setCollapsedHeadings(new Set())
      bookRef.current=next
      setStudy(false)
      setMode(next.kind)
      setActivePath(next.workspacePath)
      modeRecent.current[next.kind]={id:next.id,path:next.workspacePath}
      restore.current=next.position
      measured.current=sizes
      adjustedScroll.current=null
      const overrides=new Map<number,PdfPageSize>()
      if(doc && fallback) {
        for(const [number,size] of sizes) {
          if(size.width!==fallback.width || size.height!==fallback.height) overrides.set(number,size)
        }
        const initial=pdfLayout(doc.numPages,fallback,overrides,next.position.zoom,viewportHeight)
        setPdfScroll(initial.scrollTo(target,next.position.scroll))
        if(firstMeasurement) void api().savePdfSizes(next.id,[firstMeasurement]).catch(()=>{})
      }
      setPage(target);setZoom(next.position.zoom);setBookmarks(next.bookmarks ?? [])
      setHeadings([]);setOutlineMarks(new Set(next.outlineMarks));setThreads(next.threads);closeNotes();clearSelection();setTab('toc')
      setPdf(doc);setPdfFallback(fallback);setPdfSizes(overrides);setSource(doc?'':new TextDecoder().decode(next.data));setBook(next)
      if(doc) void outline(doc).then(items=>{if(bookRef.current===next)setHeadings(items)}).catch(()=>{})
      refresh()
      return next
    } catch(error) {
      if (loading&&loading!==pdfRef.current) void loading.destroy().catch(()=>{})
      setNotice(messageOf(error))
    } finally {setBusy(false)}
  }

  async function chooseFolder() {
    if(busy||saving) return
    setBusy(true);setNotice('')
    try {
      const chosen=await api().chooseMarkdownFolder()
      if(!chosen) return
      setFolder(previous=>({name:chosen.name,revision:(previous?.revision ?? 0)+1}))
      setActivePath(chosen.currentPath)
      setHistory([])
      if(book?.kind==='md') modeRecent.current.md={id:book.id,path:chosen.currentPath}
    } catch(error) {setNotice(messageOf(error))}
    finally {setBusy(false)}
  }

  async function switchMode(next:ReadingMode) {
    if(next===mode || busy || saving) return
    const last=modeRecent.current[next]
    if(last) {
      const file=last.path
      const reopened=await open(last.id,file!==undefined ? ()=>api().openMarkdownFile(file) : undefined,next)
      if(reopened) return
      delete modeRecent.current[next]
    }
    void flushPosition()
    if(pdfRef.current) void pdfRef.current.destroy().catch(()=>{})
    pdfRef.current=null
    bookRef.current=null
    restore.current=null
    setStudy(false);setMode(next);setBook(null);setPdf(null);setSource('');setHeadings([]);setOutlineMarks(new Set());setThreads([])
    setCollapsedHeadings(new Set())
    setActivePath(undefined);setNotesOpen(false);setNoteJump(null);setShelf(false);setMdJump(null)
    setFindOpen(false);setFindRequest(null);setGotoOpen(false);setBookmarksOpen(false);setBookmarks([])
    setNotice(last?'Không mở lại được tài liệu trước. Bạn có thể chọn tệp khác.':'')
    closeNotes();clearSelection();setTab('toc')
  }

  async function followMarkdownLink(href:string) {
    if(!book || book.kind!=='md' || busy || saving || !area.current) return
    const previous=readingVisit()
    let resolved=false
    let fragment:string|undefined
    await open(undefined,async()=>{
      const result=await api().openMarkdownLink(href)
      resolved=true
      fragment=result.fragment
      return result.book
    })
    if(!resolved) return
    remember(previous)
    if(fragment!==undefined) setMdJump({fragment})
  }

  function readingVisit():ReadingVisit|undefined {
    if(!book || !area.current) return
    const view=area.current
    const pdfPosition=layout?.position(view.scrollTop)
    return {id:book.id,kind:book.kind,path:activePath,width:view.clientWidth,position:{
      page:pdfPosition?.page ?? 1,scroll:Math.round(pdfPosition?.scroll ?? view.scrollTop),
      zoom,offset:book.kind==='md' ? markdownOffset(view) : undefined
    }}
  }

  function remember(visit=readingVisit()) {
    if(!visit) return
    setHistory(items=>{
      const last=items.at(-1)
      if(last?.id===visit.id && last.path===visit.path && last.position.page===visit.position.page && last.position.scroll===visit.position.scroll) return items
      return [...items.slice(-99),visit]
    })
  }

  async function goBack() {
    const previous=history.at(-1)
    if(!previous || busy || saving) return
    if(book?.id!==previous.id || activePath!==previous.path) {
      const file=previous.path
      const loaded=await open(previous.id,file!==undefined ? ()=>api().openMarkdownFile(file) : undefined,previous.kind)
      if(!loaded) return
    }
    setHistory(items=>items.slice(0,-1))
    setReadingJump({...previous.position,width:previous.width})
  }

  const [readingJump,setReadingJump]=useState<(ReadingPosition&{anchor?:boolean;width?:number})|null>(null)
  function toggleHeading(key:string) {
    setCollapsedHeadings(previous=>{
      const next=new Set(previous)
      if(next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function toggleOutlineMark(key:string) {
    if(!book || busy || saving) return
    const request=book.id+'/'+key
    if(pendingOutlineMarks.current.has(request)) return
    const marked=!outlineMarks.has(key)
    pendingOutlineMarks.current.add(request)
    try {
      await api().setOutlineMark(book.id,key,marked)
      if(bookRef.current?.id!==book.id) return
      setOutlineMarks(previous=>{
        const next=new Set(previous)
        if(marked) next.add(key)
        else next.delete(key)
        return next
      })
    } catch(error) {setNotice(messageOf(error))}
    finally {pendingOutlineMarks.current.delete(request)}
  }

  async function addBookmark() {
    const visit=readingVisit()
    if(!visit || busy || saving) return
    try {
      const {offset}=visit.position
      const text=area.current?.querySelector('.markdown')?.textContent ?? ''
      const excerpt=offset===undefined ? '' : text.slice(offset,offset+90).replace(/\s+/g,' ').trim()
      const mark=await api().addBookmark(visit.id,visit.position,excerpt)
      if(bookRef.current?.id===visit.id) {
        setBookmarks(items=>[mark,...items])
        setNotice('Đã đánh dấu vị trí.')
      }
    } catch(error) {setNotice(messageOf(error))}
  }

  async function removeBookmark(mark:Bookmark) {
    if(!book || busy || saving) return
    try {
      await api().deleteBookmark(book.id,mark.id)
      if(bookRef.current?.id===book.id) setBookmarks(items=>items.filter(item=>item.id!==mark.id))
    } catch(error) {setNotice(messageOf(error))}
  }

  function showBookmark(mark:Bookmark) {
    remember()
    setBookmarksOpen(false)
    setReadingJump({...mark.position,anchor:true})
  }

  function jumpToSearch(hit:SearchHit,query:string) {
    remember()
    if(hit.page!==undefined) changePage(hit.page,false)
    setFindRequest({hit,query})
  }

  async function openSearchFile(file:WorkspaceMatch,query:string) {
    const previous=readingVisit()
    const opened=await open(undefined,()=>api().openMarkdownFile(file.path))
    if(!opened) return
    remember(previous)
    setFindRequest({hit:{index:0},query})
  }

  function submitPage(event:React.FormEvent) {
    event.preventDefault()
    const target=Number(gotoValue)
    if(!pdf || !Number.isSafeInteger(target) || target<1 || target>pdf.numPages) {
      setNotice('Nhập số trang từ 1 đến '+(pdf?.numPages ?? 1)+'.')
      return
    }
    setGotoOpen(false)
    changePage(target)
  }

  function readPdfPosition(view:HTMLDivElement) {
    if(!layout) return
    setPdfScroll(view.scrollTop)
    const position=layout.position(view.scrollTop)
    setPage(position.page)
    persist(position.page,zoom,position.scroll)
  }

  useLayoutEffect(()=>{
    const saved=restore.current
    const view=area.current
    if (!view||!book||!saved) return
    restore.current=null
    if(pdf && layout) {
      const oldTop=view.scrollTop
      view.scrollTop=layout.scrollTo(cap(saved.page,1,pdf.numPages),saved.scroll)
      if(view.scrollTop!==oldTop) adjustedScroll.current={top:view.scrollTop,left:view.scrollLeft}
      readPdfPosition(view)
      return
    }
    let scroll=saved.scroll
    const markdown=view.querySelector<HTMLElement>('.markdown')
    if (markdown && saved.offset!==undefined && scroll>0) {
      const range=rangeAt(markdown,saved.offset,saved.offset+1)
      if (range) scroll=view.scrollTop+range.getBoundingClientRect().top-view.getBoundingClientRect().top-16
    }
    view.scrollTop=scroll
    if(markdown) persist(1,zoom,view.scrollTop)
  },[book,pdf,layout,zoom])

  useLayoutEffect(()=>{
    const view=area.current
    if(!readingJump || !book || !view) return
    const {page:target,scroll,offset}=readingJump
    if(pdf && layout) {
      view.scrollTop=layout.scrollTo(cap(target,1,pdf.numPages),scroll*zoom/readingJump.zoom)
      readPdfPosition(view)
    } else {
      const markdown=view.querySelector<HTMLElement>('.markdown')
      const range=markdown && offset!==undefined && scroll>0 && (readingJump.anchor || zoom!==readingJump.zoom || readingJump.width!==view.clientWidth) ? rangeAt(markdown,offset,offset+1) : null
      view.scrollTop=range ? view.scrollTop+range.getBoundingClientRect().top-view.getBoundingClientRect().top-16 : scroll
      persist(1,zoom,view.scrollTop)
    }
    setReadingJump(null)
  },[readingJump,book,pdf,layout,zoom])

  useLayoutEffect(()=>{
    CSS.highlights.delete('margin-find')
    const view=area.current
    if(!findRequest || !view) return
    const {hit,query}=findRequest
    let done=false
    function reveal() {
      if(done || !view) return
      const pageRoot=hit.page!==undefined ? view.querySelector(`[data-pdf-page="${hit.page}"]`) : null
      const root=pageRoot ? pageRoot.querySelector<HTMLElement>('.pdf-paper[aria-busy="false"] .textLayer') :
        hit.page===undefined ? view.querySelector<HTMLElement>('.markdown') : null
      if(!root) return
      done=true
      const match=findText(pageRoot ? pdfText(root) : root.textContent ?? '',query)[hit.index]
      if(!match) return
      const range=(pageRoot ? pdfRangeAt : rangeAt)(root,match.start,match.end)
      if(!range) return
      CSS.highlights.set('margin-find',new Highlight(range))
      const rect=range.getClientRects()[0]
      if(!rect) return
      const bounds=view.getBoundingClientRect()
      const minDelta=pageRoot ? pageRoot.getBoundingClientRect().top-bounds.top-parseFloat(getComputedStyle(view).paddingTop) : -Infinity
      const top=Math.max(minDelta,rect.top-bounds.top-view.clientHeight/2)
      view.scrollBy({top:top/(pageRoot ? layout?.scale ?? 1 : 1),left:rect.left<bounds.left || rect.right>bounds.left+view.clientWidth ? rect.left-bounds.left-20 : 0})
    }
    reveal()
    const observer=new MutationObserver(reveal)
    if(!done && hit.page!==undefined) observer.observe(view,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-busy']})
    return ()=>{observer.disconnect();CSS.highlights.delete('margin-find')}
  },[findRequest,book,zoom])

  useLayoutEffect(()=>{
    if(!mdJump || !area.current || book?.kind!=='md') return
    const view=area.current
    if(mdJump.scroll!==undefined) view.scrollTop=mdJump.scroll
    else if(!mdJump.fragment) view.scrollTop=0
    else {
      const fragment=mdJump.fragment.normalize('NFC')
      const heading=[...view.querySelectorAll<HTMLElement>('[data-markdown-slug]')].find(item=>item.dataset.markdownSlug?.normalize('NFC')===fragment)
      if(heading) heading.scrollIntoView({block:'start'})
      else setNotice('Không tìm thấy tiêu đề #'+mdJump.fragment+' trong tệp Markdown.')
    }
    setMdJump(null)
  },[book,mdJump])

  const capture=useCallback((anchor:Anchor,rect:DOMRect)=>{
    translateEpoch.current++
    setTranslation(null)
    setSelection({anchor,x:(rect.left+rect.right)/2,y:rect.bottom,above:rect.top})
  },[])
  const [windowSize,setWindowSize]=useState({width:window.innerWidth,height:window.innerHeight})
  useEffect(()=>{
    const resize=()=>setWindowSize({width:window.innerWidth,height:window.innerHeight})
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[])

  function changePage(value:number,track=true) {
    const view=area.current
    if(!pdf || !layout || !view) return
    const next=cap(value,1,pdf.numPages)
    if(track) remember()
    if(restore.current) restore.current={page:next,scroll:0,zoom}
    view.scrollTop=layout.scrollTo(next,0)
    clearSelection();readPdfPosition(view)
  }
  function openListedNote(thread:Thread,messageId?:string) {
    setNotesOpen(false)
    activate(thread)
    setNoteMessage(messageId??null)
    const anchor=thread.anchor
    if(anchor.detached) {
      setNoteJump(null)
      return
    }
    remember()
    if(anchor.kind==='pdf' && anchor.page) changePage(anchor.page,false)
    setNoteJump(thread)
  }

  useLayoutEffect(()=>{
    const view=area.current
    if(!noteJump || !view) return
    const anchor=noteJump.anchor
    const slot=anchor.kind==='pdf' ? view.querySelector<HTMLElement>(`[data-pdf-page="${anchor.page}"]`) : null
    let complete=false
    function reveal() {
      if(complete || !view || !noteJump) return
      let rect:DOMRect|undefined
      if(anchor.kind==='pdf') {
        const marker=slot?.querySelector<HTMLElement>(`[data-note-anchor="${CSS.escape(noteJump.id)}"]`)
        if(!marker) return
        rect=marker.getBoundingClientRect()
      } else {
        const markdown=view.querySelector<HTMLElement>('.markdown')
        if(markdown && anchor.start!==undefined && anchor.end!==undefined) {
          const range=rangeAt(markdown,anchor.start,anchor.end)
          if(range?.toString()===anchor.quote) rect=range.getClientRects()[0]
        }
      }
      complete=true
      if(rect) {
        const bounds=view.getBoundingClientRect()
        const pageStart=slot ? slot.getBoundingClientRect().top-bounds.top-parseFloat(getComputedStyle(view).paddingTop) : -Infinity
        view.scrollBy({
          top:Math.max(pageStart,rect.top-bounds.top-view.clientHeight/2)/(slot ? (layout?.scale ?? 1) : 1),
          left:rect.left<bounds.left || rect.right>bounds.left+view.clientWidth
            ? rect.left-bounds.left-24 : 0
        })
      }
      setNoteJump(null)
    }
    reveal()
    if(complete || !slot) return
    const observer=new MutationObserver(reveal)
    observer.observe(slot,{childList:true,subtree:true})
    return ()=>observer.disconnect()
  },[noteJump,page,layout])

  function goHeading(target:number) {
    if (pdf) changePage(target)
    else {remember();document.getElementById('heading-'+target)?.scrollIntoView({block:'start'})}
    clearSelection()
  }
  function changeZoom(value:number) {
    const next=cap(Math.round(value*100)/100,.5,2.5)
    if(next===zoom || !area.current) return
    const position=layout?.position(area.current.scrollTop)
    if(position) restore.current={page:position.page,scroll:position.scroll*next/zoom,zoom:next}
    else if(book?.kind==='md') restore.current={
      page:1,scroll:area.current.scrollTop,offset:markdownOffset(area.current),zoom:next
    }
    clearSelection();setZoom(next)
  }
  useLayoutEffect(()=>{
    if(!study || !layout || !area.current) return
    const view=area.current
    const css=getComputedStyle(view)
    const available=view.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)
    const fit=Math.floor(100*available/layout.size(page).width)/100
    if(fit<zoom) changeZoom(fit)
  },[study])

  async function translateSelection() {
    if (!selection) return
    const epoch=++translateEpoch.current
    setTranslation({status:'pending',text:'Đang dịch…'})
    try {
      const text=await api().translate(selection.anchor.quote.trim())
      if (epoch===translateEpoch.current) setTranslation({status:'ok',text})
    } catch(error) {
      if (epoch===translateEpoch.current) setTranslation({status:'error',text:messageOf(error)})
    }
  }
  async function noteSelection() {
    if(!selection || !book) return
    const anchor=selection.anchor
    window.getSelection()?.removeAllRanges()
    clearSelection()
    if (relocating) {
      const newAnchor={...anchor,color:relocating.anchor.color}
      try {
        const linked=await api().attach(book.id,relocating.id,newAnchor)
        merge(linked);activate(linked);setNotice('Đã gắn lại ghi chú.')
      } catch(error) {setNotice(messageOf(error))}
      return
    }
    const existing=threads.find(t=>sameAnchor(t.anchor,anchor))
    if(existing) activate(existing)
    else {closeNotes();setDraft({...anchor,color:nextColor(anchor,threads)})}
    requestAnimationFrame(()=>editor.current?.focus())
  }
  async function save() {
    if(!book || (!active&&!draft) || saving || (!body.trim()&&!image))return
    setSaving(true);setNotice('')
    try {
      const thread=await api().save({id:book.id,thread:active?.id,anchor:draft??undefined,parent:reply,body,image:image?.token})
      merge(thread);setActive(thread);setDraft(null);setBody('');setReply(undefined);setImage(null)
      requestAnimationFrame(()=>notesEnd.current?.scrollIntoView({block:'end'}))
    } catch(error) {setNotice(messageOf(error))}
    finally {setSaving(false)}
  }

  async function saveEdit(event:React.FormEvent) {
    event.preventDefault()
    if(!edit || !active || !book || busy || saving) return
    setSaving(true)
    try {
      const updated=await api().editMessage(book.id,active.id,edit.message,edit.body)
      merge(updated)
      setActive(current=>current?.id===updated.id ? updated : current)
      setEdit(null)
    } catch(error) {setNotice(messageOf(error))}
    finally {setSaving(false)}
  }

  useLayoutEffect(()=>{
    if(noteMessage) document.getElementById('note-message-'+noteMessage)?.scrollIntoView({block:'nearest'})
  },[noteMessage,active])

  async function deleteMessage(message:string) {
    if(!book || !active || busy || saving) return
    const threadId=active.id
    setSaving(true)
    setNotice('')
    try {
      const result=await api().deleteMessage(book.id,threadId,message)
      if(!result.deleted) return
      const updated=result.thread
      if(updated) merge(updated)
      else setThreads(items=>items.filter(t=>t.id!==threadId))
      setActive(current=>current?.id===threadId ? updated : current)
      setRelocating(current=>current?.id===threadId ? updated : current)
      setReply(current=>current===message ? undefined : current)
    } catch(error) {setNotice(messageOf(error))}
    finally {setSaving(false)}
  }

  async function transfer(kind:'import'|'export') {
    if (!book || busy || saving) return
    setNotice('');setBusy(true)
    try {
      if(kind==='export') {
        if(await api().exportNotes(book.id))setNotice('Đã xuất gói ghi chú.')
        return
      }
      const loaded=await api().importNotes(book.id)
      if(!loaded)return
      setThreads(loaded)
      setActive(prev=>prev ? loaded.find(t=>t.id===prev.id)??null : null)
      const markdown=area.current?.querySelector<HTMLElement>('.markdown')
      let detached=0
      for(const t of loaded.filter(t=>t.anchor.detached)) {
        let found:Anchor|undefined
        if (pdf) found=await findPdfAnchor(pdf,t.anchor)
        else if(markdown) {
          const matches=uniqueMatches(markdown.textContent ?? '',t.anchor)
          if(matches.length===1) found={...t.anchor,start:matches[0],end:matches[0]+t.anchor.quote.length,detached:false}
        }
        if(found) {
          const linked=await api().attach(book.id,t.id,found)
          merge(linked)
          setActive(prev=>prev?.id===linked.id?linked:prev)
        } else detached++
      }
      setNotice(detached ? 'Đã nhập gói. '+detached+' luồng cần chọn lại vị trí.' : 'Đã nhập gói ghi chú.')
    } catch(error) {setNotice(messageOf(error))}
    finally {setBusy(false)}
  }

  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        clearSelection();setShelf(false);setNotesOpen(false);setBookmarksOpen(false);setFindOpen(false);setFindRequest(null);setGotoOpen(false)
      }
      if((event.ctrlKey||event.metaKey) && !event.altKey && (book || (mode==='md'&&folder)) && !busy && !saving) {
        if(event.key.toLowerCase()==='f') {
          event.preventDefault();setGotoOpen(false);setFindOpen(true)
          document.querySelector<HTMLInputElement>('.reader-search input')?.select()
        }
        if(event.key.toLowerCase()==='g' && pdf) {event.preventDefault();setFindOpen(false);setFindRequest(null);setGotoValue(String(page));setGotoOpen(true)}
      }
      if(event.altKey && event.key==='ArrowLeft' && history.length) {event.preventDefault();void goBack()}
    }
    const down=(event:PointerEvent)=>{
      if (!(event.target instanceof Element)) return
      if (!event.target.closest('.notes-index')) setNotesOpen(false)
      if (!event.target.closest('.bookmark-menu')) setBookmarksOpen(false)
      if (!event.target.closest('.selection-popover')) clearSelection()
    }
    window.addEventListener('keydown',key)
    window.addEventListener('pointerdown',down)
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',down)}
  },[clearSelection,book,folder,mode,pdf,page,busy,saving,history])

  const topHeadingDepth=headings.reduce((depth,heading)=>Math.min(depth,heading.depth),Infinity)
  const modeRecentFiles=recent.filter(file=>file.kind===mode)
  const filteredNoteQuery=noteQuery.trim().toLocaleLowerCase()
  const noteMatches=threads.flatMap(thread=>{
    const query=filteredNoteQuery
    if(!query) return [{thread,message:thread.messages[0]}]
    const messages=thread.messages.filter(message=>message.body.toLocaleLowerCase().includes(query) ||
      message.attachments.some(attachment=>attachment.name.toLocaleLowerCase().includes(query)))
    return messages.length ? messages.map(message=>({thread,message})) :
      thread.anchor.quote.toLocaleLowerCase().includes(query) ? [{thread,message:thread.messages[0]}] : []
  })
  const panel=!!(active||draft)
  const defaultNoteWidth=windowSize.width<=900 ? 245 : windowSize.width<=1100 ? 285 : 320
  const thumbnails=pdf?Array.from({length:Math.min(pdf.numPages,page+2)-Math.max(1,page-2)+1},(_,i)=>Math.max(1,page-2)+i):[]
  const unlinked=threads.filter(t=>t.anchor.detached)
  const menuWidth=translation?Math.min(370,windowSize.width-24):218
  const menuLeft=selection?cap(selection.x-menuWidth/2,12,windowSize.width-menuWidth-12):0
  const menuTop=selection?cap(selection.y+58>windowSize.height ? selection.above-60 : selection.y+10,12,windowSize.height-(translation?190:52)):0

  return <div className="app">
    <header className="top">
      <div className="identity">
        <div className="mark"><BookOpen size={21}/></div><span>Margin</span>
      </div>
      <div className="mode-switch" aria-label="Chế độ đọc">
        <button type="button" aria-pressed={mode==='pdf'} disabled={busy||saving} onClick={()=>void switchMode('pdf')}>PDF</button>
        <button type="button" aria-pressed={mode==='md'} disabled={busy||saving} onClick={()=>void switchMode('md')}>Markdown</button>
      </div>
      <div className="top-book">{book&&<><FileText size={16}/><span title={activePath??book.name}>{activePath??book.name}</span></>}</div>
      <div className="top-actions">
        <button className="icon" title={dark?'Chuyển sang giao diện sáng':'Chuyển sang giao diện tối'}
          aria-label={dark?'Chuyển sang giao diện sáng':'Chuyển sang giao diện tối'} onClick={()=>setDark(value=>!value)}>
          {dark?<Sun size={18}/>:<Moon size={18}/>}
        </button>
        {book&&<div className="notes-index">
          <button className="icon" title="Tất cả ghi chú" aria-label="Tất cả ghi chú"
            aria-expanded={notesOpen} aria-controls="notes-index-list" onClick={()=>setNotesOpen(open=>!open)}>
            <NotebookTabs size={19}/>
          </button>
          {notesOpen&&<section id="notes-index-list" aria-label="Ghi chú trong sách">
            <h2>Tất cả ghi chú</h2>
            {threads.length>0&&<input className="reader-input" aria-label="Tìm ghi chú" placeholder="Tìm ghi chú và câu trả lời…" value={noteQuery} onChange={event=>setNoteQuery(event.target.value)}/>}
            {!noteMatches.length&&<p className="quiet">{threads.length?'Không tìm thấy ghi chú.':'Sách này chưa có ghi chú.'}</p>}
            {noteMatches.map(({thread,message})=><button className="note-index-item" key={message?.id??thread.id} disabled={saving||busy}
              onClick={()=>openListedNote(thread,noteQuery.trim() ? message?.id : undefined)}>
              <small>{thread.anchor.detached?'Chưa gắn vị trí':thread.anchor.kind==='pdf'?'Trang '+thread.anchor.page:'Đoạn Markdown'}</small>
              <strong>{message?.body || 'Ghi chú có ảnh'}</strong>
              <span>{thread.anchor.quote}</span>
            </button>)}
          </section>}
        </div>}
        {book&&<><button className="action" title="Nhập ghi chú" disabled={busy||saving} onClick={()=>void transfer('import')}><ArrowUpFromLine size={17}/><span>Nhập ghi chú</span></button>
        <button className="action" title="Xuất ghi chú" disabled={busy||saving} onClick={()=>void transfer('export')}><ArrowDownToLine size={17}/><span>Xuất ghi chú</span></button></>}
        {mode==='md'&&<button className="action" title="Mở thư mục" disabled={busy||saving} onClick={()=>void chooseFolder()}><FolderOpen size={17}/><span>Mở thư mục</span></button>}
        <button className="primary action" disabled={busy||saving} onClick={()=>void open()}><FileText size={18}/><span>Mở tệp</span></button>
      </div>
    </header>
    <div className={study?'workspace study-workspace':'workspace'}>
      {nav&&!study&&<aside className="navigation">
        <div className="side-heading"><h2>{mode==='md'?'Thư mục':'Điều hướng'}</h2><button className="icon" title="Thu gọn điều hướng" onClick={()=>setNav(false)}><PanelLeft size={17}/></button></div>
        {mode==='pdf'&&<div className="tabs" aria-label="Điều hướng tài liệu">
          <button className={tab==='toc'?'chosen':''} onClick={()=>setTab('toc')}><ListTree size={15}/>Mục lục</button>
          <button className={tab==='pages'?'chosen':''} disabled={!pdf} onClick={()=>setTab('pages')}><FileText size={15}/>Trang</button>
        </div>}
        <div className="nav-content">
          {mode==='md'&&(folder
            ? <MarkdownTree key={folder.revision} name={folder.name} selected={activePath} disabled={busy||saving}
                openFile={file=>void open(undefined,()=>api().openMarkdownFile(file))}/>
            : <p className="quiet">Mở thư mục để duyệt các tệp Markdown.</p>)}
          {mode==='md'&&headings.length>0&&<h3 className="markdown-toc-label">Mục lục tệp</h3>}
          {tab==='toc'&&visibleHeadings.map(({heading,hasChildren})=>{
            const marked=outlineMarks.has(heading.key)
            const expanded=!collapsedHeadings.has(heading.key)
            const target=heading.target
            const current=pdf&&target===page
            return <div key={heading.key} className={'toc-row'+(marked?' is-marked':'')}
              style={{paddingLeft:Math.min(heading.depth-topHeadingDepth,6)*13}}>
              {hasChildren
                ? <button type="button" className="icon toc-toggle" aria-expanded={expanded}
                    aria-label={'Mục con của '+heading.title} title={expanded?'Thu gọn mục con':'Mở rộng mục con'}
                    onClick={()=>toggleHeading(heading.key)}>
                    {expanded?<ChevronDown size={15} aria-hidden="true"/>:<ChevronRight size={15} aria-hidden="true"/>}
                  </button>
                : <span className="toc-toggle-spacer" aria-hidden="true"/>}
              <button className={'toc-item'+(current?' current':'')+(heading.depth===topHeadingDepth?' toc-major':'')}
                disabled={target===undefined} aria-current={current?'location':undefined}
                onClick={()=>{if(target!==undefined) goHeading(target)}}>
                <span>{heading.title}</span>{pdf&&target!==undefined&&<small>{target}</small>}
              </button>
              <button type="button" className="icon toc-mark" disabled={busy||saving} aria-pressed={marked}
                title={marked?'Bỏ đánh dấu':'Đánh dấu mục quan trọng'}
                aria-label={'Mục quan trọng '+heading.title} onClick={()=>void toggleOutlineMark(heading.key)}>
                <Star size={15} aria-hidden="true"/>
              </button>
            </div>
          })}
          {mode==='pdf'&&tab==='toc'&&!headings.length&&<p className="quiet">{book?'Tài liệu chưa có mục lục.':'Mục lục sẽ hiện khi mở tài liệu.'}</p>}
          {tab==='pages'&&pdf&&thumbnails.map(number=><button className={'thumbnail '+(number===page?'current':'')} key={number} onClick={()=>changePage(number)} aria-label={'Trang '+number}>
            <Thumbnail pdf={pdf} number={number}/><span>{number}</span>
          </button>)}
          {!!unlinked.length&&<div className="unlinked"><h3>Ghi chú chưa gắn</h3>{unlinked.map((t,index)=><button key={t.id} className="toc-item" title={t.anchor.quote} onClick={()=>activate(t)}>Luồng {index+1}</button>)}</div>}
        </div>
        <div className="side-footer">
          <button className="action" onClick={()=>setShelf(!shelf)} aria-expanded={shelf}><BookOpen size={16}/>Tệp gần đây</button>
          {shelf&&<div className="shelf">{modeRecentFiles.length?modeRecentFiles.map(item=><button key={item.id} disabled={busy||saving} title={item.name} onClick={()=>void open(item.id)}>{item.name}</button>):<p className="quiet">Chưa có tệp gần đây.</p>}</div>}
        </div>
      </aside>}
      <div className={panel&&!study?'reader-split with-notes':'reader-split'}>
        <main className="main">
          <div className="reader-tools">
            <div className="reader-label">{!nav&&!study&&<button className="icon" title="Hiện điều hướng" onClick={()=>setNav(true)}><PanelLeft size={18}/></button>}
              {(book||history.length>0)&&<button className="icon" title="Quay lại" disabled={!history.length||busy||saving} onClick={()=>void goBack()}><ChevronLeft size={18}/></button>}
              <span>{book ? (pdf?'Tài liệu PDF':'Tài liệu Markdown') : 'Thư viện cá nhân'}</span>
            </div>
            {book&&<div className="pdf-tools">
              {pdf&&<><button className="icon" title="Trang trước" disabled={page<=1} onClick={()=>changePage(page-1)}><ChevronLeft size={19}/></button>
              <button className="page-number" title="Đến trang (Ctrl+G)" onClick={()=>{setFindOpen(false);setFindRequest(null);setGotoValue(String(page));setGotoOpen(open=>!open)}}>{page} <em>/ {pdf.numPages}</em></button>
              <button className="icon" title="Trang sau" disabled={page>=pdf.numPages} onClick={()=>changePage(page+1)}><ChevronRight size={19}/></button>
              <span className="divider"/></>}
              <button className="icon" title="Thu nhỏ" disabled={zoom<=.5} onClick={()=>changeZoom(zoom-.15)}><Minus size={17}/></button>
              <button className="zoom" title="Về 100%" onClick={()=>changeZoom(1)}>{Math.round(zoom*100)}%</button>
              <button className="icon" title="Phóng to" disabled={zoom>=2.5} onClick={()=>changeZoom(zoom+.15)}><Plus size={17}/></button>
            </div>}
            {(book||(mode==='md'&&folder))&&<div className="reader-actions">
              {pdf&&<button className="icon" title="Học tập" aria-label="Học tập" aria-pressed={study} disabled={busy||saving} onClick={()=>setStudy(value=>!value)}><Columns2 size={18}/></button>}
              <button className="icon" title="Tìm trong tài liệu (Ctrl+F)" onClick={()=>{setGotoOpen(false);setFindOpen(!findOpen);setFindRequest(null)}}><Search size={17}/></button>
              {book&&<><button className="icon" title="Đánh dấu vị trí" disabled={busy||saving} onClick={()=>void addBookmark()}><BookmarkPlus size={17}/></button>
              <div className="bookmark-menu">
                <button className="icon" title="Danh sách đánh dấu" aria-expanded={bookmarksOpen} onClick={()=>setBookmarksOpen(open=>!open)}><BookmarkIcon size={17}/></button>
                {bookmarksOpen&&<section className="bookmark-list" aria-label="Vị trí đã đánh dấu">
                  <h3>Vị trí đã đánh dấu</h3>
                  {!bookmarks.length&&<p className="quiet">Chưa đánh dấu vị trí nào.</p>}
                  {bookmarks.map(mark=><div key={mark.id}>
                    <button type="button" className="note-index-item" onClick={()=>showBookmark(mark)}>
                      <strong>{book.kind==='pdf'?'Trang '+mark.position.page:book.name}</strong>
                      <small>{mark.excerpt || date(mark.created)}</small>
                    </button>
                    <button type="button" className="icon" title="Xóa đánh dấu" onClick={()=>void removeBookmark(mark)}><Trash2 size={15}/></button>
                  </div>)}
                </section>}
              </div></>}
            </div>}
          </div>
          {gotoOpen&&pdf&&<form className="reader-search-bar page-jump" onSubmit={submitPage}>
            <label htmlFor="page-jump">Đến trang</label>
            <input id="page-jump" type="number" min={1} max={pdf.numPages} value={gotoValue} autoFocus
              onFocus={event=>event.target.select()} onChange={event=>setGotoValue(event.target.value)}/>
            <button className="primary action" type="submit">Đi</button>
            <button className="icon" title="Đóng nhảy trang" type="button" onClick={()=>setGotoOpen(false)}><X size={18}/></button>
          </form>}
          {findOpen&&(book||(mode==='md'&&folder))&&<ReaderSearch pdf={pdf} markdown={area.current?.querySelector('.markdown')??null}
            folder={mode==='md'&&!!folder} onHit={jumpToSearch} onFile={openSearchFile}
            onQuery={()=>setFindRequest(null)} onClose={()=>{setFindOpen(false);setFindRequest(null)}}/>}
          <div className="reading-area" ref={area} onScroll={()=>{
            const view=area.current!
            const adjusted=adjustedScroll.current
            adjustedScroll.current=null
            if(adjusted?.top===view.scrollTop && adjusted.left===view.scrollLeft) return
            clearSelection()
            if(!pdf) {persist();return}
            readPdfPosition(view)
          }}>
            {pdf&&layout&&<PdfDocument key={book!.id} pdf={pdf} layout={layout} scroll={pdfScroll} viewportHeight={viewportHeight} zoom={zoom} onMeasure={onMeasure} threads={threads} capture={capture} activate={activate}/>}
            {book?.kind==='md'&&<MdReader key={book.id} source={source} zoom={zoom} threads={threads} capture={capture} activate={activate} headings={setHeadings} navigate={href=>void followMarkdownLink(href)}/>}
            {!book&&<section className="welcome">
              <div className="welcome-icon"><BookOpen size={34} strokeWidth={1.45}/></div>
              <h1>Không gian đọc của bạn</h1>
              <p>{mode==='md'?'Mở thư mục hoặc tệp Markdown để bắt đầu đọc.':'Mở một tài liệu PDF để bắt đầu đọc, dịch và ghi chú.'}</p>
              <button className="primary action" onClick={()=>void (mode==='md' ? chooseFolder() : open())} disabled={busy||saving}>
                <FolderOpen size={18}/>{busy?'Đang mở…':mode==='md'?'Chọn thư mục Markdown':'Mở tài liệu'}
              </button>
              {!!modeRecentFiles.length&&<div className="recent-welcome"><h2>Tệp gần đây</h2>{modeRecentFiles.slice(0,4).map(item=><button key={item.id} disabled={busy} onClick={()=>void open(item.id)}><FileText size={17}/><span>{item.name}</span><ChevronRight size={16}/></button>)}</div>}
            </section>}
          </div>
          {notice&&<div className="toast" role="status"><span>{notice}</span><button className="icon" title="Đóng thông báo" onClick={()=>setNotice('')}><X size={16}/></button></div>}
          {relocating&&<div className="toast relocation" role="status">Chọn đoạn mới rồi bấm Gắn vị trí.<button className="action" onClick={()=>setRelocating(null)}>Hủy</button></div>}
        </main>
        {study&&pdf&&book&&<ResizablePane key="notebook" name="notebook" label="Chỉnh chiều rộng vở học tập" minWidth={260}>
          <StudyNotebookPane key={book.id} id={book.id} page={page} pageCount={pdf.numPages} jump={changePage}/>
        </ResizablePane>}
        {panel&&!study&&<ResizablePane key="notes" name="notes" label="Chỉnh chiều rộng ghi chú" minWidth={220} defaultWidth={defaultNoteWidth}>
          <aside className="thread-panel">
            <div className="thread-title"><div><MessageCircle size={18}/><h2>Ghi chú</h2></div><button className="icon" title="Đóng ghi chú" disabled={saving} onClick={closeNotes}><X size={19}/></button></div>
            {active?.anchor.detached&&<div className="detached-notice"><p>Luồng này chưa có vị trí trong tài liệu.</p><button className="action" onClick={()=>setRelocating(active)}>Chọn lại vị trí</button></div>}
            <div className="messages">
              {!active&&<p className="quiet">Viết ghi chú đầu tiên cho đoạn đã chọn.</p>}
              {active?.messages.map(message=>{
                const parent=active.messages.find(m=>m.id===message.parentMessageId)
                return <div className={'message'+(noteMessage===message.id?' found-message':'')} id={'note-message-'+message.id} key={message.id}>
                  <div className="avatar" aria-hidden="true">{message.author.slice(0,1).toUpperCase()}</div>
                  <div className="message-body">
                    <div className="message-meta"><strong>{message.author}</strong><time dateTime={message.created}>{date(message.created)}</time>{message.edited&&<small>Đã sửa</small>}</div>
                    <div className="bubble">
                      {parent&&<div className="reply-context">Trả lời {parent.author}<small>{parent.body || 'Ảnh đính kèm'}</small></div>}
                      {edit?.message===message.id
                        ? <form className="edit-note" onSubmit={saveEdit}>
                            <textarea aria-label="Sửa nội dung ghi chú" value={edit.body} maxLength={20000} autoFocus
                              onChange={event=>setEdit({message:message.id,body:event.target.value})}/>
                            <button type="submit" className="primary action" disabled={saving||(!edit.body.trim()&&!message.attachments.length)}>Lưu</button>
                            <button type="button" className="action" disabled={saving} onClick={()=>setEdit(null)}>Hủy</button>
                          </form>
                        : message.body&&<div>{message.body}</div>}
                      {message.attachments.map(a=><img key={a.id} src={a.url} alt={a.name}/>)}
                    </div>
                    <div className="message-actions">
                      <button className="reply" disabled={saving} onClick={()=>{setReply(message.id);editor.current?.focus()}}>Trả lời</button>
                      <button className="reply" disabled={busy||saving} onClick={()=>setEdit({message:message.id,body:message.body})}>Sửa</button>
                      <button className="reply delete-message" disabled={busy||saving} onClick={()=>void deleteMessage(message.id)}><Trash2 size={12}/>Xóa</button>
                    </div>
                  </div>
                </div>
              })}
              <div ref={notesEnd}/>
            </div>
            <form className="compose" onSubmit={e=>{e.preventDefault();void save()}}>
              {reply&&<div className="compose-context">Trả lời {active?.messages.find(m=>m.id===reply)?.author}<button type="button" className="icon" title="Hủy trả lời" onClick={()=>setReply(undefined)}><X size={14}/></button></div>}
              <textarea ref={editor} value={body} maxLength={20000} placeholder={reply?'Viết câu trả lời…':'Viết ghi chú…'} aria-label="Nội dung ghi chú" onChange={e=>setBody(e.target.value)} disabled={saving}/>
              {image&&<div className="compose-context"><span>{image.name}</span><button type="button" className="icon" title="Bỏ ảnh" onClick={()=>setImage(null)}><X size={14}/></button></div>}
              <div className="compose-actions">
                <button type="button" className="icon" title="Đính kèm ảnh" disabled={saving} onClick={()=>void api().image().then(result=>{if(result)setImage(result)}).catch(e=>setNotice(messageOf(e)))}><ImagePlus size={18}/></button>
                <button className="primary action" disabled={saving||(!body.trim()&&!image)} type="submit"><Send size={15}/>{saving?'Đang lưu…':'Gửi'}</button>
              </div>
            </form>
          </aside>
        </ResizablePane>}
      </div>
    </div>
    {selection&&<div className="selection-popover" style={{left:menuLeft,top:menuTop,width:menuWidth}}>
      {!translation?<div className="selection-actions">
        <button className="action" onMouseDown={e=>e.preventDefault()} onClick={()=>void translateSelection()}><Languages size={16}/>Dịch</button>
        <button className="action" onMouseDown={e=>e.preventDefault()} onClick={()=>void noteSelection()}><MessageCircle size={16}/>{relocating?'Gắn vị trí':'Ghi chú'}</button>
      </div>:<div className="translation"><div><Languages size={16}/><strong>Tiếng Việt</strong><button className="icon" title="Đóng bản dịch" onClick={clearSelection}><X size={16}/></button></div>
        <p role={translation.status==='error'?'alert':'status'}>{translation.text}</p>
        {translation.status==='error'&&<button className="action" onClick={()=>void translateSelection()}>Thử lại</button>}
      </div>}
    </div>}
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
