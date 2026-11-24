const fs = require('node:fs')
for (const [source,target] of [['standard_fonts','fonts'],['cmaps','cmaps']]) {
  fs.mkdirSync('public/pdf',{recursive:true})
  fs.cpSync('node_modules/pdfjs-dist/'+source,'public/pdf/'+target,{recursive:true})
}
