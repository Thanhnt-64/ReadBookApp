const localEndpoint = 'http://127.0.0.1:5000/translate'

class LibreTranslate {
  constructor(endpoint, key) {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname))) {
      throw Error('Điểm dịch phải dùng HTTPS hoặc HTTP trên localhost.')
    }
    if (url.username || url.password) throw Error('Không đặt thông tin đăng nhập trong URL dịch.')
    this.url = url
    this.key = key
  }
  async translate(text) {
    const response = await fetch(this.url,{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({q:text,source:'en',target:'vi',format:'text',...(this.key ? {api_key:this.key} : {})}),
      redirect:'error',
      signal:AbortSignal.timeout(20000)
    })
    if (!response.ok) throw Error('Dịch vụ trả về mã '+response.status+'.')
    const {translatedText} = await response.json()
    if (typeof translatedText !== 'string' || !translatedText.trim() || translatedText.length > 40000) throw Error('Dịch vụ trả về nội dung không hợp lệ.')
    return translatedText
  }
}

async function translate(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 5000) throw Error('Chọn tối đa 5.000 ký tự để dịch.')
  const configuredEndpoint=process.env.MARGIN_TRANSLATE_URL?.trim()
  try {
    return await new LibreTranslate(configuredEndpoint || localEndpoint,configuredEndpoint ? process.env.MARGIN_TRANSLATE_KEY : undefined).translate(text)
  } catch (error) {
    if (!configuredEndpoint && error instanceof TypeError && error.cause?.code==='ECONNREFUSED') {
      throw Error('LibreTranslate trên máy chưa chạy. Mở Docker Desktop rồi chạy docker compose -f compose.translation.yml up -d trong thư mục Margin. Khi dịch vụ sẵn sàng, bấm Thử lại.')
    }
    if (!configuredEndpoint && error?.name==='TimeoutError') {
      throw Error('LibreTranslate trên máy phản hồi quá lâu. Nếu vừa khởi động, đợi mô hình tải xong rồi bấm Thử lại.')
    }
    throw Error('Dịch thất bại. '+(error instanceof Error ? error.message : 'Kiểm tra cấu hình dịch.'))
  }
}
module.exports = {translate, LibreTranslate}
