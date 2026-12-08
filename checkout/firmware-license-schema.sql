-- Private entitlement ledger; deploy only with verified account and paid-order integration.
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS firmware_entitlement (
 account_id TEXT PRIMARY KEY NOT NULL,
 paid_session_id TEXT UNIQUE NOT NULL,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS firmware_flash_grant (
 account_id TEXT NOT NULL REFERENCES firmware_entitlement(account_id),
 grant_id TEXT NOT NULL,
 release_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(account_id,grant_id)
);
-- Enforce the account-wide allowance even if multiple requests arrive concurrently.
CREATE TRIGGER IF NOT EXISTS firmware_five_flash_limit
BEFORE INSERT ON firmware_flash_grant
WHEN (SELECT COUNT(*) FROM firmware_flash_grant WHERE account_id=NEW.account_id)>=5
BEGIN SELECT RAISE(ABORT,'firmware flash allowance exhausted'); END;
CREATE TRIGGER IF NOT EXISTS firmware_active_entitlement
BEFORE INSERT ON firmware_flash_grant
WHEN NOT EXISTS(SELECT 1 FROM firmware_entitlement WHERE account_id=NEW.account_id AND active=1)
BEGIN SELECT RAISE(ABORT,'active firmware entitlement required'); END;
