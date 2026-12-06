import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Bold,Italic,Link,List,ListOrdered,Redo2,Undo2} from 'lucide-react'
import type {StudyBlock,StudyNotebook,StudyRun} from './types'
import {messageOf} from './reader'

const pageReference=/^margin_pdf_([a-f0-9]{64})_([1-9][0-9]{0,8})$/
const blockTags=['p','div','h1','h2','h3','h4','h5','h6','ol','ul','li','table','tr','section']
function readRuns(node:Node,format:Pick<StudyRun,'bold'|'italic'>={}):StudyRun[] {
  if(node.nodeType===Node.TEXT_NODE) {
    const text=node.textContent ?? ''
    return text ? [{text,...format}] : []
  }
  if(!(node instanceof HTMLElement) || ['script','style','img','iframe'].includes(node.localName)) return []
  if(node.localName==='br') return [{text:'\n',...format}]
  const rawRef=node.dataset.ref ?? node.getAttribute('href')?.replace(/^#/,'')
  if(rawRef && pageReference.test(rawRef)) return [{text:node.textContent ?? '',ref:rawRef}]
  const bold=format.bold||['b','strong'].includes(node.localName)||node.style.fontWeight==='bold'||Number(node.style.fontWeight)>=600
  const italic=format.italic||['i','em'].includes(node.localName)||node.style.fontStyle==='italic'
  return [...node.childNodes].flatMap(child=>readRuns(child,{bold:Boolean(bold),italic:Boolean(italic)}))
}

function readBlocks(root:HTMLElement|DocumentFragment):StudyBlock[] {
  const result:StudyBlock[]=[]
  let inline:StudyRun[]=[]
  function flush() {
    if(inline.length) result.push({kind:'p',lines:[inline]})
    inline=[]
  }
  for(const child of root.childNodes) {
    if(!(child instanceof HTMLElement) || !blockTags.includes(child.localName)) {
      if(child.nodeType!==Node.TEXT_NODE || child.textContent?.trim() || inline.length) inline.push(...readRuns(child))
      continue
    }
    flush()
    const tag=child.localName
    if(tag==='ul'||tag==='ol') {
      result.push({kind:tag,lines:[...child.children].filter(item=>item.localName==='li').map(item=>readRuns(item))})
    } else if([...child.children].some(item=>blockTags.includes(item.localName))) {
      result.push(...readBlocks(child))
    } else {
      const line=readRuns(child)
      result.push({kind:tag==='h1'?'h1':tag.startsWith('h')?'h2':'p',lines:[line.length===1&&line[0].text==='\n'?[]:line]})
    }
  }
  flush()
  return result
}

function appendRuns(block:HTMLElement,runs:StudyRun[],hash:string) {
  for(const run of runs) {
    if(run.ref) {
      const link=document.createElement('span')
      link.dataset.ref=run.ref
      link.contentEditable='false'
      link.className='study-page-ref'
      link.setAttribute('role','button')
      link.tabIndex=0
      const linked=pageReference.exec(run.ref)?.[1]===hash
      link.textContent=run.text
      link.setAttribute('aria-label',linked ? run.text : run.text+' · Chưa liên kết')
      if(!linked) link.classList.add('unlinked-ref')
      block.append(link)
      continue
    }
    let target=block
    for(const tag of [...(run.bold?['strong']:[]),...(run.italic?['em']:[])]) {
      const node=document.createElement(tag)
      target.append(node)
      target=node
    }
    run.text.split('\n').forEach((part,index)=>{
      if(index) target.append(document.createElement('br'))
      target.append(part)
    })
  }
  if(!block.hasChildNodes()) block.append(document.createElement('br'))
}

function writeBlocks(editor:HTMLElement,blocks:StudyBlock[],hash:string) {
  const fragment=document.createDocumentFragment()
  for(const {kind,lines} of blocks) {
    if(kind==='ul'||kind==='ol') {
      const list=document.createElement(kind)
      for(const line of lines) {
        const item=document.createElement('li')
        appendRuns(item,line,hash)
        list.append(item)
      }
      fragment.append(list)
    } else {
      for(const line of lines) {
        const block=document.createElement(kind)
        appendRuns(block,line,hash)
        fragment.append(block)
      }
    }
  }
  editor.replaceChildren(fragment)
}

export function StudyNotebookPane({id,page,pageCount,jump}:{id:string;page:number;pageCount:number;jump:(page:number)=>void}) {
  const editor=useRef<HTMLElement>(null)
  const selection=useRef<Range>(null)
  const pending=useRef<StudyBlock[]|null>(null)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const [notebook,setNotebook]=useState<StudyNotebook|null>(null)
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const [rebind,setRebind]=useState<HTMLElement|null>(null)

  function flush(replace=false) {
    clearTimeout(timer.current)
    if(!pending.current) return true
    const result=window.margin.saveStudy(id,pending.current,replace)
    if(!result.ok) {setStatus(result.message);return false}
    pending.current=null
    setStatus('Đã lưu')
    return true
  }
  useEffect(()=>{
    let cancelled=false
    window.margin.study(id).then(data=>{if(!cancelled) setNotebook(data)})
      .catch(error=>{if(!cancelled) setStatus(messageOf(error))})
    const close=()=>{flush()}
    window.addEventListener('beforeunload',close)
    return ()=>{cancelled=true;flush();window.removeEventListener('beforeunload',close)}
  },[id])
  useLayoutEffect(()=>{
    if(notebook && editor.current) {
      selection.current=null
      setRebind(null)
      writeBlocks(editor.current,notebook.blocks,notebook.hash)
    }
  },[notebook])

  function changed() {
    if(!editor.current) return
    pending.current=readBlocks(editor.current)
    setStatus('Đang lưu…')
    clearTimeout(timer.current)
    timer.current=setTimeout(()=>flush(),250)
  }
  function rememberSelection() {
    const current=window.getSelection()
    if(current?.rangeCount && editor.current?.contains(current.getRangeAt(0).commonAncestorContainer)) {
      selection.current=current.getRangeAt(0).cloneRange()
    }
  }
  function format(command:string,value?:string) {
    const field=editor.current
    if(!field || busy) return
    field.focus()
    if(selection.current && field.contains(selection.current.commonAncestorContainer)) {
      const current=window.getSelection()
      current?.removeAllRanges()
      current?.addRange(selection.current)
    }
    document.execCommand(command,false,value)
    rememberSelection()
    changed()
  }
  function insertPage() {
    if(!notebook) return
    const ref='margin_pdf_'+notebook.hash+'_'+page
    format('insertHTML','<span class="study-page-ref" contenteditable="false" role="button" tabindex="0" data-ref="'+ref+'">Trang '+page+'</span>&nbsp;')
  }
  function followReference(target:EventTarget|null) {
    const link=target instanceof HTMLElement ? target.closest<HTMLElement>('[data-ref]') : null
    const ref=pageReference.exec(link?.dataset.ref ?? '')
    if(!link || !ref || busy) return
    const number=Number(ref[2])
    if(ref[1]===notebook?.hash && number<=pageCount) {
      setRebind(null)
      jump(number)
    } else {
      setRebind(link)
      setStatus('Tham chiếu này chưa liên kết với PDF đang mở.')
    }
  }
  function rebindPage() {
    if(!rebind || !notebook || !editor.current?.contains(rebind)) return
    rebind.dataset.ref='margin_pdf_'+notebook.hash+'_'+page
    rebind.textContent='Trang '+page
    rebind.setAttribute('aria-label','Trang '+page)
    rebind.classList.remove('unlinked-ref')
    setRebind(null)
    changed()
  }
  async function transfer(action:'import'|'export'|'restore') {
    if(!notebook || busy || !flush()) return
    setBusy(true)
    try {
      if(action==='export') {
        if(await window.margin.exportStudy(id)) setStatus('Đã xuất '+notebook.name)
      } else if(action==='restore') {
        setNotebook(await window.margin.restoreStudy(id))
        setStatus('Đã khôi phục vở')
      } else {
        const html=await window.margin.importStudy(id)
        if(html===null) return
        const template=document.createElement('template')
        template.innerHTML=html
        const blocks=readBlocks(template.content)
        const result=window.margin.saveStudy(id,blocks,true)
        if(!result.ok) throw Error(result.message)
        setNotebook(await window.margin.study(id))
        setStatus('Đã nhập vở')
      }
    } catch(error) {setStatus(messageOf(error))}
    finally {setBusy(false)}
  }
  return <section className="study-notebook" aria-label="Vở học tập">
    <header className="study-title">
      <strong title={notebook?.name}>{notebook?.name ?? 'Vở học tập'}</strong>
      <button className="action" disabled={!notebook||busy} onClick={()=>void transfer('import')}>Nhập Word</button>
      <button className="action" disabled={!notebook||busy} onClick={()=>void transfer('export')}>Xuất Word</button>
    </header>
    <div className="study-tools" aria-label="Định dạng vở học tập"
      onMouseDown={event=>{rememberSelection();if((event.target as HTMLElement).closest('button'))event.preventDefault()}}>
      <select aria-label="Kiểu đoạn" disabled={!notebook||busy} defaultValue=""
        onChange={event=>{format('formatBlock',event.target.value);event.target.value=''}}>
        <option value="" disabled>Kiểu đoạn</option>
        <option value="p">Văn bản</option><option value="h1">Tiêu đề 1</option><option value="h2">Tiêu đề 2</option>
      </select>
      <button className="icon" title="In đậm" disabled={!notebook||busy} onClick={()=>format('bold')}><Bold size={16}/></button>
      <button className="icon" title="In nghiêng" disabled={!notebook||busy} onClick={()=>format('italic')}><Italic size={16}/></button>
      <button className="icon" title="Gạch đầu dòng" disabled={!notebook||busy} onClick={()=>format('insertUnorderedList')}><List size={16}/></button>
      <button className="icon" title="Danh sách đánh số" disabled={!notebook||busy} onClick={()=>format('insertOrderedList')}><ListOrdered size={16}/></button>
      <button className="icon" title="Hoàn tác" disabled={!notebook||busy} onClick={()=>format('undo')}><Undo2 size={16}/></button>
      <button className="icon" title="Làm lại" disabled={!notebook||busy} onClick={()=>format('redo')}><Redo2 size={16}/></button>
      <button className="action" disabled={!notebook||busy} onClick={insertPage}><Link size={15}/> Chèn trang PDF</button>
    </div>
    <div className="study-scroll">
      <article ref={editor} className="study-editor paper" role="textbox" aria-label="Nội dung vở học tập" aria-multiline="true"
        contentEditable={Boolean(notebook&&!busy)} suppressContentEditableWarning
        onInput={()=>{rememberSelection();changed()}} onKeyUp={rememberSelection} onPointerUp={rememberSelection}
        onPaste={event=>{event.preventDefault();format('insertText',event.clipboardData.getData('text/plain'))}}
        onClick={event=>followReference(event.target)}
        onKeyDown={event=>{
          if((event.key==='Enter'||event.key===' ') && event.target instanceof HTMLElement && event.target.dataset.ref) {
            event.preventDefault()
            followReference(event.target)
          }
        }}/>
    </div>
    <footer className="study-footer">
      <span role="status">{status || (notebook?'Tự lưu trên máy':'Đang mở vở…')}</span>
      {rebind&&<button className="action" disabled={busy} onClick={rebindPage}>Gắn lại vào trang {page}</button>}
      {notebook?.hasBackup&&<button className="action" disabled={busy} onClick={()=>void transfer('restore')}>Khôi phục vở trước</button>}
    </footer>
  </section>
}
