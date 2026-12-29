-- Records when the Meta User Profile API was last asked for a contact's name, so the worker
-- makes at most one profile request per contact per interval instead of one per message.
ALTER TABLE channel_contacts
  ADD COLUMN profile_checked_at DATETIME(3) NULL AFTER display_name;
