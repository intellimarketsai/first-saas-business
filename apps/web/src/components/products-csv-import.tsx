"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { apiRequest } from "@/lib/api";

type Category = { id: string; name: string; isActive?: boolean };
type Props = { businessId: string; storeId: string | null; categories: Category[]; onClose: () => void; onImported: () => Promise<void> };
type Field = "name" | "sku" | "barcode" | "category" | "cost_price_inr" | "selling_price_inr" | "opening_stock" | "unit";
type CsvRow = { line: number; values: string[] };
type PreviewRow = { line: number; values: Record<Field,string>; errors: string[] };
const fields: { key: Field; label: string; aliases: string[] }[] = [
  { key:"name",label:"Product name",aliases:["name","product","product name","item name","description"] },
  { key:"sku",label:"SKU",aliases:["sku","item code","product code","code"] },
  { key:"barcode",label:"Barcode",aliases:["barcode","ean","upc","ean code"] },
  { key:"category",label:"Category",aliases:["category","group","department"] },
  { key:"cost_price_inr",label:"Cost price (INR)",aliases:["cost_price_inr","cost price","purchase price","cost","buying price"] },
  { key:"selling_price_inr",label:"Selling price (INR)",aliases:["selling_price_inr","selling price","sale price","mrp","retail price"] },
  { key:"opening_stock",label:"Opening stock",aliases:["opening_stock","opening stock","stock","quantity","qty","on hand"] },
  { key:"unit",label:"Unit",aliases:["unit","uom","base unit"] }
];
const template="name,sku,barcode,category,cost_price_inr,selling_price_inr,opening_stock,unit\nRice 1 kg,RICE-001,8901234567890,,48.50,60.00,25,kg\n";
function parseCsv(source:string):string[][] {
  const text=source.replace(/^\uFEFF/,""); const rows:string[][]=[]; let row:string[]=[],cell="",quoted=false;
  for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(ch===","&&!quoted){row.push(cell);cell="";}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell="";}else cell+=ch;}
  row.push(cell);if(row.some(v=>v.trim()))rows.push(row);if(quoted)throw new Error("CSV contains an unclosed quoted field.");return rows;
}
const UNIT_ALIASES = new Set(["pcs","pc","piece","pieces","nos","no","unit","units","pkt","pack"]);
function normalizeUnit(value:string){const unit=value.trim().toLowerCase();return UNIT_ALIASES.has(unit)?"each":unit;}
function moneyMinor(value:string){if(!/^\d+(?:\.\d{1,2})?$/.test(value.trim()))return null;const n=Number(value);const minor=Math.round(n*100);return Number.isSafeInteger(minor)&&minor>=0?minor:null;}
function stockMicros(value:string){if(!/^\d+(?:\.\d{1,6})?$/.test(value.trim()))return null;const n=Number(value);const micros=Math.round(n*1_000_000);return Number.isSafeInteger(micros)&&micros>=0?micros:null;}
function downloadSample(){const url=URL.createObjectURL(new Blob([template],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="products-opening-stock-sample.csv";a.click();URL.revokeObjectURL(url);}
export function ProductsCsvImport({businessId,storeId,categories,onClose,onImported}:Props){
 const [headers,setHeaders]=useState<string[]>([]),[rows,setRows]=useState<CsvRow[]>([]),[mapping,setMapping]=useState<Partial<Record<Field,number>>>({});
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[summary,setSummary]=useState<{created:number;skipped:number;failed:number;errors:string[]}|null>(null),[error,setError]=useState("");
 const preview=useMemo<PreviewRow[]>(()=>{
  const seenSku=new Set<string>(),seenBarcode=new Set<string>();
  return rows.map(row=>{const values={} as Record<Field,string>;for(const f of fields)values[f.key]=mapping[f.key]===undefined?"":row.values[mapping[f.key]!]??"";
   const errors:string[]=[];if(!values.name.trim())errors.push("Missing product name");if(!values.sku.trim())errors.push("Missing SKU");
   if(values.cost_price_inr.trim()&&moneyMinor(values.cost_price_inr)===null)errors.push("Invalid cost price");
   if(values.selling_price_inr.trim()&&moneyMinor(values.selling_price_inr)===null)errors.push("Invalid selling price");
   if(!values.selling_price_inr.trim())errors.push("Selling price is required");
   if(values.opening_stock.trim()&&stockMicros(values.opening_stock)===null)errors.push("Invalid opening stock");if(values.opening_stock.trim()&&stockMicros(values.opening_stock)!==null&&stockMicros(values.opening_stock)!==0&&(!values.cost_price_inr.trim()||moneyMinor(values.cost_price_inr)===0))errors.push("Opening stock requires a positive cost price");
   const sku=values.sku.trim().toLowerCase(),barcode=values.barcode.trim();
   if(sku&&seenSku.has(sku))errors.push("Duplicate SKU in this file");if(sku)seenSku.add(sku);
   if(barcode&&seenBarcode.has(barcode))errors.push("Duplicate barcode in this file");if(barcode)seenBarcode.add(barcode);
   if(values.unit.trim()&&!["each","g","kg","ml","l","pack","box","metre"].includes(normalizeUnit(values.unit)))errors.push("Unsupported unit");
   return {line:row.line,values,errors};
  });
 },[rows,mapping,categories]);
 async function chooseFile(e:ChangeEvent<HTMLInputElement>){const file=e.target.files?.[0];e.target.value="";if(!file)return;setError("");setSummary(null);try{if(!file.name.toLowerCase().endsWith(".csv"))throw new Error("Choose a .csv file.");const parsed=parseCsv(await file.text());if(parsed.length<2)throw new Error("CSV needs a header and at least one data row.");const nextHeaders=parsed[0].map(h=>h.trim());setHeaders(nextHeaders);setRows(parsed.slice(1).map((values,i)=>({line:i+2,values})));const normalized=nextHeaders.map(h=>h.toLowerCase().trim());const next:Partial<Record<Field,number>>={};for(const f of fields){const idx=normalized.findIndex(h=>f.aliases.includes(h));if(idx>=0)next[f.key]=idx;}setMapping(next);}catch(err){setError(err instanceof Error?err.message:"Unable to read CSV.");setHeaders([]);setRows([]);}}
 const valid=preview.filter(r=>!r.errors.length);const invalid=preview.length-valid.length;
 async function upload(){if(!storeId){setError("Select a store before importing products.");return;}if(!valid.length)return;setBusy(true);setError("");setSummary(null);let created=0,skipped=0,failed=0;const errors:string[]=[];try{
  for(let i=0;i<valid.length;i+=50){const batch=valid.slice(i,i+50).map(r=>({name:r.values.name.trim(),sku:r.values.sku.trim(),barcode:r.values.barcode.trim()||null,cost_price_inr:r.values.cost_price_inr.trim()||"0",selling_price_inr:r.values.selling_price_inr.trim(),opening_stock:r.values.opening_stock.trim()||"0",unit:normalizeUnit(r.values.unit)||"each",categoryName:r.values.category.trim()||null,sourceRow:r.line}));
   const result=await apiRequest<{results:{row:number;status:"created"|"skipped_duplicate"|"error";message?:string}[]}>("/products/import-batch",{method:"POST",businessId,storeId,body:{items:batch}});
   for(const item of result.results){if(item.status==="created")created++;else if(item.status==="skipped_duplicate")skipped++;else{failed++;if(errors.length<12)errors.push("CSV row "+item.row+": "+(item.message??"Import failed"));}}
   setProgress(Math.min(i+batch.length,valid.length));
  }
  setSummary({created,skipped,failed:failed+invalid,errors:[...preview.filter(r=>r.errors.length).slice(0,12).map(r=>"CSV row "+r.line+": "+r.errors.join(", ")),...errors]});
  setBusy(false);
  await onImported();
 }catch(err){setError(err instanceof Error?err.message:"Import request failed.");}finally{setBusy(false);}}
 return <div className="csv-import-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
  <section className="panel csv-import-dialog" role="dialog" aria-modal="true" aria-labelledby="csv-import-title">
   <div className="panel-heading"><div><div className="eyebrow">CATALOGUE SETUP</div><h2 id="csv-import-title">Import products & opening stock</h2><p>Map your spreadsheet columns, review row errors, then import in small batches.</p></div><button className="link-button" onClick={onClose} disabled={busy}>Close</button></div>
   <div className="csv-import-actions"><button className="secondary-button" onClick={downloadSample}>Download Sample CSV</button><label className="secondary-button file-button">Choose CSV<input type="file" accept=".csv,text/csv" onChange={chooseFile} disabled={busy}/></label><span className="muted">{rows.length?rows.length+" rows loaded":"No file selected"}</span></div>
   {!!headers.length&&<>
    <h3>Column mapping</h3><div className="csv-mapping-grid">{fields.map(f=><label className="field" key={f.key}><span>{f.label}</span><select value={mapping[f.key]??""} onChange={e=>setMapping(m=>({...m,[f.key]:e.target.value===""?undefined:Number(e.target.value)}))}><option value="">Not mapped</option>{headers.map((h,i)=><option key={i} value={i}>{h||"Column "+(i+1)}</option>)}</select></label>)}</div>
    <div className="csv-preview-heading"><h3>Preview</h3><span>{valid.length} valid · {invalid} rows with errors · {rows.length} total</span></div>
    <div className="table-wrap csv-preview-table"><table className="data-table"><thead><tr><th>CSV row</th><th>Name</th><th>SKU</th><th>Barcode</th><th>Cost ₹</th><th>Selling ₹</th><th>Opening stock</th><th>Unit</th><th>Validation</th></tr></thead><tbody>{preview.slice(0,20).map(r=><tr key={r.line}><td>{r.line}</td><td>{r.values.name||"—"}</td><td>{r.values.sku||"—"}</td><td>{r.values.barcode||"—"}</td><td>{r.values.cost_price_inr||"0"}</td><td>{r.values.selling_price_inr||"—"}</td><td>{r.values.opening_stock||"0"}</td><td>{r.values.unit.trim()?(normalizeUnit(r.values.unit)!==r.values.unit.trim().toLowerCase()?r.values.unit.trim()+" → "+normalizeUnit(r.values.unit):normalizeUnit(r.values.unit)):"each"}</td><td className={r.errors.length?"csv-row-errors":"muted"}>{r.errors.length?r.errors.join("; "):(r.values.category.trim()&&!categories.some(c=>c.isActive!==false&&c.name.trim().toLowerCase()===r.values.category.trim().toLowerCase())?"New category · Ready":"Ready")}</td></tr>)}</tbody></table></div>
    {rows.length>20&&<p className="muted">Showing first 20 of {rows.length} rows.</p>}
    {busy&&<div className="csv-progress"><div><span>Importing {progress} / {valid.length} products…</span><span>{valid.length?Math.round(progress/valid.length*100):0}%</span></div><div className="csv-progress-track"><span style={{width:(valid.length?progress/valid.length*100:0)+"%"}}/></div></div>}
    {!storeId&&<div className="inline-error" role="alert">Select a store before importing products.</div>}
    <div className="form-actions"><button className="primary-button" disabled={busy||!valid.length||!storeId} onClick={()=>void upload()}>{busy?"Importing…":"Import "+valid.length+" valid rows"}</button><button className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button></div>
   </>}
   {error&&<div className="inline-error" role="alert">{error}</div>}
   {summary&&<div className="csv-import-summary" role="status"><strong>Import complete</strong><p>{summary.created} created · {summary.skipped} skipped as duplicates · {summary.failed} failed</p>{summary.errors.length>0&&<ul>{summary.errors.map((v,i)=><li key={i}>{v}</li>)}</ul>}</div>}
  </section>
 </div>;
}
