const {checkStudy}=require('./study-document.cjs')
const {DatabaseSync} = require('node:sqlite')
const {randomUUID, createHash} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {zipSync, unzipSync, strToU8, strFromU8} = require('fflate')

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const string = (value, limit) => typeof value === 'string' && value.length <= limit
const natural = value => Number.isSafeInteger(value) && value >= 0
const check = (ok, message = 'Dữ liệu không hợp lệ.') => { if (!ok) throw Error(message) }
const IMAGE_LIMIT = 10 * 1024 * 1024
const ARCHIVE_LIMIT = 100 * 1024 * 1024

function imageType(bytes) {
  if (bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a') return 'png'
  if (bytes.subarray(0,3).toString('hex') === 'ffd8ff') return 'jpeg'
  if (bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP') return 'webp'
  throw Error('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WebP.')
}

function anchorCheck(a,kind) {
  check(a && a.kind === kind && a.version === 1 && string(a.quote,16000) && a.quote.trim() &&
    string(a.before,100) && string(a.after,100) && [0,1].includes(a.color) &&
    (a.detached === undefined || typeof a.detached === 'boolean'))
  if (kind === 'md') check(natural(a.start) && natural(a.end) && a.end > a.start)
  else check(natural(a.page) && a.page > 0 && Array.isArray(a.rects) && a.rects.length > 0 && a.rects.length <= 1000 &&
    a.rects.every(r => Array.isArray(r) && r.length === 4 && r.every(x => Number.isFinite(x) && Math.abs(x) < 1e7) && r[0] < r[2] && r[1] < r[3]))
}

function readBounded(file, limit) {
  const fd = fs.openSync(file,'r')
  try {
    const stat = fs.fstatSync(fd)
    check(stat.isFile() && stat.size <= limit,'Tệp vượt giới hạn hoặc không phải là tệp thông thường.')
    const buffer = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < buffer.length) {
      const count = fs.readSync(fd,buffer,offset,buffer.length-offset,offset)
      check(count > 0,'Tệp đã thay đổi trong khi đọc.')
      offset += count
    }
    return buffer
  } finally { fs.closeSync(fd) }
}

function sameAnchor(a,b) {
  if (a.detached || b.detached || a.kind !== b.kind || a.quote !== b.quote) return false
  if (a.kind === 'md') return a.start === b.start && a.end === b.end
  return a.page === b.page && a.rects.length === b.rects.length &&
    a.rects.every((rect,index)=>rect.every((value,coordinate)=>Math.abs(value-b.rects[index][coordinate]) < 1.5))
}

class Store {
  constructor(folder) {
    this.folder = folder
    fs.mkdirSync(path.join(folder,'images'),{recursive:true})
    this.db = new DatabaseSync(path.join(folder,'margin.sqlite'))
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS document(id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, position TEXT NOT NULL, opened INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS pdf_page_size_v1(document_id TEXT NOT NULL REFERENCES document(id), page INTEGER NOT NULL,
        width REAL NOT NULL, height REAL NOT NULL, PRIMARY KEY(document_id,page));
      CREATE TABLE IF NOT EXISTS study_notebook(document_id TEXT PRIMARY KEY REFERENCES document(id), body TEXT NOT NULL, backup TEXT);
      CREATE TABLE IF NOT EXISTS outline_mark(document_id TEXT NOT NULL REFERENCES document(id), entry_key TEXT NOT NULL, PRIMARY KEY(document_id,entry_key));
      CREATE TABLE IF NOT EXISTS bookmark(id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES document(id), position TEXT NOT NULL, created TEXT NOT NULL, excerpt TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS bookmarks_by_document ON bookmark(document_id);
      CREATE TABLE IF NOT EXISTS profile(id TEXT PRIMARY KEY, name TEXT NOT NULL, local INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS anchor(id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES document(id), data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS thread(id TEXT PRIMARY KEY, anchor_id TEXT UNIQUE NOT NULL REFERENCES anchor(id));
      CREATE TABLE IF NOT EXISTS message(id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES thread(id), author_id TEXT NOT NULL REFERENCES profile(id), body TEXT NOT NULL, created TEXT NOT NULL, parent_id TEXT REFERENCES message(id));
      CREATE TABLE IF NOT EXISTS attachment(id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES message(id), name TEXT NOT NULL, relative_path TEXT NOT NULL, digest TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS import_identity(document_id TEXT NOT NULL REFERENCES document(id), remote_id TEXT NOT NULL,
        local_id TEXT NOT NULL UNIQUE, entity TEXT NOT NULL, PRIMARY KEY(document_id,remote_id,entity));
      CREATE INDEX IF NOT EXISTS anchors_by_document ON anchor(document_id);
      CREATE INDEX IF NOT EXISTS messages_by_thread ON message(thread_id);
      CREATE INDEX IF NOT EXISTS attachments_by_message ON attachment(message_id);
    `)
    if(!this.all('PRAGMA table_info(message)').some(column=>column.name==='edited')) this.db.exec('ALTER TABLE message ADD COLUMN edited TEXT')
    if (!this.get('SELECT id FROM profile WHERE local=1')) this.run('INSERT INTO profile VALUES(?,?,1)',randomUUID(),'Tôi')
    this.cleanImages()
  }
  get(sql,...args) { return this.db.prepare(sql).get(...args) }
  all(sql,...args) { return this.db.prepare(sql).all(...args) }
  run(sql,...args) { return this.db.prepare(sql).run(...args) }
  tx(work) {
    const files = []
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work(files)
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      for (const file of files) fs.rmSync(file,{force:true})
      throw error
    }
  }
  cleanImages() {
    const folder = path.join(this.folder,'images')
    const known = new Set(this.all('SELECT relative_path FROM attachment').map(row=>row.relative_path))
    for (const name of fs.readdirSync(folder)) {
      if (/^[a-f0-9-]{36}\.(png|jpeg|webp)$/.test(name) && !known.has('images/'+name)) fs.rmSync(path.join(folder,name),{force:true})
    }
  }
  doc(id) {
    check(uuid(id))
    const doc = this.get('SELECT * FROM document WHERE id=?',id)
    check(doc,'Không tìm thấy tài liệu.')
    return doc
  }
  open(file) {
    const kind = path.extname(file).toLowerCase().slice(1)
    check(['pdf','md'].includes(kind),'Chọn tệp PDF hoặc Markdown.')
    const data = readBounded(file,200*1024*1024)
    if (kind === 'pdf') check(data.subarray(0,1024).includes(Buffer.from('%PDF-')),'Tệp PDF không hợp lệ.')
    const digest = hash(data)
    const previous = this.get('SELECT * FROM document WHERE hash=?',digest)
    const id = previous?.id ?? randomUUID()
    const name = path.basename(file)
    const position = previous ? JSON.parse(previous.position) : {page:1,scroll:0,zoom:1}
    check(!previous || previous.kind === kind,'Phần mở rộng không khớp với bản đã lưu.')
    this.run('INSERT INTO document VALUES(?,?,?,?,?,?,?) ON CONFLICT(hash) DO UPDATE SET path=excluded.path,name=excluded.name,opened=excluded.opened',
      id,digest,kind,name,file,JSON.stringify(position),Date.now())
    const pdfSizes=kind==='pdf' ? this.all('SELECT page,width,height FROM pdf_page_size_v1 WHERE document_id=? ORDER BY page',id) : undefined
    const outlineMarks=this.all('SELECT entry_key FROM outline_mark WHERE document_id=?',id).map(row=>row.entry_key)
    return {id,name,kind,position,data:new Uint8Array(data),threads:this.threads(id,true),pdfSizes,bookmarks:this.bookmarks(id),outlineMarks}
  }
  savePdfSizes(id,sizes) {
    check(this.doc(id).kind==='pdf' && Array.isArray(sizes) && sizes.length<=64)
    const dimension=value=>Number.isFinite(value) && value>0 && value<=1e9
    check(sizes.every(size=>size && natural(size.page) && size.page>0 && dimension(size.width) && dimension(size.height)))
    this.tx(()=>{
      const insert=this.db.prepare('INSERT OR REPLACE INTO pdf_page_size_v1(document_id,page,width,height) VALUES(?,?,?,?)')
      for(const {page,width,height} of sizes) insert.run(id,page,width,height)
    })
  }
  study(id) {
    const doc=this.doc(id)
    check(doc.kind==='pdf','Vở học tập chỉ dùng với PDF.')
    const record=this.get('SELECT body,backup FROM study_notebook WHERE document_id=?',id)
    return {hash:doc.hash,name:doc.name.replace(/\.pdf$/i,'')+'_bt.docx',blocks:record ? JSON.parse(record.body) : [],hasBackup:record?.backup!=null}
  }
  saveStudy(id,blocks,replace=false) {
    this.study(id)
    checkStudy(blocks)
    const body=JSON.stringify(blocks)
    this.run(`INSERT INTO study_notebook(document_id,body) VALUES(?,?)
      ON CONFLICT(document_id) DO UPDATE SET body=excluded.body,
      backup=CASE WHEN ? THEN study_notebook.body ELSE study_notebook.backup END`,id,body,replace ? 1 : 0)
  }
  restoreStudy(id) {
    check(this.study(id).hasBackup,'Không có vở để khôi phục.')
    this.run('UPDATE study_notebook SET body=backup,backup=body WHERE document_id=?',id)
    return this.study(id)
  }
  checkPosition(p) {
    check(p && natural(p.page) && p.page > 0 && natural(p.scroll) && Number.isFinite(p.zoom) && p.zoom >= .5 && p.zoom <= 2.5 &&
      (p.offset === undefined || natural(p.offset)))
  }
  position(id,p) {
    this.doc(id)
    this.checkPosition(p)
    this.run('UPDATE document SET position=? WHERE id=?',JSON.stringify(p),id)
  }
  setOutlineMark(id,key,marked) {
    const doc=this.doc(id)
    const pattern=doc.kind==='pdf' ? /^pdf:[0-9]+(?:\.[0-9]+)*$/ : /^md:[0-9]+$/
    check(string(key,1024) && pattern.test(key) && typeof marked==='boolean')
    if(marked) this.run('INSERT OR IGNORE INTO outline_mark(document_id,entry_key) VALUES(?,?)',id,key)
    else this.run('DELETE FROM outline_mark WHERE document_id=? AND entry_key=?',id,key)
  }
  bookmarks(id) {
    return this.all('SELECT id,position,created,excerpt FROM bookmark WHERE document_id=? ORDER BY rowid DESC',id)
      .map(row=>({id:row.id,position:JSON.parse(row.position),created:row.created,excerpt:row.excerpt}))
  }
  addBookmark(id,position,excerpt) {
    this.doc(id)
    this.checkPosition(position)
    check(string(excerpt,90))
    const bookmark={id:randomUUID(),position,created:new Date().toISOString(),excerpt}
    this.run('INSERT INTO bookmark VALUES(?,?,?,?,?)',bookmark.id,id,JSON.stringify(position),bookmark.created,excerpt)
    return bookmark
  }
  deleteBookmark(id,bookmark) {
    this.doc(id)
    check(uuid(bookmark))
    this.run('DELETE FROM bookmark WHERE document_id=? AND id=?',id,bookmark)
  }
  threads(id,inline=false) {
    return this.all('SELECT t.id,a.id AS anchorId,a.data FROM thread t JOIN anchor a ON a.id=t.anchor_id WHERE a.document_id=? ORDER BY a.rowid',id).map(thread=>{
      const messages = this.all(`SELECT m.id,m.author_id AS authorId,p.name AS author,m.body,m.created,m.edited,m.parent_id AS parentMessageId
        FROM message m JOIN profile p ON p.id=m.author_id WHERE m.thread_id=? ORDER BY m.rowid`,thread.id).map(message=>{
        const attachments = this.all('SELECT id,name,relative_path,digest FROM attachment WHERE message_id=? ORDER BY rowid',message.id).map(a=>{
          if (!inline) return {id:a.id,name:a.name,digest:a.digest,relativePath:a.relative_path}
          const bytes = fs.readFileSync(path.join(this.folder,a.relative_path))
          return {id:a.id,name:a.name,url:'data:image/'+imageType(bytes)+';base64,'+bytes.toString('base64')}
        })
        return {...message,attachments}
      })
      return {id:thread.id,anchorId:thread.anchorId,anchor:JSON.parse(thread.data),messages}
    })
  }
  threadRow(documentId,threadId) {
    check(uuid(threadId))
    const row = this.get('SELECT anchor.id FROM thread JOIN anchor ON anchor.id=thread.anchor_id WHERE thread.id=? AND anchor.document_id=?',threadId,documentId)
    check(row,'Không tìm thấy luồng ghi chú.')
    return row
  }
  attach(id,thread,anchor) {
    anchorCheck(anchor,this.doc(id).kind)
    const row = this.threadRow(id,thread)
    const existing = this.threads(id).find(t=>t.id===thread)
    check(existing.anchor.detached,'Luồng đã có vị trí.')
    this.run('UPDATE anchor SET data=? WHERE id=?',JSON.stringify({...anchor,detached:false}),row.id)
    return this.threads(id,true).find(t=>t.id===thread)
  }
  addImage(messageId,id,name,bytes,files) {
    check(uuid(id) && string(name,260) && bytes.length <= IMAGE_LIMIT)
    const kind = imageType(bytes)
    const relative = 'images/'+id+'.'+kind
    const file = path.join(this.folder,relative)
    const fd = fs.openSync(file,'wx')
    files.push(file)
    try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    this.run('INSERT INTO attachment VALUES(?,?,?,?,?)',id,messageId,name,relative,hash(bytes))
  }
  save(input,image) {
    check(input && string(input.body,20000) && (input.body.trim() || image))
    const document = this.doc(input.id)
    let thread = input.thread
    this.tx(files=>{
      if (thread) this.threadRow(document.id,thread)
      else {
        anchorCheck(input.anchor,document.kind)
        check(!input.anchor.detached)
        const same = this.threads(document.id).find(t=>sameAnchor(t.anchor,input.anchor))
        if (same) thread = same.id
        else {
          const anchorId = randomUUID()
          thread = randomUUID()
          this.run('INSERT INTO anchor VALUES(?,?,?)',anchorId,document.id,JSON.stringify(input.anchor))
          this.run('INSERT INTO thread VALUES(?,?)',thread,anchorId)
        }
      }
      if (input.parent != null) check(uuid(input.parent) && this.get('SELECT id FROM message WHERE id=? AND thread_id=?',input.parent,thread),'Tin nhắn cha không thuộc luồng.')
      const id = randomUUID()
      const author = this.get('SELECT id FROM profile WHERE local=1').id
      this.run('INSERT INTO message(id,thread_id,author_id,body,created,parent_id) VALUES(?,?,?,?,?,?)',id,thread,author,input.body.trim(),new Date().toISOString(),input.parent ?? null)
      if (image) this.addImage(id,randomUUID(),image.name,image.bytes,files)
    })
    return this.threads(document.id,true).find(t=>t.id===thread)
  }
  editMessage(id,thread,message,body) {
    this.messageForDelete(id,thread,message)
    check(string(body,20000) && (body.trim() || this.get('SELECT id FROM attachment WHERE message_id=? LIMIT 1',message)))
    const current=this.get('SELECT body,edited FROM message WHERE id=?',message)
    if(current.body!==body.trim()) {
      const edited=new Date(Math.max(Date.now(),(Date.parse(current.edited)||0)+1)).toISOString()
      this.run('UPDATE message SET body=?,edited=? WHERE id=?',body.trim(),edited,message)
    }
    return this.threads(id,true).find(item=>item.id===thread)
  }
  messageForDelete(id,thread,message) {
    this.doc(id)
    const anchor=this.threadRow(id,thread)
    check(uuid(message))
    const row=this.get('SELECT parent_id FROM message WHERE id=? AND thread_id=?',message,thread)
    check(row,'Không tìm thấy tin nhắn.')
    return {anchorId:anchor.id,parentId:row.parent_id}
  }
  deleteMessage(id,thread,message) {
    const attachments=this.tx(()=>{
      const {anchorId,parentId}=this.messageForDelete(id,thread,message)
      const files=this.all('SELECT relative_path FROM attachment WHERE message_id=?',message)
      this.run('UPDATE message SET parent_id=? WHERE thread_id=? AND parent_id=?',parentId,thread,message)
      this.run('DELETE FROM attachment WHERE message_id=?',message)
      this.run('DELETE FROM message WHERE id=?',message)
      if (!this.get('SELECT id FROM message WHERE thread_id=? LIMIT 1',thread)) {
        this.run('DELETE FROM thread WHERE id=?',thread)
        this.run('DELETE FROM anchor WHERE id=?',anchorId)
      }
      return files
    })
    for (const file of attachments) {
      try {fs.rmSync(path.join(this.folder,file.relative_path),{force:true})}
      catch { /* Orphaned files are cleaned on the next launch. */ }
    }
    return this.threads(id,true).find(t=>t.id===thread) ?? null
  }
  export(id) {
    const doc = this.doc(id)
    const entries = {}
    let size = 0
    const aliases = new Map(this.all('SELECT local_id,remote_id FROM import_identity WHERE document_id=?',id).map(row=>[row.local_id,row.remote_id]))
    const original = value => aliases.get(value) ?? value
    const threads = this.threads(id).map(t=>({...t,id:original(t.id),anchorId:original(t.anchorId),messages:t.messages.map(m=>({
      ...m,id:original(m.id),parentMessageId:original(m.parentMessageId),attachments:m.attachments.map(a=>({...a,id:original(a.id)}))
    }))}))
    for (const t of threads) for (const m of t.messages) for (const a of m.attachments) {
      const bytes = readBounded(path.join(this.folder,a.relativePath),IMAGE_LIMIT)
      size += bytes.length
      check(size <= ARCHIVE_LIMIT && hash(bytes) === a.digest,'Ảnh đính kèm quá lớn hoặc bị hỏng.')
      entries['images/'+a.id] = bytes
      delete a.relativePath
    }
    const manifest = strToU8(JSON.stringify({version:1,sha256:doc.hash,kind:doc.kind,threads}))
    check(size + manifest.length <= ARCHIVE_LIMIT && manifest.length <= 16*1024*1024,'Gói ghi chú quá lớn.')
    return zipSync({...entries,'manifest.json':manifest},{level:0})
  }
  prepareImport(file,id) {
    const doc = this.doc(id)
    let total = 0
    const names = new Set()
    const files = unzipSync(readBounded(file,ARCHIVE_LIMIT+4*1024*1024), {filter:entry=>{
      const name = entry.name
      check(!names.has(name) && (name === 'manifest.json' || (name.startsWith('images/') && uuid(name.slice(7)))))
      names.add(name)
      total += entry.originalSize
      check(total <= ARCHIVE_LIMIT && entry.originalSize <= (name === 'manifest.json' ? 16*1024*1024 : IMAGE_LIMIT))
      return true
    }})
    check(files['manifest.json'],'Thiếu manifest.json.')
    const pack = JSON.parse(strFromU8(files['manifest.json']))
    check(pack?.version === 1,'Phiên bản gói ghi chú chưa được hỗ trợ.')
    check(/^[a-f0-9]{64}$/.test(pack.sha256) && pack.kind === doc.kind && Array.isArray(pack.threads))
    const ids = new Set()
    const authors = new Map()
    const referenced = new Set(['manifest.json'])
    const unique = value=>{check(uuid(value)&&!ids.has(value)); ids.add(value)}
    for (const t of pack.threads) {
      unique(t.id)
      unique(t.anchorId)
      anchorCheck(t.anchor,doc.kind)
      check(Array.isArray(t.messages) && t.messages.length)
      const prior = new Set()
      for (const m of t.messages) {
        unique(m.id)
        check(uuid(m.authorId) && string(m.author,120) && m.author.trim() && string(m.body,20000) &&
          string(m.created,30) && Number.isFinite(Date.parse(m.created)) &&
          (m.edited==null || (string(m.edited,30) && Number.isFinite(Date.parse(m.edited)))) &&
          (m.parentMessageId === null || prior.has(m.parentMessageId)) && Array.isArray(m.attachments) &&
          (m.body.trim() || m.attachments.length))
        check(!authors.has(m.authorId) || authors.get(m.authorId) === m.author)
        authors.set(m.authorId,m.author)
        prior.add(m.id)
        for (const a of m.attachments) {
          unique(a.id)
          const key = 'images/'+a.id
          const bytes = files[key]
          check(string(a.name,260) && bytes?.length && bytes.length <= IMAGE_LIMIT && hash(bytes) === a.digest)
          imageType(Buffer.from(bytes))
          referenced.add(key)
        }
      }
    }
    check(names.size === referenced.size)
    return {pack,files,mismatch:pack.sha256 !== doc.hash}
  }
  import(id,{pack,files,mismatch}) {
    this.doc(id)
    this.tx(written=>{
      for (const t of pack.threads) {
        const threadId = this.importId(id,'thread',t.id)
        const anchorId = this.importId(id,'anchor',t.anchorId)
        const existing = this.get('SELECT anchor_id FROM thread WHERE id=?',threadId)
        if (existing) check(existing.anchor_id===anchorId,'ID vị trí xung đột.')
        else {
          this.run('INSERT INTO anchor VALUES(?,?,?)',anchorId,id,JSON.stringify(mismatch ? {...t.anchor,detached:true} : t.anchor))
          this.run('INSERT INTO thread VALUES(?,?)',threadId,anchorId)
        }
        const importedMessages = new Map()
        for (const m of t.messages) {
          this.run('INSERT INTO profile VALUES(?,?,0) ON CONFLICT(id) DO NOTHING',m.authorId,m.author)
          check(this.get('SELECT name FROM profile WHERE id=?',m.authorId).name===m.author,'Tên tác giả xung đột.')
          const messageId = this.importId(id,'message',m.id)
          const parent = m.parentMessageId ? importedMessages.get(m.parentMessageId) : null
          const old = this.get('SELECT * FROM message WHERE id=?',messageId)
          if(old) {
            check(old.thread_id===threadId && old.author_id===m.authorId && old.created===m.created && old.parent_id===parent,'ID tin nhắn xung đột.')
            const previous=Date.parse(old.edited)||0
            const incoming=Date.parse(m.edited)||0
            if(incoming>previous) this.run('UPDATE message SET body=?,edited=? WHERE id=?',m.body,m.edited,messageId)
            if(incoming===previous) check(old.body===m.body,'ID tin nhắn xung đột.')
          } else this.run('INSERT INTO message(id,thread_id,author_id,body,created,parent_id,edited) VALUES(?,?,?,?,?,?,?)',
            messageId,threadId,m.authorId,m.body,m.created,parent,m.edited ?? null)
          importedMessages.set(m.id,messageId)
          for (const a of m.attachments) {
            const attachmentId = this.importId(id,'attachment',a.id)
            const saved = this.get('SELECT * FROM attachment WHERE id=?',attachmentId)
            if (saved) check(saved.message_id===messageId && saved.digest===a.digest && saved.name===a.name,'ID ảnh xung đột.')
            else this.addImage(messageId,attachmentId,a.name,Buffer.from(files['images/'+a.id]),written)
          }
        }
      }
    })
    return this.threads(id,true)
  }
  importId(documentId,entity,remoteId) {
    const mapped=this.get('SELECT local_id FROM import_identity WHERE document_id=? AND remote_id=? AND entity=?',documentId,remoteId,entity)
    if (mapped) return mapped.local_id
    const byEntity={
      anchor:'SELECT document_id FROM anchor WHERE id=?',
      thread:'SELECT a.document_id FROM thread t JOIN anchor a ON a.id=t.anchor_id WHERE t.id=?',
      message:'SELECT a.document_id FROM message m JOIN thread t ON t.id=m.thread_id JOIN anchor a ON a.id=t.anchor_id WHERE m.id=?',
      attachment:'SELECT a.document_id FROM attachment i JOIN message m ON m.id=i.message_id JOIN thread t ON t.id=m.thread_id JOIN anchor a ON a.id=t.anchor_id WHERE i.id=?'
    }
    const owner=this.get(byEntity[entity],remoteId)
    if (!owner || owner.document_id===documentId) return remoteId
    const localId=randomUUID()
    this.run('INSERT INTO import_identity VALUES(?,?,?,?)',documentId,remoteId,localId,entity)
    return localId
  }
}

module.exports = {Store,check,uuid,imageType,readBounded,IMAGE_LIMIT,sameAnchor}
