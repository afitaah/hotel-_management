export async function readSheet(file,creatingTypes){
 if(!/\.xlsx$/i.test(file.name)||file.size>1000000)throw Error('Choose an .xlsx file under 1 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
 const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true),decoder=new TextDecoder();
 let end=bytes.length-22;
 while(end>=0&&u32(end)!==0x06054b50)end--;
 if(end<0||u16(end+10)>200)throw Error('Choose a simple Excel workbook.');
 const entries=new Map();
 for(let n=0,pos=u32(end+16);n<u16(end+10);n++){
  if(u32(pos)!==0x02014b50)throw Error();
  const key=decoder.decode(bytes.slice(pos+46,pos+46+u16(pos+28)));
  entries.set(key,{method:u16(pos+10),length:u32(pos+20),offset:u32(pos+42)});
  pos+=46+u16(pos+28)+u16(pos+30)+u16(pos+32);
 }
 async function xml(key){
  const {method,length,offset}=entries.get(key);
  const start=offset+30+u16(offset+26)+u16(offset+28);
  let stream=new Blob([bytes.slice(start,start+length)]).stream();
  if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
  else if(method!==0)throw Error();
  const chunks=[];let total=0;
  for await(const chunk of stream){
   total+=chunk.length;if(total>2000000)throw Error('This sheet is too large. Paste up to 100 rows instead.');
   chunks.push(chunk);
  }
  const source=await new Blob(chunks).text();
  if(/<!DOCTYPE/i.test(source))throw Error();
  const doc=new DOMParser().parseFromString(source,'application/xml');
  if(doc.querySelector('parsererror'))throw Error();
  return doc;
 }
 const book=await xml('xl/workbook.xml');
 const first=book.getElementsByTagNameNS('*','sheet')[0];
 const rels=await xml('xl/_rels/workbook.xml.rels');
 const link=[...rels.getElementsByTagNameNS('*','Relationship')].find(r=>r.getAttribute('Id')===first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));
 if(!['worksheets/sheet1.xml','/xl/worksheets/sheet1.xml'].includes(link?.getAttribute('Target')))throw Error('Use the first sheet of the template or paste your rows.');
 const strings=entries.has('xl/sharedStrings.xml')?[...(await xml('xl/sharedStrings.xml')).querySelectorAll('si')].map(s=>s.textContent):[];
 const sheet=await xml('xl/worksheets/sheet1.xml');
 const result=[];
 for(const row of sheet.querySelectorAll('sheetData row')){
  const line=Number(row.getAttribute('r'));
  if(!Number.isInteger(line)||line<1||line>500)throw Error('Move the list to the top of the worksheet.');
  const values=['','',''];
  for(const cell of row.querySelectorAll('c')){
   const ref=cell.getAttribute('r')?.replace(/\d+$/,'');
   if(cell.querySelector('f'))throw Error('Remove formulas from the three input columns.');
   const kind=cell.getAttribute('t'),raw=cell.querySelector('v')?.textContent??'';
   const value=kind==='s'?strings[Number(raw)]:kind==='inlineStr'?cell.querySelector('is')?.textContent:raw;
   if(value==null||/[\t\r\n]/.test(value))throw Error('Use plain cells without embedded tabs or line breaks.');
   if(!value)continue;
   const column='ABC'.indexOf(ref);
   if(column<0||ref.length!==1||!['s','inlineStr','n','str',null].includes(kind))throw Error('Use only the three template columns with plain text or numbers.');
   values[column]=value;
  }
  if(result[line-1])throw Error('Duplicate row in workbook.');
  result[line-1]=values;
 }
 const headers = creatingTypes ? ["Type name","Nightly price","Guest capacity"] : ["Room number","Type code","Floor"];
 if(!headers.every((v,i)=>result[0]?.[i].trim().toLowerCase()===v.toLowerCase()))throw Error('Use the template headers: '+headers.join(', '));
 if(!result.slice(1).some(r=>r.some(v=>v.trim())))throw Error('The first sheet is empty. Start entering data in row 2.');
 return result.map(row=>row.join("\t")).join("\n");


}
