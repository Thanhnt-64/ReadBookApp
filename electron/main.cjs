const {app, BrowserWindow, dialog, ipcMain, session} = require('electron')
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {Store,check,imageType,readBounded,IMAGE_LIMIT} = require('./store.cjs')
const {translate} = require('./translate.cjs')

app.name = 'Margin'
if (process.env.MARGIN_DATA_DIR) app.setPath('userData',path.resolve(process.env.MARGIN_DATA_DIR))
if (!app.requestSingleInstanceLock()) app.quit()

let win
let store
const drafts = new Map()

function handle(name, action) {
  ipcMain.handle('margin:'+name, (event,...args)=>{
    check(win && event.senderFrame === win.webContents.mainFrame,'Yêu cầu IPC không hợp lệ.')
    return action(...args)
  })
}

function createWindow() {
  win = new BrowserWindow({
    width:1360,height:900,minWidth:720,minHeight:520,backgroundColor:'#f7f4ea',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,spellcheck:false}
  })
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',event=>event.preventDefault())
  win.webContents.on('will-attach-webview',event=>event.preventDefault())
  win.on('closed',()=>{win=null; drafts.clear()})
  win.loadFile(path.join(__dirname,'../dist/index.html'))
}

app.whenReady().then(()=>{
  store = new Store(app.getPath('userData'))
  session.defaultSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false))
  session.defaultSession.setPermissionCheckHandler(()=>false)
  // No network access from the reading window. Translation uses main-process fetch.
  session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:/^(https?|wss?):/i.test(details.url)}))
  handle('open',async id=>{
    if (id !== undefined) return store.open(store.doc(id).path)
    const chosen = await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'PDF và Markdown',extensions:['pdf','md']}]})
    return chosen.canceled ? null : store.open(chosen.filePaths[0])
  })
  handle('recent',()=>store.all('SELECT id,name FROM document ORDER BY opened DESC LIMIT 12'))
  handle('position',(id,position)=>store.position(id,position))
  ipcMain.on('margin:flush-position',(event,id,position)=>{
    try {
      check(win && event.senderFrame === win.webContents.mainFrame)
      store.position(id,position)
      event.returnValue=true
    } catch {
      event.returnValue=false
    }
  })
  handle('save-pdf-sizes',(id,sizes)=>store.savePdfSizes(id,sizes))
  handle('image',async ()=>{
    const chosen = await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Ảnh',extensions:['png','jpg','jpeg','webp']}]})
    if (chosen.canceled) return null
    const file = chosen.filePaths[0]
    const bytes = readBounded(file,IMAGE_LIMIT)
    imageType(bytes)
    const token = randomUUID()
    const name = path.basename(file)
    if (drafts.size >= 8) drafts.delete(drafts.keys().next().value)
    drafts.set(token,{bytes,name})
    return {token,name}
  })
  handle('save',input=>{
    check(input && (input.image === undefined || drafts.has(input.image)),'Ảnh nháp đã hết hạn.')
    const result = store.save(input,drafts.get(input.image))
    drafts.delete(input.image)
    return result
  })
  handle('delete-message',async(id,thread,message)=>{
    store.messageForDelete(id,thread,message)
    const {response}=await dialog.showMessageBox(win,{type:'warning',buttons:['Hủy','Xóa'],defaultId:0,cancelId:0,
      message:'Xóa tin nhắn này?',detail:'Ảnh đính kèm của tin nhắn sẽ bị xóa. Các câu trả lời sẽ được giữ lại.'})
    return response===1 ? {deleted:true,thread:store.deleteMessage(id,thread,message)} : {deleted:false}
  })
  handle('attach',(id,thread,anchor)=>store.attach(id,thread,anchor))
  handle('translate',translate)
  handle('export',async id=>{
    const doc = store.doc(id)
    const chosen = await dialog.showSaveDialog(win,{defaultPath:doc.name.replace(/\.[^.]+$/,'')+'.margin-notes.zip',
      filters:[{name:'Gói ghi chú Margin',extensions:['zip']}]})
    if (chosen.canceled) return false
    const dest = chosen.filePath.endsWith('.margin-notes.zip') ? chosen.filePath : chosen.filePath.replace(/\.zip$/i,'')+'.margin-notes.zip'
    const temporary = dest+'.'+randomUUID()+'.tmp'
    try {
      fs.writeFileSync(temporary,store.export(id),{flag:'wx'})
      fs.renameSync(temporary,dest)
    } finally { fs.rmSync(temporary,{force:true}) }
    return true
  })
  handle('import',async id=>{
    store.doc(id)
    const chosen = await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Gói ghi chú Margin',extensions:['zip']}]})
    if (chosen.canceled) return null
    const incoming = store.prepareImport(chosen.filePaths[0],id)
    if (incoming.mismatch) {
      const {response} = await dialog.showMessageBox(win,{type:'question',buttons:['Hủy','Nhập sang phiên bản này'],defaultId:0,cancelId:0,
        message:'SHA-256 của sách khác với gói ghi chú.',detail:'Margin sẽ tìm lại đoạn có trích dẫn và ngữ cảnh khớp duy nhất. Bạn có thể chọn lại vị trí cho các đoạn chưa gắn.'})
      if (response !== 1) return null
    }
    return store.import(id,incoming)
  })
  createWindow()
  app.on('activate',()=>{if (!win) createWindow()})
})
app.on('second-instance',()=>{if (win) {if(win.isMinimized()) win.restore(); win.focus()}})
app.on('window-all-closed',()=>{if (process.platform !== 'darwin') app.quit()})
