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
