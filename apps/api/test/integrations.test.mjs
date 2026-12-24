import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity, BusinessAccessDeniedError } from "../dist/modules/business/business.service.js";
import { registerHardwareDevice,listHardwareDevices,updateHardwareDevice,recordHardwareHeartbeat,createIntegrationConnection,listIntegrationConnections,updateIntegrationConnection,IntegrationValidationError,IntegrationConflictError } from "../dist/modules/integrations/integrations.service.js";

test("hardware devices are scoped, paired with one-time tokens and heartbeat-authenticated",async()=>{
 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try{
  const userId=randomUUID();await syncSupabaseIdentity(db,{id:userId,email:"hardware-"+suffix+"@example.test",displayName:"Hardware Owner",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"Hardware Test Mart",storeName:"Main",storeCode:"H-"+suffix.slice(0,6)});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id,storeId:workspace.store.id});
  const created=await registerHardwareDevice(db,context,{deviceType:"barcode_scanner",name:"Checkout scanner",manufacturer:"Generic",model:"USB-HID",connectionMode:"keyboard_wedge"});
  assert.ok(created.pairingToken.length>30);assert.equal(created.device.status,"active");assert.equal(created.device.connectionState,"unknown");
  const listed=await listHardwareDevices(db,context);assert.equal(listed.length,1);assert.equal("pairingTokenHash" in listed[0],false);
  assert.equal((await recordHardwareHeartbeat(db,created.device.id,created.pairingToken)).accepted,true);
  await assert.rejects(recordHardwareHeartbeat(db,created.device.id,"wrong-token"),BusinessAccessDeniedError);
  await updateHardwareDevice(db,context,created.device.id,{status:"disabled"});
  await assert.rejects(recordHardwareHeartbeat(db,created.device.id,created.pairingToken),BusinessAccessDeniedError);
  await updateHardwareDevice(db,context,created.device.id,{status:"active"});
  assert.equal((await recordHardwareHeartbeat(db,created.device.id,created.pairingToken)).accepted,true);
  await assert.rejects(registerHardwareDevice(db,{...context,storeId:null},{deviceType:"barcode_scanner",name:"No store",connectionMode:"keyboard_wedge"}),IntegrationValidationError);
 }finally{await close();}
});

test("integration records reject credentials and cannot claim a verified connection without an adapter",async()=>{
 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try{
  const userId=randomUUID();await syncSupabaseIdentity(db,{id:userId,email:"connectors-"+suffix+"@example.test",displayName:"Integration Owner",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"Integration Test Mart",storeName:"Main",storeCode:"I-"+suffix.slice(0,6)});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id});
  const connection=await createIntegrationConnection(db,context,{providerKey:"razorpay",category:"payments",displayName:"Razorpay Payments",externalAccountRef:"merchant-demo-001",settings:{webhookPath:"/webhooks/razorpay"}});
  assert.equal(connection.status,"configuration_required");assert.equal((await listIntegrationConnections(db,context)).length,1);
  await assert.rejects(createIntegrationConnection(db,context,{providerKey:"phonepe",category:"payments",displayName:"PhonePe",settings:{apiKey:"must-not-persist"}}),IntegrationValidationError);
  await assert.rejects(updateIntegrationConnection(db,context,connection.id,{status:"connected"}),IntegrationValidationError);
  await updateIntegrationConnection(db,context,connection.id,{status:"disabled"});
  assert.equal((await listIntegrationConnections(db,context))[0].status,"disabled");
  await assert.rejects(createIntegrationConnection(db,context,{providerKey:"razorpay",category:"payments",displayName:"Duplicate"}),IntegrationConflictError);
 }finally{await close();}
});
