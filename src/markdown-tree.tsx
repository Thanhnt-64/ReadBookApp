import {useEffect,useState} from 'react'
import {FileText,Folder} from 'lucide-react'
import type {DirectoryEntry} from './types'

type Props={selected?:string; disabled:boolean; openFile:(path:string)=>void}

function Entries({path,selected,disabled,openFile}:Props&{path:string}) {
  const [entries,setEntries]=useState<DirectoryEntry[]>([])
  const [error,setError]=useState(false)
  const [loading,setLoading]=useState(true)
  useEffect(()=>{
    let cancelled=false
    window.margin.markdownEntries(path).then(items=>{
      if(!cancelled) setEntries(items)
    }).catch(()=>{
      if(!cancelled) setError(true)
    }).finally(()=>{
      if(!cancelled) setLoading(false)
    })
    return ()=>{cancelled=true}
  },[path])
  if(error) return <p className="quiet">Không mở được thư mục.</p>
  if(loading) return <p className="quiet">Đang đọc thư mục…</p>
  if(!entries.length) return <p className="quiet">Thư mục trống.</p>
  return <ul>{entries.map(entry=><li key={entry.path}>
    {entry.kind==='directory'
      ? <Directory entry={entry} selected={selected} disabled={disabled} openFile={openFile}/>
      : <button className="tree-file" aria-current={selected===entry.path ? 'page' : undefined} disabled={disabled}
        title={entry.name} onClick={()=>openFile(entry.path)}><FileText size={15}/><span>{entry.name}</span></button>}
  </li>)}</ul>
}

function Directory({entry,selected,disabled,openFile}:Props&{entry:DirectoryEntry}) {
  const containsSelection=Boolean(selected?.startsWith(entry.path+'/'))
  const [open,setOpen]=useState(containsSelection)
  useEffect(()=>{if(containsSelection) setOpen(true)},[containsSelection,selected])
  return <details open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary title={entry.name}><Folder size={15}/> <span>{entry.name}</span></summary>
    {open&&<Entries path={entry.path} selected={selected} disabled={disabled} openFile={openFile}/>}
  </details>
}

export function MarkdownTree({name,...props}:Props&{name:string}) {
  return <div className="markdown-tree" aria-label="Cây thư mục Markdown">
    <h3 title={name}>{name}</h3>
    <Entries path="" {...props}/>
  </div>
}
