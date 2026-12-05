import type {PdfPageSize} from './types'

const pageGap=22
// Chromium limits element heights. Scale the scrollbar of very long books
// while keeping the visible page and text layer at the requested zoom.
const maxScrollHeight=24_000_000

export function pdfLayout(count:number, fallback:PdfPageSize, sizes:ReadonlyMap<number,PdfPageSize>, zoom:number, viewportHeight:number) {
  let delta=0
  let width=fallback.width
  const corrections=[...sizes].sort(([a],[b])=>a-b).map(([page,size])=>{
    delta+=size.height-fallback.height
    width=Math.max(width,size.width)
    return {page,delta}
  })
  function top(page:number) {
    let start=0,end=corrections.length
    while(start<end) {
      const middle=(start+end)>>>1
      if(corrections[middle].page<page) start=middle+1
      else end=middle
    }
    return (page-1)*(fallback.height*zoom+pageGap)+(corrections[start-1]?.delta ?? 0)*zoom
  }
  const size=(page:number)=>sizes.get(page) ?? fallback
  const logicalHeight=top(count)+Math.max(size(count).height*zoom,viewportHeight)
  const height=Math.min(logicalHeight,maxScrollHeight)
  const scale=height===logicalHeight ? 1 : (logicalHeight-viewportHeight)/(height-viewportHeight)
  function pageAt(y:number) {
    let first=1,last=count
    while(first<last) {
      const middle=Math.ceil((first+last)/2)
      if(top(middle)<=y)first=middle
      else last=middle-1
    }
    return first
  }
  function position(physicalScroll:number) {
    const logical=physicalScroll*scale
    const page=pageAt(logical)
    return {page,scroll:Math.max(0,logical-top(page))}
  }
  function scrollTo(page:number,offset:number) {
    const limit=page===count ? logicalHeight-top(page) : top(page+1)-top(page)
    const start=top(page)/scale
    const distance=Math.min(offset,Math.max(0,limit-scale))/scale
    return Math.max(Math.ceil(start),Math.round(start+distance))
  }
  return {height,width:width*zoom,scale,top,size,pageAt,position,scrollTo}
}
