const {contextBridge,ipcRenderer} = require('electron')
const invoke = (action,...args) => ipcRenderer.invoke('margin:'+action,...args)
contextBridge.exposeInMainWorld('margin',{
  open:(id,kind)=>invoke('open',id,kind),
  chooseMarkdownFolder:()=>invoke('choose-markdown-folder'),
  markdownEntries:path=>invoke('markdown-entries',path),
  openMarkdownFile:path=>invoke('open-markdown-file',path),
  openMarkdownLink:href=>invoke('open-markdown-link',href),
  searchMarkdown:query=>invoke('search-markdown',query),
  addBookmark:(id,position,excerpt)=>invoke('add-bookmark',id,position,excerpt),
  deleteBookmark:(id,bookmark)=>invoke('delete-bookmark',id,bookmark),
  editMessage:(id,thread,message,body)=>invoke('edit-message',id,thread,message,body),
  recent:()=>invoke('recent'),
  position:(id,p)=>invoke('position',id,p),
  flushPosition:(id,p)=>ipcRenderer.sendSync('margin:flush-position',id,p),
  save:input=>invoke('save',input),
  deleteMessage:(id,thread,message)=>invoke('delete-message',id,thread,message),
  savePdfSizes:(id,sizes)=>invoke('save-pdf-sizes',id,sizes),
  image:()=>invoke('image'),
  translate:text=>invoke('translate',text),
  exportNotes:id=>invoke('export',id),
  importNotes:id=>invoke('import',id),
  attach:(id,thread,anchor)=>invoke('attach',id,thread,anchor)
})
