const fs = require('node:fs')
const path = require('node:path')

function inside(root,file) {
  const relative=path.relative(root,file)
  return relative==='' || (!path.isAbsolute(relative) && relative!=='..' && !relative.startsWith('..'+path.sep))
}

function relativeName(root,file) {
  return path.relative(root,file).split(path.sep).join('/')
}

class MarkdownWorkspace {
  root=null
  currentFile=null

  choose(folder) {
    const root=fs.realpathSync(folder)
    if(!fs.statSync(root).isDirectory()) throw Error('Đường dẫn đã chọn không phải thư mục.')
    this.root=root
    return {name:path.basename(root)||root, currentPath:this.currentPath()}
  }

  currentPath() {
    if(this.root && this.currentFile && inside(this.root,this.currentFile)) return relativeName(this.root,this.currentFile)
  }

  resolve(root,base,relative) {
    if(!root || typeof relative!=='string' || relative.length>4096 || /[\x00-\x1f\\:]/.test(relative) || path.isAbsolute(relative)) {
      throw Error('Chỉ hỗ trợ liên kết tương đối trong thư mục Markdown.')
    }
    const target=path.resolve(base,relative)
    if(!inside(root,target)) throw Error('Liên kết nằm ngoài thư mục Markdown.')
    let real
    try {real=fs.realpathSync(target)}
    catch {throw Error('Không tìm thấy tệp hoặc thư mục Markdown.')}
    if(!inside(root,real)) throw Error('Liên kết nằm ngoài thư mục Markdown.')
    return real
  }

  entries(relative='') {
    const dir=this.resolve(this.root,this.root,relative)
    return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
      if(entry.isDirectory()) return [{name:entry.name,kind:'directory',path:relativeName(this.root,path.join(dir,entry.name))}]
      if(entry.isFile() && /\.md$/i.test(entry.name)) return [{name:entry.name,kind:'file',path:relativeName(this.root,path.join(dir,entry.name))}]
      return []
    }).sort((a,b)=>a.kind.localeCompare(b.kind)||a.name.localeCompare(b.name,'vi',{numeric:true}))
  }

  open(relative) {
    return this.markdownFile(this.resolve(this.root,this.root,relative))
  }

  markdownFile(real) {
    if(!/\.md$/i.test(real) || !fs.statSync(real).isFile()) throw Error('Liên kết cần trỏ tới một tệp .md.')
    return real
  }

  link(href) {
    if(!this.currentFile || typeof href!=='string' || href.length>4096) throw Error('Liên kết Markdown không hợp lệ.')
    const hash=href.indexOf('#')
    let relative,fragment
    try {
      relative=decodeURIComponent(hash<0 ? href : href.slice(0,hash))
      fragment=hash<0 ? undefined : decodeURIComponent(href.slice(hash+1))
    } catch {throw Error('Liên kết Markdown không hợp lệ.')}
    if(!relative) return {fragment}
    const base=path.dirname(this.currentFile)
    const root=this.currentPath() ? this.root : base
    const target=this.markdownFile(this.resolve(root,base,relative))
    return {file:target===this.currentFile ? undefined : target,fragment}
  }
}
module.exports={MarkdownWorkspace}
