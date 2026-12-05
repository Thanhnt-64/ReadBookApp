export type PdfPageSize = {width:number; height:number}
export type PdfPageMeasurement = PdfPageSize & {page:number}
export type Rect = [number, number, number, number]
export type Anchor = {
  kind: 'pdf' | 'md'; version: 1; quote: string; before: string; after: string
  page?: number; rects?: Rect[]; start?: number; end?: number
  color: 0 | 1; detached?: boolean
}
export type Message = {id:string; authorId:string; author:string; body:string; created:string; parentMessageId:string|null; attachments:{id:string; name:string; url:string}[]}
export type Thread = {id:string; anchorId:string; anchor:Anchor; messages:Message[]}
export type DirectoryEntry={name:string;path:string;kind:'directory'|'file'}
export type Book = {id:string; name:string; kind:'pdf'|'md'; position:{page:number; scroll:number; zoom:number; offset?:number}; data:Uint8Array; threads:Thread[]; pdfSizes?:PdfPageMeasurement[]; workspacePath?:string}
export type Draft = {token:string; name:string}
export interface MarginApi {
  open(id?:string,kind?:Book['kind']): Promise<Book|null>
  chooseMarkdownFolder():Promise<{name:string;currentPath?:string}|null>
  markdownEntries(path:string):Promise<DirectoryEntry[]>
  openMarkdownFile(path:string):Promise<Book>
  openMarkdownLink(href:string):Promise<{book:Book|null;fragment?:string}>
  recent(): Promise<{id:string; name:string; kind:Book['kind']}[]>
  position(id:string, position:Book['position']):Promise<void>
  flushPosition(id:string, position:Book['position']):boolean
  save(input:{id:string; thread?:string; anchor?:Anchor; parent?:string; body:string; image?:string}):Promise<Thread>
  deleteMessage(id:string,thread:string,message:string):Promise<{deleted:false}|{deleted:true;thread:Thread|null}>
  savePdfSizes(id:string,sizes:PdfPageMeasurement[]):Promise<void>
  image():Promise<Draft|null>
  translate(text:string):Promise<string>
  exportNotes(id:string):Promise<boolean>
  importNotes(id:string):Promise<Thread[]|null>
  attach(id:string, thread:string, anchor:Anchor):Promise<Thread>
}
declare global { interface Window { margin:MarginApi } }
