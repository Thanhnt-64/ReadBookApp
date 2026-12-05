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

  async search(query) {
    if(!this.root || typeof query!=='string' || !query.trim() || query.length>200) throw Error('Từ khóa tìm kiếm không hợp lệ.')
    const request=Symbol()
    this.searchRequest=request
    const root=this.root
    const needle=query.toLowerCase()
    const files=[]
    const queue=[root]
    let limited=false
    while(queue.length && this.root===root && this.searchRequest===request) {
      const directory=queue.pop()
      const entries=await fs.promises.readdir(directory,{withFileTypes:true}).catch(()=>[])
      for(const entry of entries) {
        if(this.root!==root || this.searchRequest!==request) break
        if(entry.name.startsWith('.')) continue
        const candidate=path.join(directory,entry.name)
        if(entry.isDirectory()) {queue.push(candidate);continue}
        if(!entry.isFile() || !/\.md$/i.test(entry.name)) continue
        try {
          const real=await fs.promises.realpath(candidate)
          if(!inside(root,real)) continue
          const stat=await fs.promises.stat(real)
          if(stat.size>8*1024*1024) {limited=true;continue}
          const text=await fs.promises.readFile(real,'utf8')
          const index=text.toLowerCase().indexOf(needle)
          if(index<0 && !entry.name.toLowerCase().includes(needle)) continue
          files.push({path:relativeName(root,candidate),excerpt:index<0?'':text.slice(Math.max(0,index-35),index+query.length+55).replace(/\s+/g,' ')})
          if(files.length===200) return {files,limited:true}
        } catch { /* Skip files removed during search. */ }
      }
    }
    return {files,limited}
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
