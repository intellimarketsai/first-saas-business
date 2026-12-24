import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { auditEvents, hardwareDevices, integrationConnections } from "../../db/schema.js";
import { assertPermission, BusinessAccessDeniedError } from "../business/business.service.js";

const deviceTypes = ["barcode_scanner","receipt_printer","cash_drawer","weighing_scale","customer_display","payment_terminal","label_printer"] as const;
const connectionModes = ["keyboard_wedge","browser_print","local_bridge","serial","usb","network","vendor_sdk"] as const;
const integrationCategories = ["payments","accounting","ecommerce","logistics","messaging","other"] as const;
const integrationStatuses = ["configuration_required","disabled"] as const;
export class IntegrationValidationError extends Error { constructor(message:string){super(message);this.name="IntegrationValidationError";} }
export class IntegrationConflictError extends Error { constructor(message:string){super(message);this.name="IntegrationConflictError";} }
function requireManage(context:any){assertPermission(context,"integrations.manage");}
function audit(db:any,context:any,action:string,entityType:string,entityId:string,metadata:Record<string,unknown>={}) {
 return db.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action,entityType,entityId,metadata});
}
function cleanText(value:unknown,max:number,label:string,required=false):string|null {
 if(value===undefined||value===null||value===""){if(required)throw new IntegrationValidationError(label+" is required.");return null;}
 if(typeof value!=="string"||value.trim().length>max)throw new IntegrationValidationError(label+" is invalid.");
 const result=value.trim();if(required&&!result)throw new IntegrationValidationError(label+" is required.");return result||null;
}
function cleanSettings(value:unknown):Record<string,unknown>{
 if(value===undefined)return {};
 if(!value||typeof value!=="object"||Array.isArray(value))throw new IntegrationValidationError("Settings must be a JSON object.");
 const serialized=JSON.stringify(value);if(serialized.length>8000)throw new IntegrationValidationError("Settings are too large.");
 const forbidden=/(secret|password|token|api.?key|client.?secret|private.?key|authorization|credential)/i;
 const visit=(v:unknown):void=>{if(v&&typeof v==="object"){for(const [k,x] of Object.entries(v)){if(forbidden.test(k))throw new IntegrationValidationError("Credentials must never be stored in integration settings. Use a server-side secret reference.");visit(x);}}};
 visit(value);return value as Record<string,unknown>;
}
export async function registerHardwareDevice(db:any,context:any,input:any){
 requireManage(context);if(!context.storeId)throw new IntegrationValidationError("Select a store before registering hardware.");
 if(!deviceTypes.includes(input.deviceType))throw new IntegrationValidationError("Unsupported device type.");
 if(!connectionModes.includes(input.connectionMode))throw new IntegrationValidationError("Unsupported connection mode.");
 const name=cleanText(input.name,100,"Device name",true)!;
 const manufacturer=cleanText(input.manufacturer,80,"Manufacturer");
 const model=cleanText(input.model,80,"Model");
 const pairingToken=randomBytes(32).toString("base64url");
 const id=randomUUID();const now=new Date();
 const [device]=await db.insert(hardwareDevices).values({id,businessId:context.businessId,storeId:context.storeId,deviceType:input.deviceType,name,manufacturer,model,connectionMode:input.connectionMode,status:"active",connectionState:"unknown",pairingTokenHash:createHash("sha256").update(pairingToken).digest("hex"),createdByUserId:context.userId}).returning();
 await audit(db,context,"hardware.device.registered","hardware_device",id,{deviceType:input.deviceType,connectionMode:input.connectionMode});
 return {device,pairingToken};
}
export async function listHardwareDevices(db:any,context:any){
 requireManage(context);if(!context.storeId)throw new IntegrationValidationError("Select a store to view its hardware.");
 return db.select({id:hardwareDevices.id,businessId:hardwareDevices.businessId,storeId:hardwareDevices.storeId,deviceType:hardwareDevices.deviceType,name:hardwareDevices.name,manufacturer:hardwareDevices.manufacturer,model:hardwareDevices.model,connectionMode:hardwareDevices.connectionMode,status:hardwareDevices.status,connectionState:hardwareDevices.connectionState,lastSeenAt:hardwareDevices.lastSeenAt,createdAt:hardwareDevices.createdAt,updatedAt:hardwareDevices.updatedAt}).from(hardwareDevices).where(and(eq(hardwareDevices.businessId,context.businessId),eq(hardwareDevices.storeId,context.storeId))).orderBy(desc(hardwareDevices.createdAt));
}
export async function updateHardwareDevice(db:any,context:any,deviceId:string,input:any){
 requireManage(context);if(!["active","disabled","retired"].includes(input.status))throw new IntegrationValidationError("Invalid device status.");
 const [device]=await db.select().from(hardwareDevices).where(and(eq(hardwareDevices.id,deviceId),eq(hardwareDevices.businessId,context.businessId),eq(hardwareDevices.storeId,context.storeId??""))).limit(1);
 if(!device)throw new IntegrationConflictError("Hardware device was not found in the selected store.");
 await db.update(hardwareDevices).set({status:input.status,updatedAt:new Date()}).where(eq(hardwareDevices.id,deviceId));
 await audit(db,context,"hardware.device.status_changed","hardware_device",deviceId,{status:input.status});
 return {id:deviceId,status:input.status};
}
export async function recordHardwareHeartbeat(db:any,deviceId:string,pairingToken:string){
 if(!pairingToken||pairingToken.length>256)throw new BusinessAccessDeniedError("Invalid hardware pairing token.");
 const tokenHash=createHash("sha256").update(pairingToken).digest("hex");
 const [device]=await db.select({id:hardwareDevices.id,status:hardwareDevices.status,pairingTokenHash:hardwareDevices.pairingTokenHash}).from(hardwareDevices).where(eq(hardwareDevices.id,deviceId)).limit(1);
 if(!device||device.status!=="active"||device.pairingTokenHash!==tokenHash)throw new BusinessAccessDeniedError("Hardware device authentication failed.");
 const now=new Date();await db.update(hardwareDevices).set({connectionState:"online",lastSeenAt:now,updatedAt:now}).where(eq(hardwareDevices.id,deviceId));
 return {accepted:true,deviceId,serverTime:now.toISOString()};
}
export async function createIntegrationConnection(db:any,context:any,input:any){
 requireManage(context);
 if(!integrationCategories.includes(input.category))throw new IntegrationValidationError("Unsupported integration category.");
 const providerKey=cleanText(input.providerKey,60,"Provider key",true)!.toLowerCase();
 if(!/^[a-z0-9][a-z0-9_-]*$/.test(providerKey))throw new IntegrationValidationError("Provider key may contain lowercase letters, numbers, underscores and hyphens only.");
 const displayName=cleanText(input.displayName,120,"Display name",true)!;
 const [existing]=await db.select({id:integrationConnections.id}).from(integrationConnections).where(and(eq(integrationConnections.businessId,context.businessId),eq(integrationConnections.providerKey,providerKey))).limit(1);
 if(existing)throw new IntegrationConflictError("This provider already has a connection record for the business.");
 const id=randomUUID();const [connection]=await db.insert(integrationConnections).values({id,businessId:context.businessId,providerKey,category:input.category,displayName,status:"configuration_required",externalAccountRef:cleanText(input.externalAccountRef,160,"External account reference"),settings:cleanSettings(input.settings),createdByUserId:context.userId}).returning();
 await audit(db,context,"integration.connection.created","integration_connection",id,{providerKey,category:input.category});
 return connection;
}
export async function listIntegrationConnections(db:any,context:any){
 requireManage(context);
 return db.select({id:integrationConnections.id,businessId:integrationConnections.businessId,providerKey:integrationConnections.providerKey,category:integrationConnections.category,displayName:integrationConnections.displayName,status:integrationConnections.status,externalAccountRef:integrationConnections.externalAccountRef,settings:integrationConnections.settings,lastSyncAt:integrationConnections.lastSyncAt,createdAt:integrationConnections.createdAt,updatedAt:integrationConnections.updatedAt}).from(integrationConnections).where(eq(integrationConnections.businessId,context.businessId)).orderBy(desc(integrationConnections.createdAt));
}
export async function updateIntegrationConnection(db:any,context:any,id:string,input:any){
 requireManage(context);
 if(!integrationStatuses.includes(input.status))throw new IntegrationValidationError("A provider cannot be marked connected until its verified adapter handshake succeeds.");
 const [existing]=await db.select({id:integrationConnections.id}).from(integrationConnections).where(and(eq(integrationConnections.id,id),eq(integrationConnections.businessId,context.businessId))).limit(1);
 if(!existing)throw new IntegrationConflictError("Integration connection was not found.");
 const values:any={status:input.status,updatedAt:new Date()};
 if(input.displayName!==undefined)values.displayName=cleanText(input.displayName,120,"Display name",true);
 if(input.externalAccountRef!==undefined)values.externalAccountRef=cleanText(input.externalAccountRef,160,"External account reference");
 if(input.settings!==undefined)values.settings=cleanSettings(input.settings);
 await db.update(integrationConnections).set(values).where(eq(integrationConnections.id,id));
 await audit(db,context,"integration.connection.updated","integration_connection",id,{status:input.status});
 return {id,status:input.status};
}
