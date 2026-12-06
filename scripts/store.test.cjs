const {test} = require('node:test')
const {randomUUID} = require('node:crypto')
const assert = require('node:assert/strict')
const {mkdtempSync,copyFileSync,writeFileSync,rmSync,readdirSync} = require('node:fs')
const {tmpdir} = require('node:os')
const path = require('node:path')
const {Store} = require('../electron/store.cjs')
const {unzipSync,zipSync,strToU8,strFromU8} = require('fflate')

const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=','base64')
const anchor = {kind:'md',version:1,quote:'The first',before:'',after:' sentence',start:0,end:9,color:0}

test('Persist position, messages and images; transfer by hash and roll back invalid imports',()=>{
  const root=mkdtempSync(path.join(tmpdir(),'margin-store-'))
  try {
    const a=new Store(path.join(root,'a'))
    const book=a.open('fixtures/reading.md')
    a.position(book.id,{page:1,scroll:39,zoom:1,offset:22})
    const first=a.save({id:book.id,anchor,body:'Ghi chú'})
    const message=first.messages[0]
    assert.throws(()=>a.save({id:book.id,thread:first.id,parent:book.id,body:'Invalid'}))
    const thread=a.save({id:book.id,thread:first.id,parent:message.id,body:'Trả lời'},{name:'pixel.png',bytes})
    assert.equal(thread.messages[1].parentMessageId,message.id)
    assert.equal(thread.messages[1].attachments.length,1)
    a.db.close()
    const reopened=new Store(path.join(root,'a'))
    const renamed=path.join(root,'renamed.md')
    copyFileSync('fixtures/reading.md',renamed)
    assert.equal(reopened.open(renamed).id,book.id)
    assert.equal(reopened.open(renamed).position.scroll,39)

    const b=new Store(path.join(root,'b'))
    const target=b.open(renamed)
    const archive=path.join(root,'book.margin-notes.zip')
    const payload=reopened.export(book.id)
    writeFileSync(archive,payload)
    const valid=b.prepareImport(archive,target.id)
    assert.equal(valid.mismatch,false)
    b.import(target.id,valid)
    assert.deepEqual(b.import(target.id,valid),[thread])
    assert.equal(readdirSync(path.join(root,'b','images')).length,1)
    const entries=unzipSync(payload)
    const manifest=JSON.parse(strFromU8(entries['manifest.json']))
    manifest.threads[0].messages[1].parentMessageId=target.id
    entries['manifest.json']=strToU8(JSON.stringify(manifest))
    writeFileSync(archive,zipSync(entries))
    assert.throws(()=>b.prepareImport(archive,target.id))
    assert.deepEqual(b.threads(target.id,true),[thread])

    const conflicting=unzipSync(payload)
    const conflicts=JSON.parse(strFromU8(conflicting['manifest.json']))
    const added=structuredClone(conflicts.threads[0])
    added.id=randomUUID()
    added.anchorId=randomUUID()
    const parent=added.messages[0].id=randomUUID()
    const reply=added.messages[1]
    reply.id=randomUUID()
    reply.parentMessageId=parent
    const image=reply.attachments[0]
    const oldImage=image.id
    image.id=randomUUID()
    conflicting['images/'+image.id]=conflicting['images/'+oldImage]
    conflicts.threads[0].messages[1].body='Modified body with the same ID'
    conflicts.threads.unshift(added)
    conflicting['manifest.json']=strToU8(JSON.stringify(conflicts))
    writeFileSync(archive,zipSync(conflicting))
    assert.throws(()=>b.import(target.id,b.prepareImport(archive,target.id)),/ID tin nhắn xung đột/)
    assert.deepEqual(b.threads(target.id,true),[thread])
    assert.equal(readdirSync(path.join(root,'b','images')).length,1)

    const edited=path.join(root,'edited.md')
    writeFileSync(edited,'Different bytes')
    const c=new Store(path.join(root,'c'))
    const version=c.open(edited)
    writeFileSync(archive,payload)
    const pending=c.prepareImport(archive,version.id)
    assert.equal(pending.mismatch,true)
    assert.equal(c.import(version.id,pending)[0].anchor.detached,true)
    const linked=c.attach(version.id,thread.id,anchor)
    assert.equal(linked.anchor.detached,false)
    assert.equal(linked.messages[0].author,message.author)
    assert.equal(c.import(version.id,pending)[0].anchor.detached,false)
    reopened.db.close(); b.db.close(); c.db.close()
  } finally {rmSync(root,{recursive:true,force:true})}
})

test('Reuse cached PDF dimensions across restarts and paths for identical files',()=>{
  const root=mkdtempSync(path.join(tmpdir(),'margin-pdf-sizes-'))
  let store
  try {
    store=new Store(path.join(root,'profile'))
    const book=store.open('fixtures/reading.pdf')
    const first={page:1,width:612,height:792}
    const second={page:2,width:612,height:842}
    assert.deepEqual(book.pdfSizes,[])
    store.savePdfSizes(book.id,[first])
    assert.throws(()=>store.savePdfSizes(book.id,[second,{page:3,width:0,height:842}]))
    assert.deepEqual(store.open('fixtures/reading.pdf').pdfSizes.map(row=>({...row})),[first])
    store.savePdfSizes(book.id,[second])
    store.db.close()
    store=new Store(path.join(root,'profile'))
    const renamed=path.join(root,'renamed.pdf')
    copyFileSync('fixtures/reading.pdf',renamed)
    assert.deepEqual(store.open(renamed).pdfSizes.map(row=>({...row})),[first,second])
    assert.deepEqual(store.open('fixtures/no-text.pdf').pdfSizes,[])
  } finally {
    store?.db.close()
    rmSync(root,{recursive:true,force:true})
  }
})

test('Resolve Markdown links relative to the open file inside its workspace',()=>{
  const fs=require('node:fs')
  const {MarkdownWorkspace}=require('../electron/markdown-workspace.cjs')
  const directory=mkdtempSync(path.join(tmpdir(),'margin-md-workspace-'))
  try {
    const base=fs.realpathSync(directory)
    const root=path.join(base,'docs')
    fs.mkdirSync(path.join(root,'chapter'),{recursive:true})
    const source=path.join(root,'chapter','intro.md')
    const target=path.join(root,'Cài đặt.md')
    const outside=path.join(base,'outside.md')
    for(const file of [source,target,outside,path.join(root,'ignore.txt')]) writeFileSync(file,'# Heading')
    const workspace=new MarkdownWorkspace()
    assert.equal(workspace.choose(root).name,'docs')
    assert.deepEqual(workspace.entries().map(entry=>entry.kind),['directory','file'])
    workspace.currentFile=workspace.open('chapter/intro.md')
    assert.equal(workspace.currentPath(),'chapter/intro.md')
    assert.deepEqual(workspace.link('../C%C3%A0i%20%C4%91%E1%BA%B7t.md#y%C3%AAu-c%E1%BA%A7u'),{file:target,fragment:'yêu-cầu'})
    assert.deepEqual(workspace.link('#heading'),{fragment:'heading'})
    assert.throws(()=>workspace.link('../../outside.md'),/ngoài thư mục/)
    assert.throws(()=>workspace.link('../missing.md'),/Không tìm thấy/)
    assert.throws(()=>workspace.open('ignore.txt'),/tệp .md/)
    if(process.platform!=='win32') {
      fs.symlinkSync(outside,path.join(root,'escape.md'))
      assert.throws(()=>workspace.link('../escape.md'),/ngoài thư mục/)
    }
  } finally {rmSync(directory,{recursive:true,force:true})}
})

test('Translate through local LibreTranslate by default without an API key',async t=>{
  const {translate}=require('../electron/translate.cjs')
  const previousUrl=process.env.MARGIN_TRANSLATE_URL
  const previousKey=process.env.MARGIN_TRANSLATE_KEY
  delete process.env.MARGIN_TRANSLATE_URL
  process.env.MARGIN_TRANSLATE_KEY='remote-key'
  try {
    const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
      assert.equal(url.href,'http://127.0.0.1:5000/translate')
      assert.equal(options.redirect,'error')
      assert.deepEqual(JSON.parse(options.body),{q:'Hello',source:'en',target:'vi',format:'text'})
      return Response.json({translatedText:'Xin chào'})
    })
    assert.equal(await translate('Hello'),'Xin chào')
    fetch.mock.mockImplementation(async()=>{
      throw new TypeError('fetch failed',{cause:{code:'ECONNREFUSED'}})
    })
    await assert.rejects(translate('Hello'),/LibreTranslate trên máy chưa chạy/)
  } finally {
    if(previousUrl===undefined) delete process.env.MARGIN_TRANSLATE_URL
    else process.env.MARGIN_TRANSLATE_URL=previousUrl
    if(previousKey===undefined) delete process.env.MARGIN_TRANSLATE_KEY
    else process.env.MARGIN_TRANSLATE_KEY=previousKey
  }
})

test('Persist bookmarks and merge edited notes without reverting newer text',()=>{
  const root=mkdtempSync(path.join(tmpdir(),'margin-reading-tools-'))
  const a=new Store(path.join(root,'a'))
  const b=new Store(path.join(root,'b'))
  try {
    const source=a.open('fixtures/reading.md')
    const target=b.open('fixtures/reading.md')
    const position={page:1,scroll:220,zoom:1.15,offset:42}
    const mark=a.addBookmark(source.id,position,'An excerpt')
    assert.deepEqual(a.open('fixtures/reading.md').bookmarks,[mark])
    a.deleteBookmark(source.id,mark.id)
    assert.deepEqual(a.open('fixtures/reading.md').bookmarks,[])
    const thread=a.save({id:source.id,anchor,body:'Original'})
    const message=thread.messages[0]
    a.save({id:source.id,thread:thread.id,parent:message.id,body:'Reply'})
    const old=a.export(source.id)
    const updated=a.editMessage(source.id,thread.id,message.id,'Edited')
    assert.equal(updated.messages[1].parentMessageId,message.id)
    const file=path.join(root,'notes.margin-notes.zip')
    const importBytes=bytes=>{
      writeFileSync(file,bytes)
      return b.import(target.id,b.prepareImport(file,target.id))[0]
    }
    assert.equal(importBytes(old).messages[0].body,'Original')
    assert.equal(importBytes(a.export(source.id)).messages[0].body,'Edited')
    assert.equal(importBytes(old).messages[0].body,'Edited')
  } finally {
    a.db.close();b.db.close()
    rmSync(root,{recursive:true,force:true})
  }
})

test('Keep one study notebook per PDF and round-trip Word formatting and page references',async()=>{
  const {exportStudy,importStudy}=require('../electron/study-document.cjs')
  const root=mkdtempSync(path.join(tmpdir(),'margin-study-'))
  const store=new Store(root)
  try {
    const book=store.open('fixtures/reading.pdf')
    const empty=store.study(book.id)
    assert.equal(empty.name,'reading_bt.docx')
    assert.deepEqual(empty.blocks,[])
    const ref='margin_pdf_'+empty.hash+'_2'
    const basic=[
      {kind:'h1',lines:[[{text:'Bài tập'}]]},
      {kind:'ol',lines:[[{text:'Một',bold:true}],[{text:'Hai',italic:true}]]},
      {kind:'p',lines:[[{text:'Trang 2',ref}]]}
    ]
    store.saveStudy(book.id,basic)
    const copied=path.join(root,'renamed.pdf')
    copyFileSync('fixtures/reading.pdf',copied)
    const renamed=store.open(copied)
    assert.equal(renamed.id,book.id)
    assert.equal(store.study(renamed.id).name,'renamed_bt.docx')
    assert.deepEqual(store.study(renamed.id).blocks,basic)
    const html=await importStudy(await exportStudy(basic))
    assert.match(html,/<h1>Bài tập<\/h1>/)
    assert.match(html,/<ol><li><strong>Một<\/strong><\/li><li><em>Hai<\/em><\/li><\/ol>/)
    assert(html.includes('<a href="#'+ref+'">Trang 2</a>'))
    store.saveStudy(book.id,[],true)
    assert.deepEqual(store.restoreStudy(book.id).blocks,basic)
  } finally {
    store.db.close()
    rmSync(root,{recursive:true,force:true})
  }
})
