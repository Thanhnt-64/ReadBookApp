import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'

const minReaderWidth=320

type Props={
  name:'notes'|'notebook'
  label:string
  minWidth:number
  defaultWidth?:number
  children:ReactNode
}

export function ResizablePane({name,label,minWidth,defaultWidth,children}:Props) {
  const preference='margin-pane-width-'+name
  const [preferred,setPreferred]=useState(()=>{
    const stored=Number(localStorage.getItem(preference))
    return Number.isFinite(stored)&&stored>0 ? stored : undefined
  })
  const [available,setAvailable]=useState(0)
  const pane=useRef<HTMLDivElement>(null)
  const drag=useRef<{id:number;x:number;width:number}|null>(null)

  useLayoutEffect(()=>{
    const split=pane.current?.parentElement
    if(!split) return
    const measure=()=>setAvailable(split.clientWidth)
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(split)
    return ()=>observer.disconnect()
  },[])

  useEffect(()=>{
    if(preferred!==undefined) localStorage.setItem(preference,String(preferred))
  },[preference,preferred])

  const maxWidth=Math.max(minWidth,available-minReaderWidth)
  const bound=(width:number)=>Math.min(maxWidth,Math.max(minWidth,Math.round(width)))
  const width=bound(preferred ?? defaultWidth ?? available/2)
  const paneId='margin-pane-'+name

  return <div id={paneId} className="resizable-pane" ref={pane} style={{
    minWidth,maxWidth:`calc(100% - ${minReaderWidth}px)`,
    width:available ? width : preferred ?? defaultWidth ?? '50%'
  }}>
    <div className="pane-divider" role="separator" tabIndex={0} aria-label={label}
      aria-controls={paneId} aria-orientation="vertical" aria-valuemin={minWidth}
      aria-valuemax={maxWidth} aria-valuenow={width} title={label}
      onPointerDown={event=>{
        if(event.button!==0 || drag.current) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current={id:event.pointerId,x:event.clientX,width}
      }}
      onPointerMove={event=>{
        const start=drag.current
        if(start?.id===event.pointerId) setPreferred(bound(start.width+start.x-event.clientX))
      }}
      onLostPointerCapture={event=>{
        if(drag.current?.id===event.pointerId) drag.current=null
      }}
      onKeyDown={event=>{
        const steps={ArrowLeft:24,ArrowRight:-24}
        if(event.key==='ArrowLeft'||event.key==='ArrowRight') setPreferred(bound(width+steps[event.key]))
        else if(event.key==='Home') setPreferred(minWidth)
        else if(event.key==='End') setPreferred(maxWidth)
        else return
        event.preventDefault()
      }}/>
    {children}
  </div>
}
