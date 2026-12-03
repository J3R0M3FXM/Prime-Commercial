import {Capacitor,registerPlugin} from '@capacitor/core';
const native=registerPlugin<{saveSupportAttachment:(input:{name:string;contentType:string;data:string})=>Promise<void>}>('SecureAdminAuth');
export const nativeSupportDownloads=()=>Capacitor.isNativePlatform();
export async function saveSupportAttachment(blob:Blob,name:string){
 const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';for(let at=0;at<bytes.length;at+=0x8000)binary+=String.fromCharCode(...bytes.subarray(at,at+0x8000));
 await native.saveSupportAttachment({name,contentType:blob.type,data:btoa(binary)});
}
