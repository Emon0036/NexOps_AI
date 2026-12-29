-- Commerce E02: a tenant-chosen storefront look (heading typeface, paper tone and grid density).
-- Additive with a default, so existing stores keep rendering with the modern look.
-- Recovery: a single statement; if it fails nothing changed.

ALTER TABLE storefronts
  ADD COLUMN look ENUM('modern', 'editorial') NOT NULL DEFAULT 'modern' AFTER accent_color;
