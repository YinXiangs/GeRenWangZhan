export const IMAGE_LIMIT = 8 * 1024 * 1024;
export const VIDEO_LIMIT = 50 * 1024 * 1024;
export const MEDIA_NAME = /^[a-f0-9]{32}\.(jpg|png|webp|mp4|webm)$/;
export const MEDIA_PATH = /^\/media\/[a-f0-9]{32}\.(jpg|png|webp|mp4|webm)$/;
export const MEDIA_TYPES = {jpg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm'};

// Validate container signatures, not the client-provided name or MIME alone.
// This does not transcode files or guarantee that a browser supports their codec.
function isMP4(bytes) {
  let offset=0,ftyp=false,movie=false,media=false,boxes=0;
  while(offset+8<=bytes.length&&boxes++<100000) {
    let size=bytes.readUInt32BE(offset),header=8;
    const type=bytes.toString('ascii',offset+4,offset+8);
    if(size===1) {
      if(offset+16>bytes.length)return false;
      const large=bytes.readBigUInt64BE(offset+8);
      if(large>BigInt(Number.MAX_SAFE_INTEGER))return false;
      size=Number(large);header=16;
    } else if(size===0)size=bytes.length-offset;
    if(size<header||offset+size>bytes.length)return false;
    if(type==='ftyp') {
      if(size<header+8||(size-header)%4!==0)return false;
      const brands=[];
      for(let at=offset+header;at<offset+size;at+=4)if(at!==offset+header+4)brands.push(bytes.toString('ascii',at,at+4));
      ftyp=brands.some(brand=>['isom','iso2','iso3','iso4','iso5','iso6','mp41','mp42','avc1','M4V ','dash'].includes(brand));
    }
    if(type==='moov')movie=size>header;
    if(type==='mdat')media=size>header;
    offset+=size;
  }
  return offset===bytes.length&&ftyp&&movie&&media;
}

function vint(bytes,at,keepMarker=false) {
  if(at>=bytes.length||bytes[at]===0)return null;
  let width=1,marker=128;
  while(!(bytes[at]&marker)){marker>>=1;width++}
  if(width>8||at+width>bytes.length)return null;
  let value=BigInt(keepMarker?bytes[at]:bytes[at]&(marker-1));
  for(let i=1;i<width;i++)value=(value<<8n)|BigInt(bytes[at+i]);
  return {width,value,unknown:!keepMarker&&value===(1n<<BigInt(width*7))-1n};
}

function isWebM(bytes) {
  if(bytes.length<24||bytes.subarray(0,4).toString('hex')!=='1a45dfa3')return false;
  const header=vint(bytes,4);
  if(!header||header.unknown||header.value>BigInt(bytes.length))return false;
  const end=4+header.width+Number(header.value);
  if(end>bytes.length)return false;
  let at=4+header.width,webm=false;
  while(at<end) {
    const id=vint(bytes,at,true);if(!id)return false;at+=id.width;
    const size=vint(bytes,at);if(!size||size.unknown||size.value>BigInt(end))return false;at+=size.width;
    const next=at+Number(size.value);if(next>end)return false;
    if(id.value===0x4282n)webm=bytes.toString('ascii',at,next)==='webm';
    at=next;
  }
  if(!webm||bytes.subarray(end,end+4).toString('hex')!=='18538067')return false;
  const segment=vint(bytes,end+4);
  return !!segment&&(segment.unknown||BigInt(end+4+segment.width)+segment.value<=BigInt(bytes.length));
}

export function inspectMedia(bytes,declaredType='') {
  let ext;
  if(bytes.length>=4&&bytes.subarray(0,3).toString('hex')==='ffd8ff'&&bytes.subarray(-2).toString('hex')==='ffd9')ext='jpg';
  else if(bytes.length>=33&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.readUInt32BE(8)===13&&bytes.toString('ascii',12,16)==='IHDR'&&bytes.readUInt32BE(16)>0&&bytes.readUInt32BE(20)>0)ext='png';
  else if(bytes.length>=20&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length&&['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16)))ext='webp';
  else if(isMP4(bytes))ext='mp4';
  else if(isWebM(bytes))ext='webm';
  if(!ext)throw Error('文件格式无效，仅支持 JPG、PNG、WebP 图片和 MP4、WebM 视频');
  const type=MEDIA_TYPES[ext],video=type.startsWith('video/');
  if(declaredType&&declaredType!=='application/octet-stream'&&declaredType!==type)throw Error('文件内容与类型不一致，请重新导出后上传');
  if(bytes.length>(video?VIDEO_LIMIT:IMAGE_LIMIT))throw Error(video?'单个视频不能超过50MB':'单张图片不能超过8MB');
  return {ext,type,video};
}
