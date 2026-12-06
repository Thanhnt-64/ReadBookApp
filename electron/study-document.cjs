const {unzipSync}=require('fflate')

const kinds=['p','h1','h2','ul','ol']
const reference=/^margin_pdf_([a-f0-9]{64})_([1-9][0-9]{0,8})$/
const MAX_STUDY_BYTES=12*1024*1024

function checkStudy(blocks) {
  if(!Array.isArray(blocks) || blocks.length>5000) throw Error('Nội dung vở không hợp lệ hoặc quá dài.')
  let length=0
  let runs=0
  for(const block of blocks) {
    if(!block || !kinds.includes(block.kind) || !Array.isArray(block.lines) || block.lines.length>5000) throw Error('Đoạn văn không hợp lệ.')
    for(const line of block.lines) {
      if(!Array.isArray(line)) throw Error('Đoạn văn không hợp lệ.')
      for(const run of line) {
        if(!run || typeof run.text!=='string' || ['bold','italic'].some(key=>run[key]!==undefined && typeof run[key]!=='boolean') ||
          (run.ref!==undefined && (typeof run.ref!=='string' || !reference.test(run.ref)))) throw Error('Nội dung hoặc tham chiếu trang không hợp lệ.')
        length+=run.text.length
        if(++runs>25000 || length>500000) throw Error('Vở vượt quá giới hạn lưu.')
      }
    }
  }
}

async function exportStudy(blocks) {
  checkStudy(blocks)
  const {Document,HeadingLevel,InternalHyperlink,Packer,Paragraph,TextRun}=require('docx')
  const heading={h1:HeadingLevel.HEADING_1,h2:HeadingLevel.HEADING_2}
  function wordRuns(run) {
    if(run.ref) return [new InternalHyperlink({anchor:run.ref,children:[new TextRun({text:run.text,style:'Hyperlink'})]})]
    return run.text.split('\n').map((text,index)=>new TextRun({text,bold:run.bold,italics:run.italic,break:index ? 1 : undefined}))
  }
  const paragraphs=blocks.flatMap((block,index)=>block.lines.map(line=>new Paragraph({
    children:line.flatMap(wordRuns),
    heading:heading[block.kind],
    bullet:block.kind==='ul' ? {level:0} : undefined,
    numbering:block.kind==='ol' ? {reference:'study-order',level:0,instance:index+1} : undefined
  })))
  return Packer.toBuffer(new Document({
    numbering:{config:[{reference:'study-order',levels:[{level:0,format:'decimal',text:'%1.',alignment:'start'}]}]},
    sections:[{children:paragraphs.length ? paragraphs : [new Paragraph('')]}]
  }))
}

async function importStudy(buffer) {
  let expanded=0
  let entries=0
  let documentFound=false
  unzipSync(new Uint8Array(buffer),{filter:entry=>{
    expanded+=entry.originalSize
    if(++entries>2000 || expanded>48*1024*1024) throw Error('Tệp Word quá lớn sau khi giải nén.')
    if(entry.name==='word/document.xml') documentFound=true
    return false
  }})
  if(!documentFound) throw Error('Không tìm thấy nội dung trong tệp .docx.')
  const mammoth=require('mammoth')
  const result=await mammoth.convertToHtml({buffer},{
    externalFileAccess:false,
    convertImage:mammoth.images.imgElement(()=>Promise.resolve({src:''}))
  })
  if(result.value.length>2_000_000) throw Error('Nội dung Word quá dài.')
  return result.value
}

module.exports={checkStudy,exportStudy,importStudy,MAX_STUDY_BYTES}
