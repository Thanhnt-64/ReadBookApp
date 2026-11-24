import type { Anchor, Thread } from './types'

export function textNodes(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.length) nodes.push(node)
  }
  return nodes
}

export function rangeAt(root: HTMLElement,start:number,end:number) {
  const range=document.createRange()
  let offset=0, started=false
  for (const node of textNodes(root)) {
    const limit=offset+node.length
    if (!started && start < limit) {
      range.setStart(node,start-offset)
      started=true
    }
    if (started && end<=limit) {
      range.setEnd(node,end-offset)
      return range
    }
    offset=limit
  }
  return null
}

export function interval(root:HTMLElement, range:Range) {
  const before=document.createRange()
  before.selectNodeContents(root)
  before.setEnd(range.startContainer,range.startOffset)
  const start=before.toString().length
  return {start,end:start+range.toString().length}
}

export function mdAnchor(root:HTMLElement,range:Range):Anchor {
  const {start,end}=interval(root,range)
  const text=root.textContent ?? ''
  return {kind:'md',version:1,quote:text.slice(start,end),before:text.slice(Math.max(0,start-80),start),
    after:text.slice(end,end+80),start,end,color:0}
}

export function uniqueMatches(text:string,anchor:Anchor) {
  const matches:number[]=[]
  const before=anchor.before.slice(-32)
  const after=anchor.after.slice(0,32)
  for (let i=text.indexOf(anchor.quote);i>=0;i=text.indexOf(anchor.quote,i+1)) {
    const end=i+anchor.quote.length
    if (text.slice(Math.max(0,i-before.length),i)===before && text.slice(end,end+after.length)===after) matches.push(i)
    if (matches.length>1) break
  }
  return matches
}

export function sameAnchor(a:Anchor,b:Anchor) {
  if (a.detached || b.detached || a.kind!==b.kind || a.quote!==b.quote) return false
  if (a.kind==='md') return a.start===b.start && a.end===b.end
  return a.page===b.page && a.rects?.length===b.rects?.length &&
    a.rects?.every((rect,i)=>rect.every((v,j)=>Math.abs(v-b.rects![i][j])<1.5))
}

export function nextColor(anchor:Anchor,threads:Thread[]):0|1 {
  const neighbors=threads.filter(t=>!t.anchor.detached && t.anchor.kind===anchor.kind && t.anchor.page===anchor.page)
  if (!neighbors.length) return 0
  const distance=(other:Anchor)=>{
    if (anchor.kind==='md') return Math.min(Math.abs(anchor.start!-other.end!),Math.abs(other.start!-anchor.end!))
    const first=anchor.rects![0], last=anchor.rects!.at(-1)!
    const otherFirst=other.rects![0], otherLast=other.rects!.at(-1)!
    return Math.min(Math.hypot(first[0]-otherLast[2],first[1]-otherLast[1]),
      Math.hypot(otherFirst[0]-last[2],otherFirst[1]-last[1]))
  }
  const nearest=neighbors.reduce((a,b)=>distance(a.anchor)<=distance(b.anchor)?a:b)
  return nearest.anchor.color===0?1:0
}
