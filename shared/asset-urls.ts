/** Resolve public resources for both the server root and a Pages project path. */
export function assetUrl(path:string):string {
 if(typeof document==='undefined'||!path.startsWith('/assets/'))return path;
 return new URL('.'+path,document.baseURI).href;
}
export function resolveAssetUrls<T>(value:T):T {
 if(typeof value==='string')return assetUrl(value) as T;
 if(Array.isArray(value))return value.map(resolveAssetUrls) as T;
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,resolveAssetUrls(v)])) as T;
 return value;
}
