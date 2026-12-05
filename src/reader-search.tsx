import {useEffect,useRef,useState} from 'react'
import {ChevronDown,ChevronUp,X} from 'lucide-react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import type {WorkspaceMatch} from './types'

export type SearchHit={page?:number;index:number}
export function findText(text:string,query:string) {
  if(!query) return []
  const escaped=query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const matches:{start:number;end:number}[]=[]
  for(const match of text.matchAll(new RegExp(escaped,'giu'))) {
    matches.push({start:match.index,end:match.index+match[0].length})
    if(matches.length===10000) break
  }
  return matches
}

export function ReaderSearch({pdf,markdown,folder,onHit,onFile,onClose,onQuery}:{
  pdf:PDFDocumentProxy|null;markdown:HTMLElement|null;folder:boolean
  onHit:(hit:SearchHit,query:string)=>void
  onFile:(file:WorkspaceMatch,query:string)=>void
  onClose:()=>void
  onQuery:()=>void
}) {
  const [query,setQuery]=useState('')
  const [workspace,setWorkspace]=useState(()=>folder&&!markdown)
  const [hits,setHits]=useState<SearchHit[]>([])
  const [files,setFiles]=useState<WorkspaceMatch[]>([])
  const [current,setCurrent]=useState(-1)
  const [searching,setSearching]=useState(false)
  const [limited,setLimited]=useState(false)
  const [failed,setFailed]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const term=query.trim()
  useEffect(()=>{input.current?.focus()},[])
  useEffect(()=>{
    let cancelled=false
    setHits([]);setFiles([]);setCurrent(-1);setLimited(false);setFailed(false)
    setSearching(Boolean(term))
    if(!term) return
    const timer=setTimeout(async()=>{
      try {
        if(workspace && folder) {
          const result=await window.margin.searchMarkdown(term)
          if(!cancelled) {setFiles(result.files);setLimited(result.limited)}
        } else if(pdf) {
          let found=0
          for(let start=1;start<=pdf.numPages && !cancelled;start+=8) {
            const pages=Array.from({length:Math.min(8,pdf.numPages-start+1)},(_,i)=>start+i)
            const batch=await Promise.all(pages.map(async page=>{
              const proxy=await pdf.getPage(page)
              const content=await proxy.getTextContent()
              const text=content.items.map(item=>'str' in item ? item.str+(item.hasEOL?' ':'') : '').join('')
              return findText(text,term).map((_,index)=>({page,index}))
            }))
            if(cancelled) return
            const remaining=10000-found
            const part=batch.flat()
            setHits(previous=>[...previous,...part.slice(0,remaining)])
            found+=part.length
            if(found>=10000) {setLimited(true);break}
            await new Promise(resolve=>setTimeout(resolve,0))
          }
        } else {
          const matches=findText(markdown?.textContent ?? '',term)
          setHits(matches.map((_,index)=>({index})))
          setLimited(matches.length===10000)
        }
      } catch {if(!cancelled) setFailed(true)}
      finally {if(!cancelled) setSearching(false)}
    },160)
    return ()=>{cancelled=true;clearTimeout(timer)}
  },[term,workspace,folder,pdf,markdown])
  function move(step:number) {
    if(!hits.length) return
    const next=current<0 && step<0 ? hits.length-1 : (current+step+hits.length)%hits.length
    setCurrent(next)
    onHit(hits[next],term)
  }
  return <section className="reader-search" aria-label="Tìm trong tài liệu">
    <form className="reader-search-bar" onSubmit={event=>{event.preventDefault();move(1)}}>
      <input ref={input} aria-label="Từ khóa tìm kiếm" placeholder="Tìm từ hoặc cụm từ…" value={query} maxLength={200}
        onChange={event=>{setQuery(event.target.value);onQuery()}}
        onKeyDown={event=>{if(event.key==='Enter' && event.shiftKey){event.preventDefault();move(-1)}}}/>
      {folder&&<label className="search-scope"><input type="checkbox" checked={workspace}
        onChange={event=>{setWorkspace(event.target.checked);onQuery()}}/>Cả thư mục</label>}
      {!workspace&&<>
        <button type="button" className="icon" title="Kết quả trước" disabled={!hits.length} onClick={()=>move(-1)}><ChevronUp size={18}/></button>
        <button type="submit" className="icon" title="Kết quả sau" disabled={!hits.length}><ChevronDown size={18}/></button>
      </>}
      <button type="button" className="icon" title="Đóng tìm kiếm" onClick={onClose}><X size={18}/></button>
    </form>
    <div className="search-status" role="status">
      {term&&(failed?'Không đọc được kết quả tìm kiếm.':workspace
        ? (searching?'Đang tìm…':files.length+' tệp khớp'+(limited?' · Có giới hạn kết quả':''))
        : (current>=0?(current+1)+' / ':'')+hits.length+' kết quả'+(searching?' · Đang tìm…':limited?' · Đã đạt giới hạn':''))}
    </div>
    {workspace&&!!files.length&&<div className="search-files">
      {files.map(file=><button type="button" key={file.path} onClick={()=>onFile(file,term)}>
        <strong>{file.path}</strong><span>{file.excerpt}</span>
      </button>)}
    </div>}
  </section>
}
