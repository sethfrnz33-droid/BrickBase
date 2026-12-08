// Internal quota primitive, not an HTTP endpoint. Account IDs must be server-authenticated.
// D1's single INSERT statement and DB triggers enforce the limit under concurrent requests.
// A grant is charged before releasing firmware bytes; retrying that same grant is idempotent.
// Never expose artifact bytes or credentials through this module.
export async function reserveFirmwareFlash(db,accountId,grantId,releaseId){
 for(const value of [accountId,grantId,releaseId])if(typeof value!=="string"||!value||value.length>200)throw new TypeError("Invalid firmware authorization identity");
 const result=await db.prepare("INSERT INTO firmware_flash_grant(account_id,grant_id,release_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM firmware_entitlement WHERE account_id=? AND active=1) AND NOT EXISTS(SELECT 1 FROM firmware_flash_grant WHERE account_id=? AND grant_id=?) AND (SELECT COUNT(*) FROM firmware_flash_grant WHERE account_id=?)<5 ON CONFLICT(account_id,grant_id) DO NOTHING").bind(accountId,grantId,releaseId,accountId,accountId,grantId,accountId).run();
 if(result.success===false)throw new Error("Firmware quota unavailable");
 const row=await db.prepare("SELECT g.release_id,(SELECT COUNT(*) FROM firmware_flash_grant WHERE account_id=g.account_id) AS used FROM firmware_flash_grant g JOIN firmware_entitlement e ON e.account_id=g.account_id WHERE g.account_id=? AND g.grant_id=? AND e.active=1").bind(accountId,grantId).first();
 return row&&row.release_id===releaseId?{authorized:true,remaining:Math.max(0,5-Number(row.used))}:{authorized:false};
}
