-- Messenger auto-scan: connected Pages check Meta about once a minute by default so new
-- messages (and AI auto-pilot replies) do not wait for a manual Sync or a webhook delivery.
-- Owners/managers can switch a Page to manual scan in the inbox; manual Sync stays available.
-- last_scan_attempt_at is the claim timestamp the auto-scan worker uses to avoid double scans.
ALTER TABLE channels
  ADD COLUMN scan_mode ENUM('auto', 'manual') NOT NULL DEFAULT 'auto' AFTER webhook_subscribed_at,
  ADD COLUMN last_scan_attempt_at DATETIME(3) NULL AFTER scan_mode,
  ADD KEY ix_channels_auto_scan (status, scan_mode, last_scan_attempt_at);
