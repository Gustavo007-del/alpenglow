import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { extname } from 'node:path'

const types={'.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.glb':'model/gltf-binary','.bin':'application/octet-stream'}
const uri = path => 'data:'+types[extname(path)]+';base64,'+readFileSync('dist'+path).toString('base64')
const data={}
for(const dir of ['/models/','/textures/']){
  for(const name of readdirSync('dist'+dir))data[dir+name]=uri(dir+name)
}

const html=readFileSync('dist/index.html','utf8')
  .replaceAll('/mark.svg',uri('/mark.svg'))
  .replace(/<link rel="stylesheet"[^>]*href="(\/assets\/[^"]+)">/,(_,path)=>'<style>'+readFileSync('dist'+path,'utf8')+'</style>')
  .replace(/<script type="module"[^>]*src="(\/assets\/[^"]+)"><\/script>/,(_,path)=>{
    const source=readFileSync('dist'+path,'utf8').replace(/<\/script/gi,'<\\/script')
    const license=readFileSync('node_modules/three/LICENSE','utf8')
    return '<script type="module">\n/* Three.js\n'+license+'*/\nglobalThis.alpenglowAssets='+JSON.stringify(data)+';\n'+source+'\n</script>'
  })
if(html.includes('src="/assets/') || !html.includes('globalThis.alpenglowAssets='))throw new Error('Check the generated HTML before bundling')
writeFileSync('Alpenglow.html',html)
console.log('Wrote Alpenglow.html ('+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB)')

