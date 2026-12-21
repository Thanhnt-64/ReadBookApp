import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import path from 'node:path'
import {mkdtemp,writeFile,readFile,copyFile,rm,mkdir,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {createServer} from 'node:http'

const root=await mkdtemp(path.join(tmpdir(),'margin-ui-'))
const archive=path.join(root,'reading.margin-notes.zip')
const picture=path.join(root,'image.png')
const renamed=path.join(root,'renamed.pdf')
const revised=path.join(root,'edition.pdf')
const edited=path.join(root,'edited.pdf')
const requests=[]
const server=createServer(async(req,res)=>{
  const chunks=[]
  for await(const chunk of req) chunks.push(chunk)
  requests.push(JSON.parse(Buffer.concat(chunks).toString()))
  if (requests.length===2) {res.writeHead(503);res.end();return}
  await new Promise(resolve=>setTimeout(resolve,150))
  res.writeHead(200,{'content-type':'application/json'})
  res.end(JSON.stringify({translatedText:'Câu đầu tiên chạy qua hai dòng.'}))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let app
let page
const evidence=process.env.MARGIN_EVIDENCE
const first='The first sentence crosses'
const second='The next sentence starts here.'
async function launch(profile) {
  app=await electron.launch({
    args:['.',...(process.env.MARGIN_TEST_NO_SANDBOX ? ['--no-sandbox','--disable-gpu'] : [])],
    env:{...process.env,MARGIN_DATA_DIR:path.join(root,profile),MARGIN_TRANSLATE_URL:'http://127.0.0.1:'+server.address().port+'/translate'},
    timeout:15000
  })
  page=await app.firstWindow()
  page.on('pageerror',error=>console.error('Renderer:',error))
  await page.getByRole('button',{name:'Mở tệp',exact:true}).waitFor()
}
async function choose(file,type='open') {
  await app.evaluate(({dialog},{file,type})=>{
    if (type==='save') dialog.showSaveDialog=async()=>({canceled:false,filePath:file})
    else dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})
  },{file,type})
}
async function open(file,firstPage=true) {
  const mode=page.getByRole('button',{name:file.endsWith('.pdf')?'PDF':'Markdown',exact:true})
  if(await mode.getAttribute('aria-pressed')!=='true') await mode.click()
  await choose(path.resolve(file))
  await page.getByRole('button',{name:'Mở tệp',exact:true}).click()
  await page.locator('.top-book span').getByText(path.basename(file),{exact:true}).waitFor({state:'attached'})
  if(firstPage&&file.endsWith('.pdf')) await page.locator('[data-pdf-page="1"] .pdf-paper[aria-busy="false"]').waitFor()
}
async function selectPdf(which) {
  await page.locator('[data-pdf-page="1"] .textLayer').evaluate((layer,{which,first,second})=>{
    const spans=Array.from(layer.querySelectorAll('span[role="presentation"]'))
    const a=spans.find(s=>s.textContent.startsWith(first)).firstChild
    const b=spans.find(s=>s.textContent.startsWith('the line.')).firstChild
    const range=document.createRange()
    range.setStart(which===1?a:b,which===1?0:'the line. '.length)
    range.setEnd(b,which===1?'the line.'.length:'the line. '.length+second.length)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    layer.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  },{which,first,second})
  await page.locator('.selection-popover').waitFor()
}
async function save(body) {
  await page.getByLabel('Nội dung ghi chú').fill(body)
  await page.getByRole('button',{name:'Gửi',exact:true}).click()
  await page.locator('.bubble').getByText(body,{exact:true}).waitFor()
}
async function closeNotes() {
  await page.getByTitle('Đóng ghi chú').click()
  await page.locator('.thread-panel').waitFor({state:'detached'})
}
async function dragDivider(divider,delta) {
  const bounds=await divider.boundingBox()
  assert(bounds)
  const x=bounds.x+bounds.width/2
  const y=bounds.y+bounds.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+delta,y,{steps:8})
  await page.mouse.up()
}
const paneWidth=pane=>pane.evaluate(element=>element.offsetWidth)
async function clickInk(which) {
  const bounds=await page.locator('.pdf-thread-buttons button').nth(which-1).boundingBox()
  assert(bounds)
  await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2)
  await page.locator('.thread-panel').waitFor()
}
async function assertInk() {
  const colors=await page.locator('[data-pdf-page="1"] .pdf-paper').evaluate(paper=>{
    const canvas=paper.querySelector('canvas')
    const {data,width}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
    const scale=width/parseFloat(canvas.style.width)
    const passages=[...paper.querySelectorAll('.pdf-thread-buttons button')].map(button=>{
      const {left,top,width,height}=button.style
      const x0=Math.ceil(parseFloat(left)*scale)
      const y0=Math.ceil(parseFloat(top)*scale)
      const x1=Math.floor((parseFloat(left)+parseFloat(width))*scale)
      const y1=Math.floor((parseFloat(top)+parseFloat(height))*scale)
      return {x0,y0,x1,y1,green:0}
    })
    let black=0
    for(let i=0;i<data.length;i+=4) {
      const r=data[i],g=data[i+1],b=data[i+2]
      if(r===8&&g===92&&b===12) {
        const x=i/4%width,y=Math.floor(i/4/width)
        for(const region of passages) if(x>=region.x0&&x<region.x1&&y>=region.y0&&y<region.y1) region.green++
      }
      if(!r&&!g&&!b) black++
    }
    return {green:passages.map(region=>region.green),black}
  })
  assert(colors.green.length===2 && colors.green.every(count=>count>50) && colors.black>100,JSON.stringify(colors))
}
function longPdf(count) {
  const groupSize=100
  const groups=Math.ceil(count/groupSize)
  const firstPage=8+groups
  const lastPage=firstPage+count-1
  const groupRefs=Array.from({length:groups},(_,i)=>(8+i)+' 0 R').join(' ')
  const text='BT /F1 18 Tf 55 530 Td (Reading marker) Tj ET'
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /Outlines 3 0 R >>',
    `<< /Type /Pages /Kids [${groupRefs}] /Count ${count} >>`,
    '<< /Type /Outlines /First 4 0 R /Last 4 0 R /Count 2 >>',
    `<< /Title (Start) /Parent 3 0 R /First 5 0 R /Last 5 0 R /Count 1 /Dest [${firstPage} 0 R /Fit] >>`,
    `<< /Title (End) /Parent 4 0 R /Dest [${lastPage} 0 R /Fit] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`
  ]
  for(let group=0;group<groups;group++) {
    const size=Math.min(groupSize,count-group*groupSize)
    const refs=Array.from({length:size},(_,i)=>(firstPage+group*groupSize+i)+' 0 R').join(' ')
    objects.push(`<< /Type /Pages /Parent 2 0 R /Kids [${refs}] /Count ${size} >>`)
  }
  for(let i=0;i<count;i++) {
    const height=i%2===0 ? 792 : 842
    objects.push(`<< /Type /Page /Parent ${8+Math.floor(i/groupSize)} 0 R /MediaBox [0 0 612 ${height}] /Resources << /Font << /F1 6 0 R >> >> /Contents 7 0 R >>`)
  }
  let pdf='%PDF-1.4\n'
  const offsets=['0000000000 65535 f \n']
  for(const [i,value] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10,'0')+' 00000 n \n')
    pdf+=`${i+1} 0 obj\n${value}\nendobj\n`
  }
  return pdf+`xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`
}

try {
  await writeFile(picture,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=','base64'))
  await copyFile('fixtures/reading.pdf',renamed)
  const original=await readFile(renamed)
  await writeFile(revised,Buffer.concat([original,Buffer.from('\n% New edition\n')]))
  await writeFile(edited,Buffer.from(original.toString('latin1').replace(first,'A different opening.'.padEnd(first.length,' ')),'latin1'))
  if(evidence) await mkdir(evidence,{recursive:true})
  await launch('a')
  await open('fixtures/reading.pdf')
  await page.hover('.reading-area')
  await page.mouse.wheel(0,1050)
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await page.locator('[data-pdf-page="2"] .textLayer').getByText('Appendix').waitFor()
  await page.getByTitle('Trang trước').click()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  const appendix=page.locator('.toc-item span').getByText('Appendix',{exact:true})
  const appendixMark=page.getByRole('button',{name:'Mục quan trọng Appendix',exact:true})
  assert.equal(await appendixMark.getAttribute('aria-pressed'),'false')
  await appendixMark.click()
  await page.locator('.toc-row.is-marked').getByRole('button',{name:'Mục quan trọng Appendix',exact:true}).waitFor()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  await appendix.click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await page.getByRole('button',{name:'Trang',exact:true}).click()
  await page.getByRole('button',{name:'Trang 1',exact:true}).locator('canvas').waitFor()
  await page.getByRole('button',{name:'Trang 1',exact:true}).click()
  await page.locator('.textLayer').getByText(first,{exact:true}).waitFor()
  await selectPdf(1)
  assert.equal(requests.length,0)
  await page.getByRole('button',{name:'Dịch',exact:true}).click()
  await page.getByText('Đang dịch…',{exact:true}).waitFor()
  await page.getByText('Câu đầu tiên chạy qua hai dòng.',{exact:true}).waitFor()
  assert.deepEqual(requests,[{q:first+' the line.',source:'en',target:'vi',format:'text'}])
  await page.getByTitle('Đóng bản dịch').click()
  await selectPdf(1)
  await page.getByRole('button',{name:'Dịch',exact:true}).click()
  await page.getByText(/Dịch vụ trả về mã 503/).waitFor()
  await page.getByTitle('Đóng bản dịch').click()
  await selectPdf(1)
  await page.locator('.selection-actions').getByRole('button',{name:'Ghi chú'}).click()
  await save('Ghi chú đầu')
  await closeNotes()
  await selectPdf(2)
  await page.locator('.selection-actions').getByRole('button',{name:'Ghi chú'}).click()
  await save('Ghi chú thứ hai')
  await closeNotes()
  await assertInk()
  await clickInk(1)
  await page.locator('.bubble').getByText('Ghi chú đầu',{exact:true}).waitFor()
  assert(!await page.locator('.thread-panel').getByText(first).count())
  await page.getByRole('button',{name:'Trả lời',exact:true}).click()
  await choose(picture)
  await page.getByTitle('Đính kèm ảnh').click()
  await page.getByText('image.png',{exact:true}).waitFor()
  await save('Phản hồi có ảnh')
  assert.equal(await page.locator('.bubble img').evaluate(img=>img.naturalWidth),1)
  await page.locator('.reply-context').getByText('Ghi chú đầu',{exact:true}).waitFor()
  await page.getByTitle('Phóng to').click()
  await page.locator('[data-pdf-page="1"] .pdf-paper[aria-busy="false"]').waitFor()
  await assertInk()
  if(evidence) await page.screenshot({path:path.join(evidence,'pdf-notes.png')})
  await choose(archive,'save')
  await page.getByRole('button',{name:'Xuất ghi chú',exact:true}).click()
  await page.getByText('Đã xuất gói ghi chú.',{exact:true}).waitFor()
  await app.close()
  await launch('a')
  await page.locator('.recent-welcome').getByRole('button',{name:'reading.pdf'}).click()
  await page.locator('[data-pdf-page="1"] .pdf-paper[aria-busy="false"]').waitFor()
  await page.getByRole('button',{name:'115%',exact:true}).waitFor()
  const savedAppendixMark=page.getByRole('button',{name:'Mục quan trọng Appendix',exact:true})
  await page.locator('.toc-row.is-marked').getByRole('button',{name:'Mục quan trọng Appendix',exact:true}).waitFor()
  assert.equal(await savedAppendixMark.getAttribute('aria-pressed'),'true')
  await savedAppendixMark.click()
  await page.waitForFunction(()=>document.querySelector('.toc-mark[aria-label="Mục quan trọng Appendix"]').getAttribute('aria-pressed')==='false')
  await assertInk()
  await clickInk(1)
  await page.getByText('Phản hồi có ảnh',{exact:true}).waitFor()
  assert.equal(await page.locator('.message-meta time').count(),2)
  await closeNotes()
  await clickInk(2)
  await page.getByText('Ghi chú thứ hai',{exact:true}).waitFor()
  await app.close()
  await launch('b')
  await open(renamed)
  for(let run=0;run<2;run++) {
    await choose(archive)
    await page.getByRole('button',{name:'Nhập ghi chú',exact:true}).click()
    await page.getByText('Đã nhập gói ghi chú.',{exact:true}).waitFor()
    await page.getByTitle('Đóng thông báo').click()
  }
  await assertInk()
  await clickInk(1)
  assert.equal(await page.locator('.message').count(),2)
  assert.equal((await readdir(path.join(root,'b','images'))).length,1)
  const deleteParent=page.locator('.message').filter({has:page.locator('.bubble > div:not(.reply-context)').getByText('Ghi chú đầu',{exact:true})}).getByRole('button',{name:'Xóa',exact:true})
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0})})
  await deleteParent.click()
  await deleteParent.waitFor()
  assert.equal(await page.locator('.message').count(),2)
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
  await deleteParent.click()
  await deleteParent.waitFor({state:'detached'})
  assert.equal(await page.locator('.message').count(),1)
  assert.equal(await page.locator('.reply-context').count(),0)
  await page.getByRole('button',{name:'Xóa',exact:true}).click()
  await page.locator('.thread-panel').waitFor({state:'detached'})
  assert.equal((await readdir(path.join(root,'b','images'))).length,0)
  assert.equal(await page.locator('[data-pdf-page="1"] .pdf-thread-buttons button').count(),1)

  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
  await open(revised)
  await choose(archive)
  await page.getByRole('button',{name:'Nhập ghi chú',exact:true}).click()
  await page.getByText('Đã nhập gói ghi chú.',{exact:true}).waitFor()
  await assertInk()
  await open(edited)
  await choose(archive)
  await page.getByRole('button',{name:'Nhập ghi chú',exact:true}).click()
  await page.getByText(/luồng cần chọn lại vị trí/).waitFor()
  await page.getByRole('button',{name:'Luồng 1',exact:true}).click()
  await page.getByRole('button',{name:'Chọn lại vị trí',exact:true}).click()
  await page.locator('[data-pdf-page="1"] .textLayer').evaluate(layer=>{
    const text=Array.from(layer.querySelectorAll('span[role="presentation"]')).find(span=>span.textContent.startsWith('A different')).firstChild
    const range=document.createRange()
    range.setStart(text,0)
    range.setEnd(text,19)
    const selection=window.getSelection()
    selection.removeAllRanges();selection.addRange(range)
    layer.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await page.getByRole('button',{name:'Gắn vị trí',exact:true}).click()
  await page.getByText('Đã gắn lại ghi chú.',{exact:true}).waitFor()
  await page.getByText('Phản hồi có ảnh',{exact:true}).waitFor()
  await open('fixtures/no-text.pdf')
  await page.getByText(/Cần OCR/).waitFor()
  assert.deepEqual(await page.locator('[data-pdf-page="1"] .pdf-paper canvas').evaluate(canvas=>
    Array.from(canvas.getContext('2d').getImageData(100,330,1,1).data)),[103,92,71,255])
  await open('fixtures/reading.md')
  assert(await page.locator('.markdown').evaluate(article=>{
    const family=getComputedStyle(article).fontFamily
    if(!family.startsWith('"Margin Reading"')) return false
    const word='Nếu đủ điều kiện, chấp nhận mốc đó và phục hồi.'
    const canvas=document.createElement('canvas')
    canvas.width=850
    canvas.height=75
    const context=canvas.getContext('2d')
    const rasterize=(text,font)=>{
      context.clearRect(0,0,850,75)
      context.font=font
      context.fillText(text,5,48)
      return context.getImageData(0,0,850,75).data
    }
    return ['400','700','italic 400'].every(style=>{
      const font=style+' 24px "Margin Reading"'
      if(!document.fonts.check(font,word)) return false
      const composed=rasterize(word.normalize('NFC'),font)
      const decomposed=rasterize(word.normalize('NFD'),font)
      return composed.some(value=>value>0) && composed.every((value,index)=>value===decomposed[index])
    })
  }))

  const mainHeading=page.locator('.toc-item.toc-major').getByText('The Reading Room',{exact:true})
  await mainHeading.waitFor()
  assert.equal(await mainHeading.evaluate(heading=>getComputedStyle(heading).fontWeight),'700')
  const subHeading=page.locator('.toc-item span').getByText('Appendix',{exact:true})
  assert.notEqual(await subHeading.evaluate(heading=>getComputedStyle(heading).fontWeight),'700')
  await page.locator('.navigation').getByRole('button',{name:'Appendix',exact:true}).click()
  await page.locator('.markdown p').first().evaluate(p=>{
    const selection=window.getSelection()
    const range=document.createRange()
    range.setStart(p.firstChild,0)
    range.setEnd(p.firstChild,36)
    selection.removeAllRanges();selection.addRange(range)
    p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await page.locator('.selection-actions').getByRole('button',{name:'Ghi chú'}).click()
  await save('Ghi chú Markdown')
  assert.equal(await page.evaluate(()=>CSS.highlights.get('margin-0').size),1)
  const markdownInk=()=>page.locator('.markdown p').first().evaluate(paragraph=>{
    const highlight=getComputedStyle(paragraph,'::highlight(margin-0)')
    return {ink:highlight.color,background:highlight.backgroundColor}
  })
  assert.deepEqual(await markdownInk(),{ink:'rgb(8, 92, 12)',background:'rgba(0, 0, 0, 0)'})
  await page.getByRole('button',{name:'Chuyển sang giao diện tối'}).click()
  assert.deepEqual(await markdownInk(),{ink:'rgb(120, 216, 122)',background:'rgba(0, 0, 0, 0)'})
  await page.getByRole('button',{name:'Chuyển sang giao diện sáng'}).click()
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(900,750))
  assert.equal(await page.evaluate(()=>CSS.highlights.get('margin-0').size),1)
  await open('fixtures/reading.pdf')
  await page.getByTitle('Trang sau').click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await page.locator('.reading-area').evaluate(root=>{root.scrollTop+=35})
  const beforeRestart=await page.locator('.reading-area').evaluate(root=>root.scrollTop)
  await app.close()
  await launch('b')
  await page.locator('.recent-welcome').getByRole('button',{name:'reading.pdf'}).click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await page.locator('[data-pdf-page="2"] .pdf-paper[aria-busy="false"]').waitFor()
  assert.equal(await page.locator('.reading-area').evaluate(root=>root.scrollTop),beforeRestart)
  const noteIndex=page.getByRole('button',{name:'Tất cả ghi chú',exact:true})
  const listedNotes=page.getByRole('region',{name:'Ghi chú trong sách'})
  await page.locator('[data-pdf-page="2"] .textLayer').getByText('Appendix',{exact:true}).evaluate(span=>{
    const range=document.createRange()
    range.selectNodeContents(span)
    const selection=window.getSelection()
    selection.removeAllRanges();selection.addRange(range)
    span.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await page.locator('.selection-actions').getByRole('button',{name:'Ghi chú'}).click()
  await save('Ghi chú phụ lục')
  await closeNotes()
  await page.getByTitle('Trang trước').click()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  await noteIndex.click()
  assert.equal(await listedNotes.getByRole('button').count(),2)
  await listedNotes.getByRole('button',{name:/Trang 2.*Ghi chú phụ lục/}).click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await page.locator('.thread-panel').getByText('Ghi chú phụ lục',{exact:true}).waitFor()
  await listedNotes.waitFor({state:'detached'})

  const longMarkdown=path.join(root,'long.md')
  await writeFile(longMarkdown,'# Chapter\n\n'+'A reading paragraph.\n\n'.repeat(65)+'Last passage in the book.')
  await open(longMarkdown)
  await noteIndex.click()
  await listedNotes.getByText('Sách này chưa có ghi chú.').waitFor()
  await noteIndex.click()
  const lastPassage=page.locator('.markdown').getByText('Last passage in the book.',{exact:true})
  await lastPassage.scrollIntoViewIfNeeded()
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  await lastPassage.evaluate(paragraph=>{
    const range=document.createRange()
    range.selectNodeContents(paragraph)
    const selection=window.getSelection()
    selection.removeAllRanges();selection.addRange(range)
    paragraph.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await page.locator('.selection-actions').getByRole('button',{name:'Ghi chú'}).click()
  await save('Ghi chú cuối sách')
  await closeNotes()
  await page.locator('.reading-area').evaluate(root=>{root.scrollTop=0})
  await noteIndex.click()
  await listedNotes.getByRole('button',{name:/Ghi chú cuối sách/}).click()
  await page.locator('.thread-panel').getByText('Ghi chú cuối sách',{exact:true}).waitFor()
  assert(await lastPassage.evaluate(paragraph=>{
    const passage=paragraph.getBoundingClientRect()
    const reader=paragraph.closest('.reading-area').getBoundingClientRect()
    return passage.top>=reader.top && passage.bottom<=reader.bottom
  }))
  const largeBook=path.join(root,'large.pdf')
  await writeFile(largeBook,longPdf(19000))
  const startOpen=performance.now()
  await open(largeBook)
  console.log('19,000-page PDF first page rendered in',Math.round(performance.now()-startOpen),'ms')
  assert((await page.locator('.pdf-slot').count())<12)
  const pdfBranch=page.getByRole('button',{name:'Mục con của Start',exact:true})
  const pdfChild=page.getByRole('button',{name:/End.*19000/})
  await pdfChild.waitFor()
  assert.equal(await pdfBranch.getAttribute('aria-expanded'),'true')
  await pdfBranch.click()
  await pdfChild.waitFor({state:'detached'})
  assert.equal(await pdfBranch.getAttribute('aria-expanded'),'false')
  await page.locator('.page-number').getByText('1 / 19000').waitFor()
  await pdfBranch.click()
  await pdfChild.click()
  await page.locator('.page-number').getByText('19000 / 19000').waitFor()
  const farPage=page.locator('[data-pdf-page="19000"]')
  await farPage.locator('.pdf-paper[aria-busy="false"]').waitFor()
  await farPage.getByText('Reading marker',{exact:true}).evaluate(span=>{
    const range=document.createRange()
    range.selectNodeContents(span)
    const selection=window.getSelection()
    selection.removeAllRanges();selection.addRange(range)
    span.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
  })
  await page.locator('.selection-actions').getByRole('button',{name:'Ghi chú'}).click()
  await save('Ghi chú ở trang 19000')
  await closeNotes()
  for(let i=0;i<10;i++) await page.getByTitle('Phóng to').click()
  await page.getByRole('button',{name:'250%',exact:true}).waitFor()
  await page.getByRole('button',{name:/Start.*1/}).click()
  await page.locator('.page-number').getByText('1 / 19000').waitFor()
  await noteIndex.click()
  const startJump=performance.now()
  await listedNotes.getByRole('button',{name:/Ghi chú ở trang 19000/}).click()
  await page.locator('.thread-panel').getByText('Ghi chú ở trang 19000').waitFor()
  await page.locator('.page-number').getByText('19000 / 19000').waitFor()
  await page.waitForFunction(()=>{
    const marker=document.querySelector('[data-pdf-page="19000"] [data-note-anchor]')
    if(!marker) return false
    const rect=marker.getBoundingClientRect()
    const view=document.querySelector('.reading-area').getBoundingClientRect()
    return rect.top>=view.top && rect.bottom<=view.bottom && rect.right<=view.right
  })
  console.log('Highlighted note reached across 18,999 pages in',Math.round(performance.now()-startJump),'ms')
  assert((await page.locator('.pdf-slot').count())<12)
  await app.close()
  await launch('b')
  const startReopen=performance.now()
  await page.locator('.recent-welcome').getByRole('button',{name:'large.pdf'}).click()
  await page.locator('.page-number').getByText('19000 / 19000').waitFor()
  await page.locator('[data-pdf-page="19000"] [data-note-anchor]').waitFor()
  await page.getByRole('button',{name:'250%',exact:true}).waitFor()
  console.log('19,000-page PDF saved page rendered on reopen in',Math.round(performance.now()-startReopen),'ms')
  const docs=path.join(root,'docs')
  await mkdir(path.join(docs,'architecture'),{recursive:true})
  await mkdir(path.join(docs,'guide'),{recursive:true})
  await writeFile(path.join(docs,'architecture','overview.md'),
    '# Overview\n\n'+'A paragraph in the source.\n\n'.repeat(35)+
    '[Yêu cầu cài đặt](../guide/Install%20Me.md#yêu-cầu)\n\n[Ra ngoài thư mục](../../outside.md)')
  await writeFile(path.join(docs,'guide','Install Me.md'),
    '# Install\n\n'+'A paragraph before the heading.\n\n'.repeat(45)+
    '## Yêu cầu\n\n[Thao tác kế tiếp](#thao-tác)\n\n#### Chi tiết\n\n'+'Further text.\n\n'.repeat(40)+'## Thao tác\n\nDone.')
  await writeFile(path.join(root,'outside.md'),'# Outside')

  await page.getByRole('button',{name:'Markdown',exact:true}).click()
  await choose(docs)
  await page.getByRole('button',{name:'Mở thư mục',exact:true}).click()
  const tree=page.getByLabel('Cây thư mục Markdown')
  await tree.getByText('architecture',{exact:true}).click()
  await tree.getByRole('button',{name:'overview.md'}).click()
  await page.getByRole('heading',{name:'Overview'}).waitFor()
  const sourceLink=page.getByRole('link',{name:'Yêu cầu cài đặt'})
  await sourceLink.scrollIntoViewIfNeeded()
  const originalScroll=await page.locator('.reading-area').evaluate(view=>view.scrollTop)
  assert(originalScroll>0)
  await sourceLink.click()
  const requirement=page.locator('article').getByRole('heading',{name:'Yêu cầu',exact:true})
  await requirement.waitFor()
  const markdownToc=page.locator('.navigation')
  const mdRoot=markdownToc.getByRole('button',{name:'Mục con của Install',exact:true})
  const mdBranch=markdownToc.getByRole('button',{name:'Mục con của Yêu cầu',exact:true})
  const mdChild=markdownToc.getByRole('button',{name:'Chi tiết',exact:true})
  const mdSibling=markdownToc.getByRole('button',{name:'Thao tác',exact:true})
  await mdRoot.click()
  await mdBranch.waitFor({state:'detached'})
  await mdChild.waitFor({state:'detached'})
  await mdRoot.click()
  await mdChild.waitFor()
  await mdBranch.click()
  await mdChild.waitFor({state:'detached'})
  await mdSibling.waitFor()
  await mdBranch.click()
  await mdChild.waitFor()
  assert.equal(await tree.getByRole('button',{name:'Install Me.md'}).getAttribute('aria-current'),'page')
  assert(await requirement.evaluate(heading=>{
    const view=heading.closest('.reading-area').getBoundingClientRect()
    const rect=heading.getBoundingClientRect()
    return rect.top>=view.top && rect.bottom<=view.bottom
  }))
  await page.getByRole('link',{name:'Thao tác kế tiếp'}).click()
  await page.waitForFunction(()=>{
    const heading=document.querySelector('[data-markdown-slug="thao-tác"]')
    const view=heading.closest('.reading-area').getBoundingClientRect()
    const rect=heading.getBoundingClientRect()
    return rect.top>=view.top && rect.bottom<=view.bottom
  })
  await page.getByTitle('Quay lại').click()
  await page.getByTitle('Quay lại').click()
  await page.getByRole('heading',{name:'Overview'}).waitFor()
  await page.waitForFunction(scroll=>document.querySelector('.reading-area').scrollTop===scroll,originalScroll)
  await page.getByRole('link',{name:'Ra ngoài thư mục'}).click()
  await page.getByRole('status').getByText(/nằm ngoài thư mục Markdown/).waitFor()
  await page.getByRole('button',{name:'PDF',exact:true}).click()
  await page.locator('.page-number').getByText('19000 / 19000').waitFor()
  await page.getByRole('button',{name:'Markdown',exact:true}).click()
  await page.getByRole('heading',{name:'Overview'}).waitFor()
  await tree.getByRole('button',{name:'overview.md',exact:true}).waitFor()
  const markdown=page.locator('article.markdown')
  const lightPaper=await markdown.evaluate(article=>getComputedStyle(article).backgroundColor)
  await page.getByRole('button',{name:'Chuyển sang giao diện tối'}).click()
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
  assert.notEqual(await markdown.evaluate(article=>getComputedStyle(article).backgroundColor),lightPaper)
  await page.getByTitle('Phóng to').click()
  await page.getByRole('button',{name:'115%',exact:true}).waitFor()
  assert.equal(await markdown.evaluate(article=>parseFloat(getComputedStyle(article).fontSize)),20.7)
  await page.getByTitle('Thu nhỏ').click()
  await page.getByRole('button',{name:'100%',exact:true}).waitFor()
  await page.getByTitle('Thu nhỏ').click()
  await page.getByRole('button',{name:'85%',exact:true}).waitFor()
  await page.getByTitle('Về 100%').click()
  await page.getByRole('button',{name:'100%',exact:true}).waitFor()
  await page.getByTitle('Phóng to').click()
  await page.getByRole('button',{name:'115%',exact:true}).waitFor()
  await app.close()
  await launch('b')
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
  await page.getByRole('button',{name:'Markdown',exact:true}).click()
  await page.locator('.recent-welcome').getByRole('button',{name:'overview.md'}).click()
  await page.getByRole('button',{name:'115%',exact:true}).waitFor()
  await page.getByRole('button',{name:'Chuyển sang giao diện sáng'}).click()
  assert.equal(await page.locator('article.markdown').evaluate(article=>getComputedStyle(article).backgroundColor),lightPaper)
  const tableFile=path.join(root,'requirements.md')
  await writeFile(tableFile,[
    '# Requirements',
    '',
    '| ID | Yêu cầu quan sát được | System parent | Verification |',
    '| --- | --- | --- | --- |',
    '| SWE-CFG-001 | ConfigMgr phải chạy trong process riêng để phục vụ local catalog và status. | SYS-CFM-001/008; SYS-CFG-001 | VCFG-01/27 |',
    '| SWE-CFG-002 | Schema được tải cùng deployment. | SYS-CFG-002/006 | VCFG-02/03 |'
  ].join('\n'))
  await open(tableFile)
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(720,750))
  for(let i=0;i<4;i++) await page.getByTitle('Phóng to').click()
  const tableRegion=page.getByRole('region',{name:'Bảng Markdown'})
  assert(await tableRegion.evaluate(region=>{
    const table=region.querySelector('table')
    const codes=[...table.querySelectorAll('.md-table-id')]
    const oneLine=element=>{
      const range=document.createRange()
      range.selectNodeContents(element)
      return range.getClientRects().length===1
    }
    region.scrollLeft=region.scrollWidth
    const reader=region.closest('.reading-area')
    return region.scrollLeft>0 && reader.scrollWidth===reader.clientWidth &&
      codes.length===7 && codes.every(oneLine) &&
      oneLine(table.querySelector('th:last-child')) &&
      table.rows[1].cells[0].textContent==='SWE-CFG-001'
  }))
  await open('fixtures/reading.pdf',false)
  await page.keyboard.press('Control+g')
  await page.getByLabel('Đến trang',{exact:true}).fill('1')
  await page.getByRole('button',{name:'Đi',exact:true}).click()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  await page.keyboard.press('Control+f')
  await page.getByLabel('Từ khóa tìm kiếm').fill('Appendix')
  await page.getByRole('status').getByText('1 kết quả',{exact:true}).waitFor()
  await page.getByLabel('Từ khóa tìm kiếm').press('Enter')
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await page.waitForFunction(()=>CSS.highlights.get('margin-find')?.size===1)
  await page.getByTitle('Đóng tìm kiếm').click()
  await page.getByTitle('Đánh dấu vị trí',{exact:true}).click()
  await page.getByText('Đã đánh dấu vị trí.',{exact:true}).waitFor()
  await page.getByTitle('Quay lại').click()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  await page.getByTitle('Danh sách đánh dấu').click()
  await page.getByRole('region',{name:'Vị trí đã đánh dấu'}).getByRole('button',{name:/Trang 2/}).click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await app.close()
  await launch('b')
  await page.locator('.recent-welcome').getByRole('button',{name:'reading.pdf'}).click()
  await page.getByTitle('Danh sách đánh dấu').click()
  await page.getByRole('region',{name:'Vị trí đã đánh dấu'}).getByRole('button',{name:/Trang 2/}).waitFor()
  await page.getByTitle('Xóa đánh dấu').click()
  await page.getByText('Chưa đánh dấu vị trí nào.',{exact:true}).waitFor()

  await open('fixtures/reading.md')
  await page.getByRole('button',{name:'Tất cả ghi chú',exact:true}).click()
  await page.getByLabel('Tìm ghi chú').fill('Markdown')
  await page.getByRole('region',{name:'Ghi chú trong sách'}).getByRole('button',{name:/Ghi chú Markdown/}).click()
  const notesPanel=page.locator('.thread-panel')
  await notesPanel.getByText('Ghi chú Markdown',{exact:true}).waitFor()
  const noteDivider=page.getByRole('separator',{name:'Chỉnh chiều rộng ghi chú'})
  const initialNoteWidth=await paneWidth(notesPanel)
  const initialReaderWidth=await paneWidth(page.locator('.main'))
  await dragDivider(noteDivider,-110)
  assert.equal(await paneWidth(notesPanel),initialNoteWidth+110)
  assert.equal(await paneWidth(page.locator('.main')),initialReaderWidth-110)
  await dragDivider(noteDivider,50)
  const noteWidth=initialNoteWidth+60
  assert.equal(await paneWidth(notesPanel),noteWidth)
  const windowBounds=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getBounds())
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(760,750))
  await page.waitForFunction(()=>window.innerWidth===760 && document.querySelector('.main').clientWidth>=320)
  assert((await paneWidth(notesPanel))<noteWidth)
  await app.evaluate(({BrowserWindow},bounds)=>BrowserWindow.getAllWindows()[0].setBounds(bounds),windowBounds)
  await page.waitForFunction(width=>document.querySelector('.thread-panel').offsetWidth===width,noteWidth)
  await notesPanel.getByRole('button',{name:'Trả lời',exact:true}).click()
  await save('Một câu trả lời để tìm')
  await notesPanel.locator('.message').filter({hasText:'Một câu trả lời để tìm'}).getByRole('button',{name:'Sửa',exact:true}).click()
  await notesPanel.getByLabel('Sửa nội dung ghi chú').fill('Nội dung đã cập nhật')
  await notesPanel.getByRole('button',{name:'Lưu',exact:true}).click()
  await notesPanel.getByText('Nội dung đã cập nhật',{exact:true}).waitFor()
  await closeNotes()
  await page.getByRole('button',{name:'Tất cả ghi chú',exact:true}).click()
  await page.getByLabel('Tìm ghi chú').fill('đã cập nhật')
  await page.getByRole('region',{name:'Ghi chú trong sách'}).getByRole('button',{name:/Nội dung đã cập nhật/}).click()
  await notesPanel.locator('.found-message').getByText('Nội dung đã cập nhật',{exact:true}).waitFor()
  assert.equal(await paneWidth(notesPanel),noteWidth)

  await choose(docs)
  await page.getByRole('button',{name:'Mở thư mục',exact:true}).click()
  await page.getByLabel('Cây thư mục Markdown').waitFor()
  await page.keyboard.press('Control+f')
  await page.getByLabel('Từ khóa tìm kiếm').fill('Appendix')
  await page.getByRole('status').getByText('1 kết quả',{exact:true}).waitFor()
  await page.getByLabel('Từ khóa tìm kiếm').press('Enter')
  await page.waitForFunction(()=>CSS.highlights.get('margin-find')?.size===1)
  await page.getByLabel('Cả thư mục').check()
  await page.getByLabel('Từ khóa tìm kiếm').fill('Further text')
  await page.getByRole('button',{name:/guide\/Install Me.md/}).click()
  await page.locator('article').getByRole('heading',{name:'Install',exact:true}).waitFor()
  await page.waitForFunction(()=>CSS.highlights.get('margin-find')?.size===1)
  await open('fixtures/reading.pdf',false)
  await page.getByTitle('Học tập',{exact:true}).click()
  let notebook=page.getByRole('region',{name:'Vở học tập'})
  let notebookText=notebook.getByRole('textbox',{name:'Nội dung vở học tập'})
  await notebook.getByText('reading_bt.docx',{exact:true}).waitFor()
  await notebookText.fill('Bài tập thử')
  const notebookDivider=page.getByRole('separator',{name:'Chỉnh chiều rộng vở học tập'})
  const initialNotebookWidth=await paneWidth(notebook)
  await dragDivider(notebookDivider,-100)
  assert.equal(await paneWidth(notebook),initialNotebookWidth+100)
  await dragDivider(notebookDivider,50)
  const notebookWidth=initialNotebookWidth+50
  assert.equal(await paneWidth(notebook),notebookWidth)
  await notebookDivider.press('ArrowRight')
  assert((await paneWidth(notebook))<notebookWidth)
  await notebookDivider.press('ArrowLeft')
  assert.equal(await paneWidth(notebook),notebookWidth)
  await notebookText.getByText('Bài tập thử',{exact:true}).waitFor()
  await page.keyboard.press('Control+g')
  await page.getByLabel('Đến trang',{exact:true}).fill('2')
  await page.getByRole('button',{name:'Đi',exact:true}).click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  await notebookText.press('End')
  await notebook.getByRole('button',{name:'Chèn trang PDF'}).click()
  await notebookText.getByText('Trang 2',{exact:true}).waitFor()
  await page.getByTitle('Trang trước').click()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  await notebookText.getByText('Trang 2',{exact:true}).click()
  await page.locator('.page-number').getByText('2 / 2').waitFor()
  const word=path.join(root,'reading_bt.docx')
  await choose(word,'save')
  await notebook.getByRole('button',{name:'Xuất Word'}).click()
  await notebook.getByText('Đã xuất reading_bt.docx',{exact:true}).waitFor()
  assert.equal((await readFile(word)).subarray(0,2).toString(),'PK')

  await app.close()
  await launch('b')
  await page.locator('.recent-welcome').getByRole('button',{name:'reading.pdf'}).click()
  await page.getByTitle('Học tập',{exact:true}).click()
  notebook=page.getByRole('region',{name:'Vở học tập'})
  notebookText=notebook.getByRole('textbox',{name:'Nội dung vở học tập'})
  await notebookText.getByText('Trang 2',{exact:true}).waitFor()
  assert.equal(await paneWidth(notebook),notebookWidth)
  await notebookText.fill('Nội dung sẽ được khôi phục')
  await choose(word)
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
  await notebook.getByRole('button',{name:'Nhập Word'}).click()
  await notebookText.getByText('Trang 2',{exact:true}).waitFor()
  assert.equal(await notebookText.locator('.unlinked-ref').count(),0)
  await notebook.getByRole('button',{name:'Khôi phục vở trước'}).click()
  await notebookText.getByText('Nội dung sẽ được khôi phục',{exact:true}).waitFor()

  const alternative=path.join(root,'different-version','reading.pdf')
  await mkdir(path.dirname(alternative),{recursive:true})
  await writeFile(alternative,Buffer.concat([await readFile('fixtures/reading.pdf'),Buffer.from('\n% Different edition\n')]))
  await open(alternative)
  await page.getByTitle('Học tập',{exact:true}).click()
  await notebook.getByText('reading_bt.docx',{exact:true}).waitFor()
  await choose(word)
  await notebook.getByRole('button',{name:'Nhập Word'}).click()
  await notebookText.locator('.unlinked-ref').getByText('Trang 2',{exact:true}).waitFor()
  await notebookText.locator('.unlinked-ref').click()
  await notebook.getByText(/chưa liên kết với PDF/).waitFor()
  await page.locator('.page-number').getByText('1 / 2').waitFor()
  await notebook.getByRole('button',{name:'Gắn lại vào trang 1',exact:true}).click()
  await notebookText.getByText('Trang 1',{exact:true}).waitFor()
  assert.equal(await notebookText.locator('.unlinked-ref').count(),0)
  const wrongName=path.join(root,'wrong_bt.docx')
  await copyFile(word,wrongName)
  await choose(wrongName)
  await notebook.getByRole('button',{name:'Nhập Word'}).click()
  await notebook.getByText('Tên vở phải là reading_bt.docx.',{exact:true}).waitFor()
  console.log('PASS Electron: study notebook and Word round trip, navigation, search, bookmarks and note editing, responsive Markdown tables, theme and Markdown zoom persistence, reading modes, Markdown folder tree, internal links, headings and Back, note index and jumps in PDF/Markdown, continuous PDF scrolling and restoration, note deletion and attachment cleanup, outline, thumbnails, translation pending/success/error, gray and black PDF text recolored green and clickable, reply/image, zoom/restart, transfer and duplicate import, automatic and manual edition reattachment, scan warning and Markdown resize.')
} finally {
  await app?.close().catch(()=>{})
  await new Promise(resolve=>server.close(resolve))
  await rm(root,{force:true,recursive:true})
}
