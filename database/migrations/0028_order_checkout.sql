-- Commerce 2.2 E03: four-step checkout, mixed carts, coupon redemption, signed-in orders, private
-- order history and Page attribution. Additive only; no existing row is rewritten.
--   storefronts.guest_checkout            owner setting: FALSE means shoppers must sign in to order
--   storefront_delivery_options.kind      standard, express or pickup
--   orders.customer_account_id            the signed-in shopper who placed it (NULL for guests);
--                                         the only column that decides who sees it in My orders
--   orders.referral_link_id / _name       the Page link the shopping session arrived from, with
--                                         the Page name at that time; marketing information only
--   orders.delivery_kind                  snapshot of the chosen option's kind
--   order_items.source_business_id        the business whose stock the line was taken from
--                                         (NULL on lines from before E03: the order's business)
--   order_items.listing_id                the grant that authorized selling another business's SKU
--   order_items.variant_options           snapshot of the chosen options
--   order_items.discount                  this line's share of the order discount
--   order_items.returned_quantity         units returned so far; never more than were sold
--   order_items.packed_at                 set by the stock-owning business when the line is ready
--   inventory_movements.order_item_id     the exact line a sale or a return moved
--   order_events.kind 'return'            a partial return
--   promotion_redemptions                 one row per promotion an order used, with what it saved;
--                                         released_at is set when the order is cancelled
--
-- Recovery: MySQL DDL auto-commits per statement. If this file fails part-way, drop
-- promotion_redemptions if it exists, then whichever of the constraints, keys and columns below
-- exist, and re-run the file.
-- Rollback after success: see docs/commerce/RUNBOOK.md (0028). Dropping these columns loses which
-- business stocked each mixed-cart line, so take a backup first.

ALTER TABLE storefronts
  ADD COLUMN guest_checkout BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE storefront_delivery_options
  ADD COLUMN kind ENUM('standard', 'express', 'pickup') NOT NULL DEFAULT 'standard';

ALTER TABLE orders
  ADD COLUMN customer_account_id BIGINT UNSIGNED NULL,
  ADD COLUMN referral_link_id BIGINT UNSIGNED NULL,
  ADD COLUMN referral_name VARCHAR(255) NULL,
  ADD COLUMN delivery_kind ENUM('standard', 'express', 'pickup') NULL,
  ADD KEY ix_orders_account (business_id, customer_account_id, created_at),
  ADD KEY ix_orders_referral (business_id, referral_link_id, created_at),
  ADD CONSTRAINT fk_orders_customer_account FOREIGN KEY (business_id, customer_account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_orders_referral_link FOREIGN KEY (business_id, referral_link_id)
    REFERENCES store_page_links (store_business_id, id) ON DELETE RESTRICT;

ALTER TABLE order_items
  ADD COLUMN source_business_id BIGINT UNSIGNED NULL,
  ADD COLUMN listing_id BIGINT UNSIGNED NULL,
  ADD COLUMN variant_options JSON NULL,
  ADD COLUMN discount DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN returned_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN packed_at DATETIME(3) NULL,
  ADD KEY ix_order_items_source (source_business_id, product_id),
  ADD CONSTRAINT fk_order_items_source_product FOREIGN KEY (source_business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT ck_order_items_returned CHECK (returned_quantity <= quantity),
  ADD CONSTRAINT ck_order_items_discount CHECK (discount <= line_total);

ALTER TABLE inventory_movements
  ADD COLUMN order_item_id BIGINT UNSIGNED NULL,
  ADD KEY ix_inventory_order_item (order_item_id),
  ADD CONSTRAINT fk_inventory_order_item FOREIGN KEY (order_item_id)
    REFERENCES order_items (id) ON DELETE RESTRICT;

ALTER TABLE order_events
  MODIFY COLUMN kind ENUM('status', 'payment', 'delivery', 'return') NOT NULL;

CREATE TABLE promotion_redemptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  promotion_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  customer_account_id BIGINT UNSIGNED NULL,
  name VARCHAR(80) NOT NULL,
  code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  kind ENUM('fixed', 'percent', 'free_delivery') NOT NULL,
  amount DECIMAL(12,2) UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  released_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_promotion_redemptions_order (order_id, promotion_id),
  KEY ix_promotion_redemptions_usage (business_id, promotion_id, released_at),
  KEY ix_promotion_redemptions_order (business_id, order_id),
  CONSTRAINT fk_promotion_redemptions_promotion FOREIGN KEY (business_id, promotion_id)
    REFERENCES promotions (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_promotion_redemptions_order FOREIGN KEY (business_id, order_id)
    REFERENCES orders (business_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
