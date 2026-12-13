import {build} from 'vite'
for(const name of ['frame','editor']){
 await build({configFile:false,define:{'process.env.NODE_ENV':'"production"'},build:{emptyOutDir:false,lib:{entry:name+'.js',name:'Studio',formats:['iife'],fileName:()=>name+'.js',cssFileName:name},rollupOptions:{output:{inlineDynamicImports:true}}}})
}
